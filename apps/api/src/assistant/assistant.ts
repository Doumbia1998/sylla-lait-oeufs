import { Body, Controller, Inject, Injectable, Logger, Post, UseGuards } from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import { and, eq, gte, lt, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { ConnecteGuard } from '../auth/auth';
import { Config } from '../config';
import { jourActuel } from '../commun/dates';
import { CONFIG } from '../commun/tokens';
import { ZodPipe } from '../commun/zod.pipe';
import { DB, Db } from '../db/client';
import { commandes, lignesCommande, pertes, produits } from '../db/schema';
import { TableauDeBordService } from '../tableau-de-bord/tableau-de-bord';
import { RapportsService } from '../rapports/rapports';
import { Rapport } from '../rapports/document';
import { FournisseursService } from '../fournisseurs/fournisseurs';
import { jourEffectifEntre } from '../commandes/jour-effectif';

const questionSchema = z.object({ question: z.string().trim().min(1).max(500) });

const fcfa = (n: number) => `${n.toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ')} FCFA`;

/** Chiffres utiles à l'assistant, lus dans la base au moment de la question. */
export type Donnees = Awaited<ReturnType<AssistantService['donnees']>>;

const CONSIGNES = `Tu es l'assistant de gestion de Sylla Ferme (lait frais, fenê et œufs, à Bamako).
Tu réponds à l'équipe de la ferme, en 1 à 5 phrases courtes, comme dans une messagerie.
Réponds dans la langue de la question : en français simple, ou en bamanankan (bambara) si la question est en bamanankan. En bamanankan, garde les chiffres et les noms des produits comme ils sont, et écris les montants en FCFA.
Tes réponses peuvent être lues à voix haute : pas de tableaux, pas de markdown.
Tu as des outils pour lire tout le logiciel : ventes, règlements, impayés par client, livreurs (encaissé, versé, frais), marges (avec le bénéfice net après dépenses), clients, fournisseurs, dépenses (charbon, électricité, salaires…). Utilise-les dès que la question en a besoin, avec les bonnes dates (aujourd'hui = la date donnée).
Tu t'appuies uniquement sur ces chiffres. Si un chiffre manque, dis-le simplement. Tu peux donner un conseil court et concret.`;

/** Outils que Claude peut appeler pour lire les données de l'application. */
const OUTILS = [
  {
    name: 'rapport',
    description:
      "Lit un rapport du logiciel sur une période. ventes : ventes par jour et par produit. reglements : argent reçu (grands clients, payé d'avance, encaissé par les livreurs, versé en caisse). impayes : ce que chaque client doit encore. livreurs : courses, encaissé, versé, reste à verser, frais de livraison, détail des livraisons. marges : bénéfice par produit et bénéfice net après dépenses. depenses : dépenses par catégorie (charbon, électricité, salaires…), par jour et en détail. clients : meilleurs clients, nouveaux, à relancer.",
    input_schema: {
      type: 'object' as const,
      properties: {
        type: { type: 'string', enum: ['ventes', 'reglements', 'impayes', 'livreurs', 'marges', 'clients', 'depenses'] },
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

  if (/(ecoul|expir|perim|date limite|lot)/.test(q)) {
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

  /** Réponses intégrées étendues (sans clé Claude) : impayés, règlements, livreurs, fournisseurs, clients. */
  async reponseSansClaude(question: string, d: Donnees): Promise<string> {
    const q = sansAccents(question);
    const j = d.jour;
    const decaler = (n: number) => {
      const x = new Date(`${j}T12:00:00Z`);
      x.setUTCDate(x.getUTCDate() + n);
      return x.toISOString().slice(0, 10);
    };
    let periode = { du: j, au: j, texte: "aujourd'hui" };
    if (/\bhier\b|kunun/.test(q)) periode = { du: decaler(-1), au: decaler(-1), texte: 'hier' };
    else if (/semaine|7 jours|dogokun/.test(q)) periode = { du: decaler(-6), au: j, texte: 'sur les 7 derniers jours' };
    else if (/\bmois\b|kalo/.test(q)) periode = { du: `${j.slice(0, 7)}-01`, au: j, texte: 'ce mois-ci' };
    else if (/annee|\ban\b|\bsan\b/.test(q)) periode = { du: `${j.slice(0, 4)}-01-01`, au: j, texte: 'cette année' };

    const lire = async (type: string, p = periode) => rapportEnPhrase(await this.rapports.rapport(type, p.du, p.au), p.texte);
    if (/depense|charbon|courant|electric|salaire|carburant|essence|emballage|sachet|loyer|musaka|warisɔrɔ/.test(q))
      return lire('depenses', periode.du === j && !/aujourd|\bbi\b/.test(q) ? { du: `${j.slice(0, 7)}-01`, au: j, texte: 'ce mois-ci' } : periode);
    if (/impaye|dette|doit|doivent|credit|juru/.test(q)) return lire('impayes', periode.du === j ? { du: '2000-01-01', au: j, texte: 'à ce jour' } : periode);
    if (/fournisseur|eleveur|sɔrɔbaga/.test(q)) {
      const l = await this.fournisseurs.lister();
      if (!l.length) return 'Aucun fournisseur enregistré.';
      const total = l.reduce((s, f) => s + Math.max(0, f.situation.resteAPayerFcfa), 0);
      const top = l.filter((f) => f.situation.resteAPayerFcfa > 0).sort((a, b) => b.situation.resteAPayerFcfa - a.situation.resteAPayerFcfa).slice(0, 3);
      return `Vous devez ${fcfa(total)} aux fournisseurs.${top.length ? ` ${top.map((f) => `${f.nom} : ${fcfa(f.situation.resteAPayerFcfa)}`).join(', ')}.` : ''}`;
    }
    if (/livreur|tricycle|moto|verse|versement|course/.test(q)) return lire('livreurs');
    if (/reglement|encaiss|caisse|argent|recu|sara\b|wari/.test(q)) return lire('reglements');
    if (/client|relanc|meilleur|nouveau/.test(q)) return lire('clients', periode.du === j ? { du: `${j.slice(0, 7)}-01`, au: j, texte: 'ce mois-ci' } : periode);
    if (periode.du !== j && /vend|vente|feere|commande/.test(q)) return lire('ventes');
    if (/feere|nono|nɔnɔ/.test(q)) return reponseIntegree('ventes du jour', d);
    return reponseIntegree(question, d);
  }

  async repondre(question: string): Promise<{ reponse: string; source: 'claude' | 'integree' }> {
    const d = await this.donnees();
    if (!this.claude) return { reponse: await this.reponseSansClaude(question, d), source: 'integree' };

    try {
      const messages: Anthropic.Beta.BetaMessageParam[] = [
        {
          role: 'user',
          content: `Aujourd'hui : ${d.jour}.\nRésumé du logiciel (JSON, montants en FCFA) :\n${JSON.stringify(d)}\n\nQuestion : ${question}`,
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
                return { type: 'tool_result', tool_use_id: a.id, content: JSON.stringify(await this.outil(a.name, (a.input ?? {}) as Record<string, unknown>)) };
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
        return { reponse: texte, source: 'claude' };
      }
      throw new Error('trop d’étapes');
    } catch (e) {
      // Si Claude ne répond pas, l'équipe a quand même une réponse.
      this.log.warn(`Claude indisponible, réponse intégrée : ${e instanceof Error ? e.message : e}`);
      return { reponse: await this.reponseSansClaude(question, d), source: 'integree' };
    }
  }
}

@Controller('assistant')
@UseGuards(ConnecteGuard)
export class AssistantController {
  constructor(@Inject(AssistantService) private readonly service: AssistantService) {}

  @Post()
  repondre(@Body(new ZodPipe(questionSchema)) body: z.infer<typeof questionSchema>) {
    return this.service.repondre(body.question);
  }
}
