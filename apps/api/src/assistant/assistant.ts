import { Body, Controller, Get, Inject, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown, Post, UseGuards } from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import { and, eq, gte, lt, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { ConnecteGuard } from '../auth/auth';
import { Config } from '../config';
import { jourActuel } from '../commun/dates';
import { CONFIG } from '../commun/tokens';
import { ZodPipe } from '../commun/zod.pipe';
import { DB, Db } from '../db/client';
import { commandes, lignesCommande, parametres, pertes, produits } from '../db/schema';
import { NotificationsService } from '../notifications/notifications';
import { TableauDeBordService } from '../tableau-de-bord/tableau-de-bord';
import { decalerJour, JOURS_RETARD, RapportsService } from '../rapports/rapports';
import { dateFr, Rapport } from '../rapports/document';
import { FournisseursService } from '../fournisseurs/fournisseurs';
import { jourEffectifEntre } from '../commandes/jour-effectif';

const JOUR = /^\d{4}-\d{2}-\d{2}$/;
const questionSchema = z.object({
  question: z.string().trim().min(1).max(500),
  /** Période choisie dans l'écran (facultatif). */
  du: z.string().regex(JOUR).optional(),
  au: z.string().regex(JOUR).optional(),
});

/** Rapport lié à une réponse : l'écran propose de l'ouvrir en PDF. */
export type RapportLie = { type: string; du: string; au: string };
export type Reponse = { reponse: string; source: 'claude' | 'integree'; rapport?: RapportLie };

/** Chaque réponse de l'assistant commence par ces mots, à l'écran comme à la voix. */
export const SALUTATION = 'Mme SYLLA MBS !';
export const saluer = (r: Reponse): Reponse => ({ ...r, reponse: `${SALUTATION} ${r.reponse}` });

type Periode = { du: string; au: string; texte: string; choisie: boolean };

const MOIS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];

/**
 * Période d'une question : celle choisie dans l'écran, sinon celle écrite dans la question
 * (« du 01/12 au 15/12 », « le 17/12 », « en novembre », « hier », « semaine », « mois », « année »),
 * sinon aujourd'hui.
 */
export function periodeDe(question: string, j: string, du?: string, au?: string): Periode {
  const texteDe = (d: string, a: string) => (d === a ? `le ${dateFr(d)}` : `du ${dateFr(d)} au ${dateFr(a)}`);
  if (du || au) {
    let [d, a] = [du ?? au!, au ?? du!];
    if (d > a) [d, a] = [a, d];
    return { du: d, au: a, texte: texteDe(d, a), choisie: true };
  }
  const q = sansAccents(question);
  const an = j.slice(0, 4);
  const date = (jj: string, mm: string, aa?: string) => {
    const annee = aa ? (aa.length === 2 ? `20${aa}` : aa) : an;
    return `${annee}-${mm.padStart(2, '0')}-${jj.padStart(2, '0')}`;
  };
  const D = '(\\d{1,2})[/.-](\\d{1,2})(?:[/.-](\\d{2,4}))?';
  const entre = q.match(new RegExp(`(?:du|depuis le|depuis|entre le|entre)\\s+${D}\\s+(?:au|et le|et|jusqu'au|a)\\s+${D}`));
  if (entre) {
    let [d, a] = [date(entre[1], entre[2], entre[3]), date(entre[4], entre[5], entre[6] ?? entre[3])];
    if (d > a) [d, a] = [a, d];
    return { du: d, au: a, texte: texteDe(d, a), choisie: true };
  }
  const depuis = q.match(new RegExp(`depuis\\s+(?:le\\s+)?${D}`));
  if (depuis) {
    const d = date(depuis[1], depuis[2], depuis[3]);
    return { du: d, au: j, texte: texteDe(d, j), choisie: true };
  }
  const un = q.match(new RegExp(`\\b${D}\\b`));
  if (un) {
    const d = date(un[1], un[2], un[3]);
    return { du: d, au: d, texte: texteDe(d, d), choisie: true };
  }
  const mois = q.match(new RegExp(`\\b(${MOIS.join('|')})\\b(?:\\s+(\\d{4}))?`));
  if (mois) {
    const m = MOIS.indexOf(mois[1]) + 1;
    let annee = mois[2] ?? an;
    if (!mois[2] && `${annee}-${String(m).padStart(2, '0')}` > j.slice(0, 7)) annee = String(+annee - 1);
    const d = `${annee}-${String(m).padStart(2, '0')}-01`;
    const fin = new Date(Date.UTC(+annee, m, 0)).toISOString().slice(0, 10);
    const a = fin > j ? j : fin;
    return { du: d, au: a, texte: `en ${mois[1].replace('fevrier', 'février').replace('aout', 'août').replace('decembre', 'décembre')} ${annee}`, choisie: true };
  }
  if (/\bhier\b|kunun/.test(q)) return { du: decalerJour(j, -1), au: decalerJour(j, -1), texte: 'hier', choisie: true };
  if (/semaine|7 jours|dogokun/.test(q)) return { du: decalerJour(j, -6), au: j, texte: 'sur les 7 derniers jours', choisie: true };
  if (/\bmois\b|kalo/.test(q)) return { du: `${j.slice(0, 7)}-01`, au: j, texte: 'ce mois-ci', choisie: true };
  if (/annee|\ban\b|\bsan\b/.test(q)) return { du: `${an}-01-01`, au: j, texte: 'cette année', choisie: true };
  return { du: j, au: j, texte: "aujourd'hui", choisie: false };
}

const fcfa = (n: number) => `${n.toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ')} FCFA`;

/** Chiffres utiles à l'assistant, lus dans la base au moment de la question. */
export type Donnees = Awaited<ReturnType<AssistantService['donnees']>>;

const CONSIGNES = `Tu es l'assistant de gestion de Sylla Ferme (lait frais, fenê et œufs, à Bamako).
Tu réponds à l'équipe de la ferme, en 1 à 5 phrases courtes, comme dans une messagerie.
Réponds dans la langue de la question : en français simple, ou en bamanankan (bambara) si la question est en bamanankan. En bamanankan, garde les chiffres et les noms des produits comme ils sont, et écris les montants en FCFA.
Tes réponses peuvent être lues à voix haute : pas de tableaux, pas de markdown.
Tu as des outils pour lire tout le logiciel : ventes, règlements, impayés par client, livreurs (encaissé, versé, frais), marges (avec le bénéfice net après dépenses), clients, fournisseurs, dépenses (charbon, électricité, salaires…), stock restant par produit et lots qui expirent, impayés en retard. Utilise-les dès que la question en a besoin, avec les bonnes dates (aujourd'hui = la date donnée).
Tu t'appuies uniquement sur ces chiffres. Si un chiffre manque, dis-le simplement. Tu peux donner un conseil court et concret.
Le logiciel ajoute déjà « ${SALUTATION} » au début de ta réponse : ne salue pas, réponds directement.`;

/** Outils que Claude peut appeler pour lire les données de l'application. */
const OUTILS = [
  {
    name: 'rapport',
    description:
      "Lit un rapport du logiciel sur une période. ventes : ventes par jour et par produit. reglements : argent reçu (grands clients, payé d'avance, encaissé par les livreurs, versé en caisse). impayes : ce que chaque client doit encore, et les impayés en retard (plus de 7 jours). stock : stock restant par produit maintenant, lots qui expirent dans 24 h, lots expirés, et entrées/ventes/pertes de la période. livreurs : courses, encaissé, versé, reste à verser, frais de livraison, détail des livraisons. marges : bénéfice par produit et bénéfice net après dépenses. depenses : dépenses par catégorie (charbon, électricité, salaires…), par jour et en détail. clients : meilleurs clients, nouveaux, à relancer.",
    input_schema: {
      type: 'object' as const,
      properties: {
        type: { type: 'string', enum: ['ventes', 'reglements', 'impayes', 'livreurs', 'marges', 'clients', 'depenses', 'stock'] },
        du: { type: 'string', description: 'Date de début AAAA-MM-JJ' },
        au: { type: 'string', description: 'Date de fin AAAA-MM-JJ' },
      },
      required: ['type', 'du', 'au'],
    },
  },
  {
    name: 'fournisseurs',
    description: 'Liste des fournisseurs de lait et d’œufs : livré, vendu, en stock, déjà payé et reste à payer à chacun.',
    input_schema: { type: 'object' as const, properties: {} },
  },
];

const sansAccents = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Résumé d'un rapport en une ou deux phrases (réponses intégrées). */
export function rapportEnPhrase(r: Rapport, periode: string): string {
  const val = (v: number, t: string) => (t === 'fcfa' ? fcfa(v) : t === 'pourcent' ? `${v} %` : v.toLocaleString('fr-FR'));
  const chiffres = r.resume.map((x) => `${x.libelle.toLowerCase()} ${val(x.valeur, x.type)}`).join(', ');
  // Les premières lignes d'un tableau par client, livreur ou fournisseur.
  const s = r.sections.find((x) => x.lignes.length && x.colonnes[0]?.type === 'texte');
  let detail = '';
  if (s) {
    const iMontant = s.colonnes.map((c) => c.type).lastIndexOf('fcfa');
    const premiers = s.lignes.slice(0, 3).map((l) => (iMontant > 0 ? `${l[0]} (${fcfa(Number(l[iMontant]) || 0)})` : String(l[0])));
    detail = ` ${s.titre} : ${premiers.join(', ')}${s.lignes.length > 3 ? '…' : '.'}`;
  }
  return `${r.titre.replace('Rapport des ', '').replace(/^./, (c) => c.toUpperCase())} ${periode} : ${chiffres}.${detail}`;
}

/**
 * Réponses intégrées, utilisées quand aucune clé Claude n'est configurée
 * (ou si Claude ne répond pas). Elles couvrent les questions les plus courantes.
 */
export function reponseIntegree(question: string, d: Donnees): string {
  const q = question.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  if (/(ecoul|expir|perim|date limite)/.test(q)) {
    if (d.lotsAEcouler.length === 0) return 'Aucun lot n’expire dans les 12 prochaines heures. Tout va bien.';
    const liste = d.lotsAEcouler.map((l) => `${l.quantiteRestante} × ${l.produit} (lot ${l.code})`).join(', ');
    const valeur = d.lotsAEcouler.reduce((s, l) => s + l.valeurFcfa, 0);
    return `${d.lotsAEcouler.length} lot${d.lotsAEcouler.length > 1 ? 's' : ''} à écouler dans les 12 heures : ${liste}. Environ ${fcfa(valeur)} en jeu. Conseil : une promotion ou une vente aux boutiques avant ce soir.`;
  }
  if (/(oeuf|casse)/.test(q)) {
    const { cetteSemaine, semainePrecedente } = d.oeufsCasses;
    let tendance = '';
    if (semainePrecedente > 0) {
      const r = cetteSemaine / semainePrecedente;
      tendance = r >= 1.5 ? ` C’est ${r.toFixed(1).replace('.', ',')} fois plus que la semaine dernière.` : r <= 0.7 ? ' C’est moins que la semaine dernière.' : ' C’est proche de la semaine dernière.';
    }
    return `${cetteSemaine} œuf${cetteSemaine > 1 ? 's' : ''} cassé${cetteSemaine > 1 ? 's' : ''} sur les 7 derniers jours.${tendance}`;
  }
  if (/(perte|marge|benefice|mois)/.test(q)) {
    const m = d.mois;
    if (m.ventesFcfa > 0 && m.coutProduitsFcfa === 0) {
      return `Ce mois-ci : ventes livrées ${fcfa(m.ventesFcfa)}, pertes ${fcfa(m.pertesFcfa)}. Je ne connais pas encore le prix d’achat du lait et des œufs vendus, donc je ne peux pas calculer la vraie marge. Indiquez le prix d’achat quand vous enregistrez les collectes dans « Stock et lots ».`;
    }
    const dep = 'depensesFcfa' in m && m.depensesFcfa ? `, dépenses ${fcfa(m.depensesFcfa)}` : '';
    return `Ce mois-ci : ventes livrées ${fcfa(m.ventesFcfa)}, coût des produits ${fcfa(m.coutProduitsFcfa)}, pertes ${fcfa(m.pertesFcfa)}${dep}. Bénéfice net : ${fcfa(m.margeNetteFcfa)}, soit ${m.margePourcent} % des ventes.`;
  }
  if (/(vend|vente|commande|aujourd|jour|chiffre)/.test(q)) {
    const detail = d.venduAujourdhui.map((v) => `${v.quantite} × ${v.produit}`).join(', ');
    return `Aujourd’hui : ${fcfa(d.ventesDuJourFcfa)} de ventes, ${d.commandesDuJour} commande${d.commandesDuJour > 1 ? 's' : ''}.${detail ? ` Détail : ${detail}.` : ''}`;
  }
  return 'Je peux vous répondre sur les ventes, les dépenses, les règlements, les impayés, les livreurs, les clients, les fournisseurs, le lait à écouler, les œufs cassés, les pertes et la marge. Ajoutez « hier », « semaine », « mois » ou « année » pour changer la période.';
}

@Injectable()
export class AssistantService {
  private readonly log = new Logger('Assistant');
  private readonly claude: Anthropic | null;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(TableauDeBordService) private readonly tableau: TableauDeBordService,
    @Inject(RapportsService) private readonly rapports: RapportsService,
    @Inject(FournisseursService) private readonly fournisseurs: FournisseursService,
  ) {
    this.claude = config.ANTHROPIC_API_KEY ? new Anthropic({ apiKey: config.ANTHROPIC_API_KEY }) : null;
  }

  async donnees() {
    const resume = await this.tableau.resume();
    const jour = resume.jour;

    const venduAujourdhui = await this.db
      .select({
        produit: sql<string>`${produits.nom} || ' ' || ${produits.format}`,
        quantite: sql<number>`sum(${lignesCommande.quantite})::int`,
      })
      .from(lignesCommande)
      .innerJoin(commandes, eq(commandes.id, lignesCommande.commandeId))
      .innerJoin(produits, eq(produits.id, lignesCommande.produitId))
      .where(and(jourEffectifEntre(this.config.TZ_ENTREPRISE, jour, jour), ne(commandes.statut, 'annulee')))
      .groupBy(produits.id);

    const maintenant = Date.now();
    const il7j = new Date(maintenant - 7 * 86400_000);
    const il14j = new Date(maintenant - 14 * 86400_000);
    const casses = async (depuis: Date, jusqua: Date) => {
      const [r] = await this.db
        .select({ n: sql<number>`coalesce(sum(${pertes.quantite}), 0)::int` })
        .from(pertes)
        .innerJoin(produits, eq(produits.id, pertes.produitId))
        .where(and(eq(produits.categorie, 'oeufs'), eq(pertes.raison, 'casse'), gte(pertes.creeLe, depuis), lt(pertes.creeLe, jusqua)));
      return r.n;
    };

    return {
      ...resume,
      venduAujourdhui,
      oeufsCasses: {
        cetteSemaine: await casses(il7j, new Date(maintenant + 1000)),
        semainePrecedente: await casses(il14j, il7j),
      },
    };
  }

  /** Exécute un outil demandé par Claude. Les tableaux longs sont coupés pour rester légers. */
  private async outil(nom: string, entree: Record<string, unknown>) {
    if (nom === 'fournisseurs') {
      return (await this.fournisseurs.lister()).map((f) => ({ nom: f.nom, actif: f.actif, localite: f.localite, ...f.situation }));
    }
    if (nom === 'rapport') {
      const r = await this.rapports.rapport(String(entree.type), String(entree.du ?? ''), String(entree.au ?? ''));
      return { ...r, sections: r.sections.map((s) => ({ ...s, lignes: s.lignes.slice(0, 60), lignesEnTout: s.lignes.length })) };
    }
    throw new Error(`Outil inconnu : ${nom}`);
  }

  /** Phrase sur le stock restant par produit. */
  async phraseStock(): Promise<string> {
    const { lignes, lotsBientot, lotsExpires } = await this.rapports.stockActuel();
    const dispo = lignes.filter((l) => l.disponible > 0);
    const epuises = lignes.filter((l) => l.disponible === 0).map((l) => l.produit);
    const bas = lignes.filter((l) => l.etat === 'Bas').map((l) => l.produit);
    let t = dispo.length
      ? `Stock disponible maintenant : ${dispo.map((l) => `${l.disponible} × ${l.produit}`).join(', ')}. Valeur : ${fcfa(dispo.reduce((s, l) => s + l.valeurFcfa, 0))}.`
      : 'Il ne reste aucun produit disponible en stock.';
    if (epuises.length) t += ` Épuisé : ${epuises.join(', ')}.`;
    if (bas.length) t += ` Stock bas : ${bas.join(', ')}.`;
    if (lotsBientot.length) t += ` ${lotsBientot.length} lot${lotsBientot.length > 1 ? 's' : ''} expire${lotsBientot.length > 1 ? 'nt' : ''} dans les 24 heures (${lotsBientot.map((l) => `${l.quantite} × ${l.produit}`).join(', ')}).`;
    if (lotsExpires.length) t += ` ${lotsExpires.length} lot${lotsExpires.length > 1 ? 's' : ''} expiré${lotsExpires.length > 1 ? 's' : ''} à retirer du stock.`;
    return t;
  }

  /** Phrase sur les impayés en retard. */
  async phraseRetard(): Promise<string> {
    const r = await this.rapports.impayesEnRetard();
    if (!r.clients.length) return `Aucun impayé de plus de ${JOURS_RETARD} jours. Bravo !`;
    const top = r.clients.slice(0, 4).map((c) => `${c.client} ${fcfa(c.montantFcfa)} depuis ${c.jours} jours${c.telephone ? ` (${c.telephone})` : ''}`);
    return `${fcfa(r.totalFcfa)} d'impayés en retard de plus de ${JOURS_RETARD} jours, chez ${r.clients.length} client${r.clients.length > 1 ? 's' : ''} : ${top.join(', ')}${r.clients.length > 4 ? '…' : '.'} Pensez à les relancer.`;
  }

  /** Résumé du matin : la journée d'hier, le stock, l'argent à récupérer. */
  async resumeDuMatin(): Promise<Reponse> {
    const d = await this.donnees();
    const hier = decalerJour(d.jour, -1);
    const val = (r: Rapport, debut: string) => r.resume.find((x) => x.libelle.startsWith(debut))?.valeur ?? 0;
    const [ventes, regs, deps, livs] = await Promise.all([
      this.rapports.rapport('ventes', hier, hier),
      this.rapports.rapport('reglements', hier, hier),
      this.rapports.rapport('depenses', hier, hier),
      this.rapports.rapport('livreurs', hier, hier),
    ]);
    const parties = [
      `Bonjour ! Hier (${dateFr(hier)}) : ${val(ventes, 'Commandes')} commande${val(ventes, 'Commandes') > 1 ? 's' : ''}, ventes ${fcfa(val(ventes, 'Ventes'))}, argent reçu ${fcfa(val(regs, 'Total reçu'))}, dépenses ${fcfa(val(deps, 'Total des dépenses'))}.`,
    ];
    const resteLivreurs = val(livs, 'Reste à verser');
    if (resteLivreurs > 0) parties.push(`Les livreurs doivent encore verser ${fcfa(resteLivreurs)}.`);
    parties.push(await this.phraseStock());
    parties.push(await this.phraseRetard());
    if (d.commandesDuJour > 0) parties.push(`${d.commandesDuJour} commande${d.commandesDuJour > 1 ? 's' : ''} prévue${d.commandesDuJour > 1 ? 's' : ''} aujourd'hui.`);
    return { reponse: parties.join(' '), source: 'integree', rapport: { type: 'stock', du: hier, au: hier } };
  }

  /** Réponses intégrées étendues (sans clé Claude). */
  async reponseSansClaude(question: string, d: Donnees, du?: string, au?: string): Promise<Omit<Reponse, 'source'>> {
    const q = sansAccents(question);
    const j = d.jour;
    const p = periodeDe(question, j, du, au);
    const ou = (defaut: Periode) => (p.choisie ? p : defaut);
    const mois: Periode = { du: `${j.slice(0, 7)}-01`, au: j, texte: 'ce mois-ci', choisie: false };
    const lire = async (type: string, per: Periode = p) => ({
      reponse: rapportEnPhrase(await this.rapports.rapport(type, per.du, per.au), per.texte),
      rapport: { type, du: per.du, au: per.au },
    });

    if (/resume|bilan|matin|point du jour/.test(q)) return this.resumeDuMatin();
    if (/retard|relanc/.test(q) && !/client potentiel/.test(q))
      return { reponse: await this.phraseRetard(), rapport: { type: 'impayes', du: '2000-01-01', au: j } };
    if (/stock|reste|disponible|epuise|inventaire|lot|ecoul|expir|perim/.test(q) && !/impaye|doit|dette|verse/.test(q))
      return { reponse: await this.phraseStock(), rapport: { type: 'stock', du: p.du, au: p.au } };
    if (/depense|charbon|courant|electric|salaire|carburant|essence|emballage|sachet|loyer|musaka|warisɔrɔ/.test(q))
      return lire('depenses', p.choisie || /aujourd|\bbi\b/.test(q) ? p : mois);
    if (/impaye|dette|doit|doivent|credit|juru/.test(q))
      return lire('impayes', ou({ du: '2000-01-01', au: j, texte: 'à ce jour', choisie: false }));
    if (/fournisseur|eleveur|sɔrɔbaga/.test(q)) {
      const l = await this.fournisseurs.lister();
      if (!l.length) return { reponse: 'Aucun fournisseur enregistré.' };
      const total = l.reduce((s, f) => s + Math.max(0, f.situation.resteAPayerFcfa), 0);
      const top = l.filter((f) => f.situation.resteAPayerFcfa > 0).sort((a, b) => b.situation.resteAPayerFcfa - a.situation.resteAPayerFcfa).slice(0, 3);
      return { reponse: `Vous devez ${fcfa(total)} aux fournisseurs.${top.length ? ` ${top.map((f) => `${f.nom} : ${fcfa(f.situation.resteAPayerFcfa)}`).join(', ')}.` : ''}` };
    }
    if (/livreur|tricycle|moto|verse|versement|course/.test(q)) return lire('livreurs');
    if (/reglement|encaiss|caisse|argent|recu|sara\b|wari/.test(q)) return lire('reglements');
    if (/client|meilleur|nouveau/.test(q)) return lire('clients', ou(mois));
    if (/marge|benefice/.test(q)) {
      if (p.choisie && !/\bmois\b|kalo/.test(q)) return lire('marges');
      return { reponse: reponseIntegree(question, d), rapport: { type: 'marges', du: mois.du, au: mois.au } };
    }
    if (p.choisie && /vend|vente|feere|commande|chiffre/.test(q)) return lire('ventes');
    if (/oeuf|casse/.test(q)) return { reponse: reponseIntegree(question, d) };
    if (/perte/.test(q)) return { reponse: reponseIntegree(question, d), rapport: { type: 'marges', du: mois.du, au: mois.au } };
    if (/feere|nono|nɔnɔ|vend|vente|commande|aujourd|chiffre/.test(q))
      return { reponse: reponseIntegree('ventes du jour', d), rapport: { type: 'ventes', du: j, au: j } };
    if (p.choisie) return lire('ventes');
    return { reponse: reponseIntegree(question, d) };
  }

  async repondre(question: string, du?: string, au?: string): Promise<Reponse> {
    const d = await this.donnees();
    if (!this.claude) return { ...(await this.reponseSansClaude(question, d, du, au)), source: 'integree' };

    const p = periodeDe(question, d.jour, du, au);
    let rapport: RapportLie | undefined;
    try {
      const messages: Anthropic.Beta.BetaMessageParam[] = [
        {
          role: 'user',
          content:
            `Aujourd'hui : ${d.jour}.\n` +
            (du || au ? `Période choisie par l'utilisateur : du ${p.du} au ${p.au}. Utilise ces dates.\n` : '') +
            `Résumé du logiciel (JSON, montants en FCFA) :\n${JSON.stringify(d)}\n\nQuestion : ${question}`,
        },
      ];
      for (let tour = 0; tour < 6; tour++) {
        const r = await this.claude.beta.messages.create({
          model: this.config.ASSISTANT_MODELE,
          max_tokens: 4000,
          output_config: { effort: 'low' },
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          system: CONSIGNES,
          tools: OUTILS,
          messages,
        });
        if (r.stop_reason === 'refusal') throw new Error('refus');
        if (r.stop_reason === 'tool_use') {
          messages.push({ role: 'assistant', content: r.content as Anthropic.Beta.BetaContentBlockParam[] });
          const appels = r.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use');
          const resultats = await Promise.all(
            appels.map(async (a): Promise<Anthropic.Beta.BetaToolResultBlockParam> => {
              try {
                const entree = (a.input ?? {}) as Record<string, unknown>;
                if (a.name === 'rapport') rapport = { type: String(entree.type), du: String(entree.du ?? d.jour), au: String(entree.au ?? d.jour) };
                return { type: 'tool_result', tool_use_id: a.id, content: JSON.stringify(await this.outil(a.name, entree)) };
              } catch (e) {
                return { type: 'tool_result', tool_use_id: a.id, content: `Erreur : ${e instanceof Error ? e.message : e}`, is_error: true };
              }
            }),
          );
          messages.push({ role: 'user', content: resultats });
          continue;
        }
        const texte = r.content
          .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
          .map((b) => b.text)
          .join('\n')
          .trim();
        if (!texte) throw new Error('réponse vide');
        return { reponse: texte, source: 'claude', rapport };
      }
      throw new Error('trop d’étapes');
    } catch (e) {
      // Si Claude ne répond pas, l'équipe a quand même une réponse.
      this.log.warn(`Claude indisponible, réponse intégrée : ${e instanceof Error ? e.message : e}`);
      return { ...(await this.reponseSansClaude(question, d, du, au)), source: 'integree' };
    }
  }
}

/** Heure locale (0-23) où le résumé du matin est envoyé sur les téléphones de l'équipe. */
export const HEURE_RESUME = 7;
const CLE_RESUME = 'resume_matin_dernier';

/**
 * Envoie chaque matin, à partir de 7 h (heure de Bamako), le résumé du jour
 * en notification à l'équipe (admin et employés). Une seule fois par jour.
 */
@Injectable()
export class ResumeMatinService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger('ResumeMatin');
  private minuteur?: NodeJS.Timeout;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(AssistantService) private readonly assistant: AssistantService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test') return;
    this.minuteur = setInterval(() => void this.verifier(), 5 * 60_000);
    this.minuteur.unref();
    setTimeout(() => void this.verifier(), 30_000).unref();
  }

  onApplicationShutdown() {
    if (this.minuteur) clearInterval(this.minuteur);
  }

  async verifier(maintenant = new Date()) {
    try {
      const tz = this.config.TZ_ENTREPRISE;
      const heure = Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(maintenant));
      if (heure < HEURE_RESUME) return false;
      const jour = jourActuel(tz, maintenant);
      // On réserve la journée avant d'envoyer : jamais deux résumés le même jour.
      const pris = await this.db
        .insert(parametres)
        .values({ cle: CLE_RESUME, valeur: jour })
        .onConflictDoUpdate({ target: parametres.cle, set: { valeur: jour }, setWhere: sql`${parametres.valeur} <> ${jour}` })
        .returning();
      if (!pris.length) return false;
      const r = await this.assistant.resumeDuMatin();
      await this.notifications.envoyerATous({ titre: '☀️ Résumé du matin', corps: r.reponse, url: '/gestion/assistant?resume=1', tag: 'resume-matin' });
      this.log.log('Résumé du matin envoyé');
      return true;
    } catch (e) {
      this.log.warn(`Résumé du matin non envoyé : ${e instanceof Error ? e.message : e}`);
      return false;
    }
  }
}

@Controller('assistant')
@UseGuards(ConnecteGuard)
export class AssistantController {
  constructor(@Inject(AssistantService) private readonly service: AssistantService) {}

  @Post()
  async repondre(@Body(new ZodPipe(questionSchema)) body: z.infer<typeof questionSchema>) {
    return saluer(await this.service.repondre(body.question, body.du, body.au));
  }

  @Get('resume')
  async resume() {
    return saluer(await this.service.resumeDuMatin());
  }
}
