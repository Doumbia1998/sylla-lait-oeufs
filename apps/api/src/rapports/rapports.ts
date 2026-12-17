import { BadRequestException, Controller, Get, Inject, Injectable, Param, Query, Res, UseGuards } from '@nestjs/common';
import { and, asc, eq, gte, lte, ne, sql } from 'drizzle-orm';
import { ConnecteGuard } from '../auth/auth';
import { jourActuel } from '../commun/dates';
import { CONFIG } from '../commun/tokens';
import { Config } from '../config';
import { DB, Db } from '../db/client';
import { clients, commandes, lignesCommande, livreurs, lots, pertes, produits, reglements, versementsLivreurs } from '../db/schema';
import { situationLivreur } from '../livreurs/situation';
import { dateFr, Rapport, somme, taux } from './document';
import { LigneVendue, margeDesLignes, moyennesAchat } from './marge';
import { resteCommandeSite, resteParCommande, totauxImpayes } from './impayes';
import { rapportEnPdf } from './pdf';

const MODES: Record<string, string> = {
  especes: 'Espèces',
  virement: 'Virement',
  cheque: 'Chèque',
  orange_money: 'Orange Money',
  moov_money: 'Moov Money',
  wave: 'Wave',
  credit: 'Crédit',
};
const TYPES = ['ventes', 'reglements', 'impayes', 'livreurs', 'marges', 'clients'] as const;
type TypeRapport = (typeof TYPES)[number];
const JOUR = /^\d{4}-\d{2}-\d{2}$/;

@Injectable()
export class RapportsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  private aujourdhui() {
    return jourActuel(this.config.TZ_ENTREPRISE);
  }

  periode(du?: string, au?: string) {
    const j = this.aujourdhui();
    const d = du && JOUR.test(du) ? du : j;
    const a = au && JOUR.test(au) ? au : d > j ? d : j;
    if (d > a) throw new BadRequestException('La date de début doit être avant la date de fin');
    return { du: d, au: a };
  }

  async rapport(type: string, du?: string, au?: string): Promise<Rapport> {
    if (!TYPES.includes(type as TypeRapport)) throw new BadRequestException('Rapport inconnu');
    const p = this.periode(du, au);
    switch (type as TypeRapport) {
      case 'ventes':
        return this.ventes(p.du, p.au);
      case 'reglements':
        return this.reglements(p.du, p.au);
      case 'impayes':
        return this.impayes(p.du, p.au);
      case 'livreurs':
        return this.livreurs(p.du, p.au);
      case 'marges':
        return this.marges(p.du, p.au);
      case 'clients':
        return this.clientsPotentiels(p.du, p.au);
    }
  }

  async ventes(du: string, au: string): Promise<Rapport> {
    const liste = await this.db
      .select()
      .from(commandes)
      .where(and(gte(commandes.dateLivraison, du), lte(commandes.dateLivraison, au), ne(commandes.statut, 'annulee')))
      .orderBy(asc(commandes.dateLivraison));
    const parJour = new Map<string, typeof liste>();
    for (const c of liste) parJour.set(c.dateLivraison, [...(parJour.get(c.dateLivraison) ?? []), c]);
    const payees = (l: typeof liste) => somme(l.filter((c) => c.modePaiement !== 'credit' && c.statutPaiement === 'paye'), (c) => c.totalFcfa);
    const credit = (l: typeof liste) => somme(l.filter((c) => c.modePaiement === 'credit'), (c) => c.totalFcfa);
    const attente = (l: typeof liste) => somme(l.filter((c) => c.modePaiement !== 'credit' && c.statutPaiement !== 'paye'), (c) => c.totalFcfa);
    const ligne = (l: typeof liste) => [l.length, somme(l, (c) => c.totalFcfa), somme(l, (c) => c.fraisLivraisonFcfa), payees(l), credit(l), attente(l)];

    const produitsVendus = await this.db
      .select({
        nom: produits.nom,
        format: produits.format,
        quantite: sql<number>`sum(${lignesCommande.quantite})::int`,
        montant: sql<number>`sum(${lignesCommande.quantite} * ${lignesCommande.prixUnitaireFcfa})::int`,
      })
      .from(lignesCommande)
      .innerJoin(commandes, eq(commandes.id, lignesCommande.commandeId))
      .innerJoin(produits, eq(produits.id, lignesCommande.produitId))
      .where(and(gte(commandes.dateLivraison, du), lte(commandes.dateLivraison, au), ne(commandes.statut, 'annulee')))
      .groupBy(produits.id, produits.nom, produits.format, produits.ordre)
      .orderBy(asc(produits.ordre));

    const t = ligne(liste);
    return {
      titre: 'Rapport des ventes',
      du,
      au,
      resume: [
        { libelle: 'Ventes (produits)', valeur: t[1], type: 'fcfa' },
        { libelle: 'Commandes', valeur: t[0], type: 'nombre' },
        { libelle: 'Payé', valeur: t[3], type: 'fcfa', accent: 'vert' },
        { libelle: 'À crédit (grands clients)', valeur: t[4], type: 'fcfa' },
        { libelle: 'Pas encore payé', valeur: t[5], type: 'fcfa', accent: 'rouge' },
        { libelle: 'Frais de livraison', valeur: t[2], type: 'fcfa' },
      ],
      sections: [
        {
          titre: 'Ventes par jour',
          colonnes: [
            { titre: 'Date', type: 'date' },
            { titre: 'Commandes', type: 'nombre' },
            { titre: 'Ventes', type: 'fcfa' },
            { titre: 'Livraison', type: 'fcfa' },
            { titre: 'Payé', type: 'fcfa' },
            { titre: 'À crédit', type: 'fcfa' },
            { titre: 'Non payé', type: 'fcfa' },
          ],
          lignes: [...parJour.entries()].map(([j, l]) => [j, ...ligne(l)]),
          total: ['Total', ...t],
          vide: 'Aucune vente sur cette période.',
        },
        {
          titre: 'Ventes par produit',
          colonnes: [
            { titre: 'Produit', type: 'texte' },
            { titre: 'Quantité', type: 'nombre' },
            { titre: 'Montant', type: 'fcfa' },
          ],
          lignes: produitsVendus.map((p) => [`${p.nom} · ${p.format}`, p.quantite, p.montant]),
          total: ['Total', somme(produitsVendus, (p) => p.quantite), somme(produitsVendus, (p) => p.montant)],
          vide: 'Aucun produit vendu.',
        },
      ],
    };
  }

  async reglements(du: string, au: string): Promise<Rapport> {
    const regs = await this.db
      .select({ r: reglements, client: clients.nom })
      .from(reglements)
      .innerJoin(clients, eq(clients.id, reglements.clientId))
      .where(and(gte(reglements.recuLe, du), lte(reglements.recuLe, au)))
      .orderBy(asc(reglements.recuLe), asc(reglements.id));
    const payees = await this.db
      .select({ c: commandes, client: clients.nom })
      .from(commandes)
      .innerJoin(clients, eq(clients.id, commandes.clientId))
      .where(
        and(
          gte(commandes.dateLivraison, du),
          lte(commandes.dateLivraison, au),
          ne(commandes.statut, 'annulee'),
          ne(commandes.modePaiement, 'credit'),
          eq(commandes.statutPaiement, 'paye'),
        ),
      );
    const jours = [...new Set([...regs.map((x) => x.r.recuLe), ...payees.map((x) => x.c.dateLivraison)])].sort();
    const parJour = jours.map((j) => {
      const a = somme(regs.filter((x) => x.r.recuLe === j), (x) => x.r.montantFcfa);
      const b = somme(payees.filter((x) => x.c.dateLivraison === j), (x) => x.c.totalFcfa);
      return [j, a, b, a + b];
    });
    const parMode = new Map<string, number>();
    for (const x of regs) parMode.set(x.r.mode, (parMode.get(x.r.mode) ?? 0) + x.r.montantFcfa);
    for (const x of payees) parMode.set(x.c.modePaiement, (parMode.get(x.c.modePaiement) ?? 0) + x.c.totalFcfa);
    const totalRegs = somme(regs, (x) => x.r.montantFcfa);
    const totalPayees = somme(payees, (x) => x.c.totalFcfa);
    return {
      titre: 'Rapport des règlements',
      du,
      au,
      resume: [
        { libelle: 'Total reçu', valeur: totalRegs + totalPayees, type: 'fcfa', accent: 'vert' },
        { libelle: 'Règlements des grands clients', valeur: totalRegs, type: 'fcfa' },
        { libelle: 'Commandes payées', valeur: totalPayees, type: 'fcfa' },
        { libelle: 'Nombre de règlements', valeur: regs.length, type: 'nombre' },
      ],
      sections: [
        {
          titre: 'Règlements par jour',
          colonnes: [
            { titre: 'Date', type: 'date' },
            { titre: 'Grands clients', type: 'fcfa' },
            { titre: 'Commandes payées', type: 'fcfa' },
            { titre: 'Total', type: 'fcfa' },
          ],
          lignes: parJour,
          total: ['Total', totalRegs, totalPayees, totalRegs + totalPayees],
          vide: 'Aucun règlement sur cette période.',
        },
        {
          titre: 'Par mode de paiement',
          colonnes: [
            { titre: 'Mode', type: 'texte' },
            { titre: 'Montant', type: 'fcfa' },
          ],
          lignes: [...parMode.entries()].sort((a, b) => b[1] - a[1]).map(([m, v]) => [MODES[m] ?? m, v]),
          vide: 'Aucun paiement.',
        },
        {
          titre: 'Détail des règlements des grands clients',
          colonnes: [
            { titre: 'Date', type: 'date' },
            { titre: 'Client', type: 'texte' },
            { titre: 'Mode', type: 'texte' },
            { titre: 'Référence', type: 'texte' },
            { titre: 'Montant', type: 'fcfa' },
          ],
          lignes: regs.map((x) => [x.r.recuLe, x.client, MODES[x.r.mode], x.r.reference ?? '', x.r.montantFcfa]),
          total: ['Total', '', '', '', totalRegs],
          vide: 'Aucun règlement de grand client.',
        },
      ],
    };
  }

  /** Tous les impayés connus aujourd'hui (grands clients à crédit + commandes livrées non payées). */
  private async tousLesImpayes() {
    const tz = this.config.TZ_ENTREPRISE;
    const credit = await this.db
      .select({ id: commandes.id, clientId: commandes.clientId, creeLe: commandes.creeLe, totalFcfa: commandes.totalFcfa })
      .from(commandes)
      .where(and(eq(commandes.modePaiement, 'credit'), ne(commandes.statut, 'annulee')));
    const regle = await this.db
      .select({ clientId: reglements.clientId, total: sql<number>`sum(${reglements.montantFcfa})::int` })
      .from(reglements)
      .groupBy(reglements.clientId);
    const restes = resteParCommande(
      credit.map((c) => ({ id: c.id, clientId: c.clientId, date: jourActuel(tz, c.creeLe), montantFcfa: c.totalFcfa })),
      new Map(regle.map((r) => [r.clientId, r.total])),
    );
    const site = await this.db
      .select()
      .from(commandes)
      .where(and(ne(commandes.modePaiement, 'credit'), eq(commandes.statut, 'livree'), eq(commandes.statutPaiement, 'en_attente')));
    const items = [
      ...restes.map((r) => ({ commandeId: r.id, clientId: r.clientId, date: r.date, montantFcfa: r.resteFcfa, type: 'Grand client (crédit)' })),
      ...site
        .map((c) => ({ commandeId: c.id, clientId: c.clientId, date: c.dateLivraison, montantFcfa: resteCommandeSite(c), type: 'Livrée, non payée' }))
        .filter((x) => x.montantFcfa > 0),
    ];
    const infos = await this.db.select({ id: clients.id, nom: clients.nom, telephone: clients.telephone }).from(clients);
    const parId = new Map(infos.map((c) => [c.id, c]));
    return items.map((i) => ({ ...i, client: parId.get(i.clientId)?.nom ?? '?', telephone: parId.get(i.clientId)?.telephone ?? '' }));
  }

  async impayes(du: string, au: string): Promise<Rapport> {
    const jour = this.aujourdhui();
    const tous = await this.tousLesImpayes();
    const t = totauxImpayes(tous, jour);
    const periode = tous.filter((i) => i.date >= du && i.date <= au).sort((a, b) => a.date.localeCompare(b.date) || a.commandeId - b.commandeId);
    const parClient = new Map<number, typeof periode>();
    for (const i of periode) parClient.set(i.clientId, [...(parClient.get(i.clientId) ?? []), i]);
    const clientsTries = [...parClient.values()].sort((a, b) => somme(b, (x) => x.montantFcfa) - somme(a, (x) => x.montantFcfa));
    const totalPeriode = somme(periode, (x) => x.montantFcfa);
    return {
      titre: 'Rapport des impayés',
      du,
      au,
      resume: [
        { libelle: 'Impayé global', valeur: t.global, type: 'fcfa', accent: 'rouge' },
        { libelle: `Impayé du jour (${dateFr(jour)})`, valeur: t.jour, type: 'fcfa' },
        { libelle: 'Impayé du mois', valeur: t.mois, type: 'fcfa' },
        { libelle: "Impayé de l'année", valeur: t.annee, type: 'fcfa' },
        { libelle: 'Impayé sur la période choisie', valeur: totalPeriode, type: 'fcfa', accent: 'rouge' },
        { libelle: 'Clients concernés', valeur: parClient.size, type: 'nombre' },
      ],
      sections: [
        {
          titre: 'Impayés par client (période choisie)',
          colonnes: [
            { titre: 'Client', type: 'texte' },
            { titre: 'Téléphone', type: 'texte' },
            { titre: 'Commandes', type: 'nombre' },
            { titre: 'Depuis le', type: 'date' },
            { titre: 'Reste à payer', type: 'fcfa' },
          ],
          lignes: clientsTries.map((l) => [l[0].client, l[0].telephone, l.length, l[0].date, somme(l, (x) => x.montantFcfa)]),
          total: ['Total', '', periode.length, '', totalPeriode],
          vide: 'Aucun impayé sur cette période.',
        },
        {
          titre: 'Détail des commandes impayées',
          colonnes: [
            { titre: 'Date', type: 'date' },
            { titre: 'N°', type: 'texte' },
            { titre: 'Client', type: 'texte' },
            { titre: 'Type', type: 'texte' },
            { titre: 'Reste à payer', type: 'fcfa' },
          ],
          lignes: periode.map((i) => [i.date, String(i.commandeId), i.client, i.type, i.montantFcfa]),
          total: ['Total', '', '', '', totalPeriode],
          vide: 'Aucune commande impayée.',
        },
      ],
      note: "Les règlements des grands clients paient d'abord leurs commandes les plus anciennes.",
    };
  }

  async livreurs(du: string, au: string): Promise<Rapport> {
    const liste = await this.db.select().from(livreurs).orderBy(asc(livreurs.nom));
    const courses = await this.db
      .select()
      .from(commandes)
      .where(and(gte(commandes.dateLivraison, du), lte(commandes.dateLivraison, au), sql`${commandes.livreurId} is not null`));
    const vers = await this.db
      .select()
      .from(versementsLivreurs)
      .where(and(gte(versementsLivreurs.jour, du), lte(versementsLivreurs.jour, au)));
    const parLivreur = liste
      .map((l) => {
        const c = courses.filter((x) => x.livreurId === l.id);
        const v = vers.filter((x) => x.livreurId === l.id);
        return { l, c, v, s: situationLivreur(c, v.map((x) => x.montantFcfa), l.type) };
      })
      .filter((x) => x.c.length > 0 || x.v.length > 0);
    const parJour: (string | number)[][] = [];
    for (const { l, c, v } of parLivreur) {
      const jours = [...new Set([...c.map((x) => x.dateLivraison), ...v.map((x) => x.jour)])].sort();
      for (const j of jours) {
        const s = situationLivreur(
          c.filter((x) => x.dateLivraison === j),
          v.filter((x) => x.jour === j).map((x) => x.montantFcfa),
          l.type,
        );
        parJour.push([j, l.nom, s.livrees, s.encaisseFcfa, s.verseFcfa, s.resteAVerserFcfa]);
      }
    }
    parJour.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    const tot = (f: (s: ReturnType<typeof situationLivreur>) => number) => somme(parLivreur, (x) => f(x.s));
    return {
      titre: 'Rapport des livreurs',
      du,
      au,
      resume: [
        { libelle: 'Encaissé par les livreurs', valeur: tot((s) => s.encaisseFcfa), type: 'fcfa', accent: 'vert' },
        { libelle: 'Versé à la ferme', valeur: tot((s) => s.verseFcfa), type: 'fcfa' },
        { libelle: 'Reste à verser', valeur: tot((s) => s.resteAVerserFcfa), type: 'fcfa', accent: 'rouge' },
        { libelle: 'Livraisons faites', valeur: tot((s) => s.livrees), type: 'nombre' },
      ],
      sections: [
        {
          titre: 'Par livreur',
          colonnes: [
            { titre: 'Livreur', type: 'texte' },
            { titre: 'Courses', type: 'nombre' },
            { titre: 'Livrées', type: 'nombre' },
            { titre: 'À encaisser', type: 'fcfa' },
            { titre: 'Encaissé', type: 'fcfa' },
            { titre: 'Versé', type: 'fcfa' },
            { titre: 'Reste à verser', type: 'fcfa' },
          ],
          lignes: parLivreur.map(({ l, s }) => [
            `${l.nom}${l.type === 'externe' ? ' (externe)' : ''}`,
            s.courses,
            s.livrees,
            s.aEncaisserFcfa,
            s.encaisseFcfa,
            s.verseFcfa,
            s.resteAVerserFcfa,
          ]),
          total: [
            'Total',
            tot((s) => s.courses),
            tot((s) => s.livrees),
            tot((s) => s.aEncaisserFcfa),
            tot((s) => s.encaisseFcfa),
            tot((s) => s.verseFcfa),
            tot((s) => s.resteAVerserFcfa),
          ],
          vide: 'Aucune livraison sur cette période.',
        },
        {
          titre: 'Par jour',
          colonnes: [
            { titre: 'Date', type: 'date' },
            { titre: 'Livreur', type: 'texte' },
            { titre: 'Livrées', type: 'nombre' },
            { titre: 'Encaissé', type: 'fcfa' },
            { titre: 'Versé', type: 'fcfa' },
            { titre: 'Reste', type: 'fcfa' },
          ],
          lignes: parJour,
          vide: 'Aucune livraison sur cette période.',
        },
      ],
      note: 'Un livreur externe garde ses frais de livraison : ils ne sont pas comptés dans « À encaisser ».',
    };
  }
  async marges(du: string, au: string): Promise<Rapport> {
    const lues = await this.db
      .select({
        produitId: lignesCommande.produitId,
        jour: commandes.dateLivraison,
        quantite: lignesCommande.quantite,
        prixUnitaireFcfa: lignesCommande.prixUnitaireFcfa,
        coutUnitaireFcfa: lignesCommande.coutUnitaireFcfa,
      })
      .from(lignesCommande)
      .innerJoin(commandes, eq(commandes.id, lignesCommande.commandeId))
      .where(and(gte(commandes.dateLivraison, du), lte(commandes.dateLivraison, au), ne(commandes.statut, 'annulee')));
    const lignes: LigneVendue[] = lues;
    // Prix d'achat des lots : ceux de la période (et du mois d'avant), sinon tous.
    const lotsPeriode = await this.db
      .select({ produitId: lots.produitId, quantite: lots.quantiteInitiale, prixAchatFcfa: lots.prixAchatFcfa })
      .from(lots)
      .where(and(gte(lots.collecteLe, new Date(`${ajouterJours(du, -30)}T00:00:00Z`)), lte(lots.collecteLe, new Date(`${ajouterJours(au, 1)}T00:00:00Z`))));
    const tousLots = await this.db.select({ produitId: lots.produitId, quantite: lots.quantiteInitiale, prixAchatFcfa: lots.prixAchatFcfa }).from(lots);
    const moy = new Map([...moyennesAchat(tousLots), ...moyennesAchat(lotsPeriode)]);
    const liste = await this.db.select().from(produits).orderBy(asc(produits.ordre));

    const parProduit = liste
      .map((p) => {
        const l = lignes.filter((x) => x.produitId === p.id);
        const m = margeDesLignes(l, moy);
        return { p, q: somme(l, (x) => x.quantite), m };
      })
      .filter((x) => x.q > 0);
    const total = margeDesLignes(lignes, moy);
    const jours = [...new Set(lignes.map((l) => l.jour))].sort();

    const pertesPeriode = await this.db
      .select({ produitId: pertes.produitId, quantite: pertes.quantite })
      .from(pertes)
      .where(and(gte(pertes.creeLe, new Date(`${du}T00:00:00Z`)), lte(pertes.creeLe, new Date(`${ajouterJours(au, 1)}T00:00:00Z`))));
    const manque = somme(pertesPeriode, (x) => {
      const p = liste.find((y) => y.id === x.produitId);
      return p?.prixFcfa ? Math.round((x.quantite / (p.piecesParUnite || 1)) * p.prixFcfa) : 0;
    });
    const avecCout = total.ventes - total.sansCout;

    return {
      titre: 'Rapport des marges',
      du,
      au,
      resume: [
        { libelle: "Chiffre d'affaires", valeur: total.ventes, type: 'fcfa' },
        { libelle: "Coût d'achat", valeur: total.cout, type: 'fcfa' },
        { libelle: 'Marge bénéficiaire', valeur: total.marge, type: 'fcfa', accent: total.marge >= 0 ? 'vert' : 'rouge' },
        { libelle: 'Taux de marge', valeur: taux(total.marge, avecCout), type: 'pourcent', accent: 'vert' },
        { libelle: 'Ventes sans coût connu', valeur: total.sansCout, type: 'fcfa', accent: total.sansCout ? 'rouge' : undefined },
        { libelle: 'Pertes (ventes manquées)', valeur: manque, type: 'fcfa' },
      ],
      sections: [
        {
          titre: 'Marge par produit',
          colonnes: [
            { titre: 'Produit', type: 'texte' },
            { titre: 'Quantité', type: 'nombre' },
            { titre: 'Ventes', type: 'fcfa' },
            { titre: "Coût d'achat", type: 'fcfa' },
            { titre: 'Marge', type: 'fcfa' },
            { titre: 'Taux', type: 'pourcent' },
          ],
          lignes: parProduit.map(({ p, q, m }) => [
            `${p.nom} · ${p.format}${m.sansCout ? ' (coût inconnu)' : ''}`,
            q,
            m.ventes,
            m.cout,
            m.marge,
            taux(m.marge, m.ventes - m.sansCout),
          ]),
          total: ['Total', somme(parProduit, (x) => x.q), total.ventes, total.cout, total.marge, taux(total.marge, avecCout)],
          vide: 'Aucune vente sur cette période.',
        },
        {
          titre: 'Marge par jour',
          colonnes: [
            { titre: 'Date', type: 'date' },
            { titre: 'Ventes', type: 'fcfa' },
            { titre: "Coût d'achat", type: 'fcfa' },
            { titre: 'Marge', type: 'fcfa' },
            { titre: 'Taux', type: 'pourcent' },
          ],
          lignes: jours.map((j) => {
            const m = margeDesLignes(lignes.filter((l) => l.jour === j), moy);
            return [j, m.ventes, m.cout, m.marge, taux(m.marge, m.ventes - m.sansCout)];
          }),
          vide: 'Aucune vente sur cette période.',
        },
      ],
      note:
        "Coût d'achat : le coût de revient du produit (menu « Produits et prix ») ou, s'il n'est pas rempli, le prix d'achat moyen des lots des fournisseurs. " +
        "Les ventes sans coût connu ne comptent pas dans la marge. Les pertes ne sont pas payées aux fournisseurs : elles sont montrées à part, en ventes manquées.",
    };
  }

  async clientsPotentiels(du: string, au: string): Promise<Rapport> {
    const toutes = await this.db
      .select({ clientId: commandes.clientId, jour: commandes.dateLivraison, totalFcfa: commandes.totalFcfa })
      .from(commandes)
      .where(and(ne(commandes.statut, 'annulee'), lte(commandes.dateLivraison, au)));
    const infos = await this.db.select().from(clients);
    type Stat = { n: number; montant: number; premier: string; dernier: string };
    const stat = (l: typeof toutes) => {
      const m = new Map<number, Stat>();
      for (const c of l) {
        const s = m.get(c.clientId) ?? { n: 0, montant: 0, premier: c.jour, dernier: c.jour };
        s.n += 1;
        s.montant += c.totalFcfa;
        if (c.jour < s.premier) s.premier = c.jour;
        if (c.jour > s.dernier) s.dernier = c.jour;
        m.set(c.clientId, s);
      }
      return m;
    };
    const historique = stat(toutes);
    const periode = stat(toutes.filter((c) => c.jour >= du));
    const client = (id: number) => infos.find((c) => c.id === id)!;
    const nbJours = ecartJours(du, au) + 1;

    const meilleurs = [...periode].sort((a, b) => b[1].montant - a[1].montant).slice(0, 50);
    const nouveaux = [...periode].filter(([id]) => (historique.get(id)?.premier ?? '') >= du);
    // Candidats grands clients : pas encore grand client, commandent souvent ou beaucoup.
    const seuilFrequence = Math.max(3, Math.ceil(nbJours / 7));
    const montants = [...periode.values()].map((s) => s.montant).sort((a, b) => b - a);
    const seuilMontant = montants[Math.min(montants.length - 1, 4)] ?? Infinity;
    const candidats = [...periode]
      .filter(([id, s]) => !client(id).grandClient && (s.n >= seuilFrequence || (s.montant >= seuilMontant && s.n >= 2)))
      .sort((a, b) => b[1].montant - a[1].montant);
    const limite = ajouterJours(au, -JOURS_RELANCE);
    const aRelancer = [...historique].filter(([, s]) => s.dernier < limite).sort((a, b) => b[1].montant - a[1].montant);

    const ident = (id: number) => {
      const c = client(id);
      return [c.nom + (c.grandClient ? ' (grand client)' : ''), c.telephone, c.quartier ?? ''];
    };
    const colsClient = [
      { titre: 'Client', type: 'texte' as const },
      { titre: 'Téléphone', type: 'texte' as const },
      { titre: 'Quartier', type: 'texte' as const },
    ];
    return {
      titre: 'Rapport des clients potentiels',
      du,
      au,
      resume: [
        { libelle: 'Clients qui ont commandé', valeur: periode.size, type: 'nombre' },
        { libelle: 'Nouveaux clients', valeur: nouveaux.length, type: 'nombre', accent: 'vert' },
        { libelle: 'Candidats grands clients', valeur: candidats.length, type: 'nombre', accent: 'vert' },
        { libelle: `À relancer (plus de ${JOURS_RELANCE} jours)`, valeur: aRelancer.length, type: 'nombre', accent: 'rouge' },
        { libelle: 'Panier moyen', valeur: periode.size ? Math.round(somme([...periode.values()], (s) => s.montant) / somme([...periode.values()], (s) => s.n)) : 0, type: 'fcfa' },
        { libelle: 'Total des ventes', valeur: somme([...periode.values()], (s) => s.montant), type: 'fcfa' },
      ],
      sections: [
        {
          titre: 'Candidats pour devenir grands clients',
          colonnes: [...colsClient, { titre: 'Commandes', type: 'nombre' }, { titre: 'Montant', type: 'fcfa' }],
          lignes: candidats.map(([id, s]) => [...ident(id), s.n, s.montant]),
          vide: 'Aucun candidat sur cette période.',
        },
        {
          titre: 'Meilleurs clients de la période',
          colonnes: [...colsClient, { titre: 'Commandes', type: 'nombre' }, { titre: 'Montant', type: 'fcfa' }, { titre: 'Dernière', type: 'date' }],
          lignes: meilleurs.map(([id, s]) => [...ident(id), s.n, s.montant, s.dernier]),
          vide: 'Aucune commande sur cette période.',
        },
        {
          titre: 'Nouveaux clients',
          colonnes: [...colsClient, { titre: 'Première commande', type: 'date' }, { titre: 'Montant', type: 'fcfa' }],
          lignes: nouveaux.map(([id, s]) => [...ident(id), historique.get(id)!.premier, s.montant]),
          vide: 'Aucun nouveau client sur cette période.',
        },
        {
          titre: 'Clients à relancer',
          colonnes: [...colsClient, { titre: 'Dernière commande', type: 'date' }, { titre: 'Sans commande', type: 'texte' }, { titre: 'Déjà acheté', type: 'fcfa' }],
          lignes: aRelancer.map(([id, s]) => [...ident(id), s.dernier, `${ecartJours(s.dernier, au)} jours`, s.montant]),
          vide: 'Aucun client à relancer.',
        },
      ],
      note: `Candidats : clients qui ne sont pas encore grands clients et qui ont commandé au moins ${seuilFrequence} fois, ou parmi les 5 plus gros montants avec au moins 2 commandes. À relancer : aucune commande depuis plus de ${JOURS_RELANCE} jours avant la fin de la période.`,
    };
  }
}

const JOURS_RELANCE = 30;
const ajouterJours = (j: string, n: number) => {
  const d = new Date(`${j}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const ecartJours = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400_000);

type Reponse = { setHeader(n: string, v: string): void; end(b: Buffer): void };

@Controller('rapports')
@UseGuards(ConnecteGuard)
export class RapportsController {
  constructor(@Inject(RapportsService) private readonly service: RapportsService) {}

  @Get(':type')
  voir(@Param('type') type: string, @Query('du') du?: string, @Query('au') au?: string) {
    return this.service.rapport(type, du, au);
  }

  @Get(':type/pdf')
  async pdf(@Param('type') type: string, @Res() res: Reponse, @Query('du') du?: string, @Query('au') au?: string) {
    const r = await this.service.rapport(type, du, au);
    const pdf = await rapportEnPdf(r);
    const nom = `${type}_${r.du}${r.au !== r.du ? `_au_${r.au}` : ''}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="sylla-ferme_${nom}"`);
    res.end(pdf);
  }
}
