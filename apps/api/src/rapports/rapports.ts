import { BadRequestException, Controller, ForbiddenException, Get, Inject, Injectable, Param, Query, Req, Res, UseGuards } from '@nestjs/common';
import { and, asc, eq, gt, gte, isNull, lt, lte, ne, or, sql } from 'drizzle-orm';
import { ConnecteGuard, EquipeGuard, utilisateurDe } from '../auth/auth';
import { jourActuel } from '../commun/dates';
import { CONFIG } from '../commun/tokens';
import { Config } from '../config';
import { DB, Db } from '../db/client';
import { bailleurs, clients, commandes, depenses, fournisseurs, investissements, lignesCommande, livreurs, lots, paiementsFournisseurs, pertes, produits, reglements, versementsLivreurs } from '../db/schema';
import { CATEGORIES as CAISSE, Mouvement, rapportCaisse } from '../caisse/caisse';
import { situationLivreur } from '../livreurs/situation';
import { jourEffectif, jourEffectifEntre, jourEffectifSql, jourPaiement, jourPaiementEntre } from '../commandes/jour-effectif';
import { CATEGORIES_DEPENSES } from '../depenses/depenses';
import { rapportInvestissements, situation as situationBailleur } from '../investissements/situation';
import { DonneesBilan, rapportBilan } from '../bilan/bilan';
import { situationFournisseur } from '../fournisseurs/situation';
import { coutUnitaire } from './marge';
import { dateFr, fcfaTexte, Rapport, somme, taux } from './document';
import { TELEPHONE_DIVERS } from '../ventes/regles';
import { LigneVendue, margeDesLignes, moyennesAchat } from './marge';
import { resteCommandeSite, resteParCommande, totauxImpayes } from './impayes';
import { disponibilites } from '../stock/disponibilite';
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
const TYPES = ['caisse', 'ventes', 'reglements', 'impayes', 'livreurs', 'marges', 'clients', 'depenses', 'stock', 'investissements', 'bilan'] as const;
/** Un impayé est « en retard » après ce nombre de jours. */
export const JOURS_RETARD = 7;
type TypeRapport = (typeof TYPES)[number];
const JOUR = /^\d{4}-\d{2}-\d{2}$/;

@Injectable()
export class RapportsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  private get tz() {
    return this.config.TZ_ENTREPRISE;
  }

  private aujourdhui() {
    return jourActuel(this.config.TZ_ENTREPRISE);
  }

  /** Rapport d'un livreur sur ses propres livraisons (compte livreur). */
  async monRapport(utilisateurId: number, du?: string, au?: string) {
    const [l] = await this.db.select({ id: livreurs.id }).from(livreurs).where(eq(livreurs.utilisateurId, utilisateurId));
    if (!l) throw new ForbiddenException("Ce compte n'est relié à aucun livreur");
    const p = this.periode(du, au);
    return this.livreurs(p.du, p.au, l.id);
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
      case 'depenses':
        return this.depenses(p.du, p.au);
      case 'stock':
        return this.stock(p.du, p.au);
      case 'caisse':
        return this.caisse(p.du, p.au);
      case 'investissements':
        return this.investissements(p.du, p.au);
      case 'bilan':
        return this.bilan(p.du, p.au);
    }
  }

  /** Caisse : entrées (clients, ventes payées, livreurs) et sorties (fournisseurs, dépenses), avec le résultat. */
  async caisse(du: string, au: string): Promise<Rapport> {
    const [periode, avant] = await Promise.all([this.mouvementsCaisse(du, au), this.mouvementsCaisse('1900-01-01', decalerJour(du, -1))]);
    const soldeAvant = somme(avant, (m) => (m.sens === 'entree' ? m.montantFcfa : -m.montantFcfa));
    return rapportCaisse(periode, soldeAvant, du, au);
  }

  /** Investissements : apports du bailleur, remboursements et reste dû. */
  async investissements(du: string, au: string): Promise<Rapport> {
    const l = await this.db
      .select({ m: investissements, bailleur: bailleurs.nom })
      .from(investissements)
      .innerJoin(bailleurs, eq(bailleurs.id, investissements.bailleurId))
      .where(lte(investissements.jour, au));
    return rapportInvestissements(
      l.map((x) => ({ ...x.m, bailleur: x.bailleur, mode: MODES[x.m.mode] ?? x.m.mode })),
      du,
      au,
    );
  }

  /** Bilan (compte de résultat) : ventes, achats aux fournisseurs, pertes, dépenses, résultat, et ce que la ferme a et doit. */
  async bilan(du: string, au: string): Promise<Rapport> {
    return rapportBilan(await this.donneesBilan(du, au), du, au);
  }

  async donneesBilan(du: string, au: string): Promise<DonneesBilan> {
    const tz = this.tz;
    const decal = (d: Date) => new Date(d.getTime() - decalageMs(tz, d));
    const [debut, fin] = [decal(new Date(`${du}T00:00:00Z`)), decal(new Date(`${decalerJour(au, 1)}T00:00:00Z`))];
    const [lignes, listeProduits, tousLots, listePertes, listeDepenses, listeFournisseurs, paiements, pertesParLot, caisse, invs, impayes] = await Promise.all([
      this.db
        .select({
          produitId: lignesCommande.produitId,
          jour: jourEffectifSql(tz),
          quantite: lignesCommande.quantite,
          prixUnitaireFcfa: lignesCommande.prixUnitaireFcfa,
          coutUnitaireFcfa: lignesCommande.coutUnitaireFcfa,
        })
        .from(lignesCommande)
        .innerJoin(commandes, eq(commandes.id, lignesCommande.commandeId))
        .where(and(eq(commandes.statut, 'livree'), jourEffectifEntre(tz, du, au))),
      this.db.select().from(produits),
      this.db.select().from(lots),
      this.db.select().from(pertes).where(and(gte(pertes.creeLe, debut), lt(pertes.creeLe, fin))),
      this.db.select().from(depenses).where(and(gte(depenses.jour, du), lte(depenses.jour, au))),
      this.db.select({ id: fournisseurs.id, nom: fournisseurs.nom }).from(fournisseurs),
      this.db.select().from(paiementsFournisseurs),
      this.db
        .select({ lotId: pertes.lotId, unites: sql<number>`sum(ceil(${pertes.quantite}::numeric / ${produits.piecesParUnite}))::int` })
        .from(pertes)
        .innerJoin(produits, eq(produits.id, pertes.produitId))
        .groupBy(pertes.lotId),
      this.mouvementsCaisse('1900-01-01', au),
      this.db.select().from(investissements).where(lte(investissements.jour, au)),
      this.tousLesImpayes(),
    ]);
    const nomProduit = new Map(listeProduits.map((p) => [p.id, `${p.nom} · ${p.format}`]));
    // Prix d'achat moyen : lots de la période (et du mois d'avant), sinon tous les lots.
    const lotsPeriode = tousLots.filter((l) => l.collecteLe >= decal(new Date(`${ajouterJours(du, -30)}T00:00:00Z`)) && l.collecteLe < fin);
    const achat = (l: typeof tousLots) => l.map((x) => ({ produitId: x.produitId, quantite: x.quantiteInitiale, prixAchatFcfa: x.prixAchatFcfa }));
    const moy = new Map([...moyennesAchat(achat(tousLots)), ...moyennesAchat(achat(lotsPeriode))]);
    const perdusLot = new Map(pertesParLot.filter((p) => p.lotId != null).map((p) => [p.lotId!, p.unites]));
    const RAISONS: Record<string, string> = { casse: 'cassé', perime: 'périmé', tourne: 'tourné', autre: 'autre' };

    const listeF = listeFournisseurs.map((f) => {
      const ls = tousLots.filter((l) => l.fournisseurId === f.id);
      const ps = paiements.filter((p) => p.fournisseurId === f.id);
      return {
        nom: f.nom,
        livreFcfa: somme(ls.filter((l) => l.collecteLe >= debut && l.collecteLe < fin), (l) => l.quantiteInitiale * (l.prixAchatFcfa ?? 0)),
        payeFcfa: somme(ps.filter((p) => p.payeLe >= du && p.payeLe <= au), (p) => p.montantFcfa),
        resteFcfa: situationFournisseur(
          ls.map((l) => ({ ...l, perduUnites: perdusLot.get(l.id) ?? 0 })),
          ps.map((p) => p.montantFcfa),
        ).resteAPayerFcfa,
      };
    });

    return {
      ventes: lignes.map((l) => {
        const c = coutUnitaire(l, moy);
        return {
          jour: l.jour,
          produit: nomProduit.get(l.produitId) ?? '?',
          quantite: l.quantite,
          ventesFcfa: l.quantite * l.prixUnitaireFcfa,
          coutFcfa: c == null ? null : l.quantite * c,
        };
      }),
      pertes: listePertes.map((p) => ({
        jour: jourActuel(tz, p.creeLe),
        produit: nomProduit.get(p.produitId) ?? '?',
        raison: RAISONS[p.raison] ?? p.raison,
        quantite: p.quantite,
        coutFcfa: p.coutFcfa,
      })),
      depenses: listeDepenses.map((x) => ({ jour: x.jour, categorie: (CATEGORIES_DEPENSES[x.categorie] ?? x.categorie).split(' (')[0], montantFcfa: x.montantFcfa })),
      fournisseurs: listeF,
      situation: {
        caisseFcfa: somme(caisse, (m) => (m.sens === 'entree' ? m.montantFcfa : -m.montantFcfa)),
        impayesClientsFcfa: somme(impayes, (i) => i.montantFcfa),
        detteFournisseursFcfa: somme(listeF, (f) => Math.max(0, f.resteFcfa)),
        detteBailleurFcfa: situationBailleur(invs).resteFcfa,
      },
    };
  }

  async mouvementsCaisse(du: string, au: string): Promise<Mouvement[]> {
    const tz = this.tz;
    const [regs, ventes, vers, paie, deps, invs] = await Promise.all([
      this.db
        .select({ r: reglements, client: clients.nom })
        .from(reglements)
        .innerJoin(clients, eq(clients.id, reglements.clientId))
        .where(and(gte(reglements.recuLe, du), lte(reglements.recuLe, au))),
      // Payées directement à la ferme : d'avance (mobile money…) ou à la livraison sans livreur.
      // L'argent reçu par un livreur entre dans la caisse par son versement.
      this.db
        .select({ c: commandes, client: clients.nom })
        .from(commandes)
        .innerJoin(clients, eq(clients.id, commandes.clientId))
        .where(
          and(
            jourPaiementEntre(tz, du, au),
            ne(commandes.statut, 'annulee'),
            ne(commandes.modePaiement, 'credit'),
            eq(commandes.statutPaiement, 'paye'),
            or(eq(commandes.payeeALaLivraison, false), isNull(commandes.livreurId)),
          ),
        ),
      this.db
        .select({ v: versementsLivreurs, livreur: livreurs.nom })
        .from(versementsLivreurs)
        .innerJoin(livreurs, eq(livreurs.id, versementsLivreurs.livreurId))
        .where(and(gte(versementsLivreurs.jour, du), lte(versementsLivreurs.jour, au))),
      this.db
        .select({ p: paiementsFournisseurs, fournisseur: fournisseurs.nom })
        .from(paiementsFournisseurs)
        .innerJoin(fournisseurs, eq(fournisseurs.id, paiementsFournisseurs.fournisseurId))
        .where(and(gte(paiementsFournisseurs.payeLe, du), lte(paiementsFournisseurs.payeLe, au))),
      this.db.select().from(depenses).where(and(gte(depenses.jour, du), lte(depenses.jour, au))),
      this.db
        .select({ m: investissements, bailleur: bailleurs.nom })
        .from(investissements)
        .innerJoin(bailleurs, eq(bailleurs.id, investissements.bailleurId))
        .where(and(gte(investissements.jour, du), lte(investissements.jour, au), eq(investissements.dansCaisse, true))),
    ]);
    const ref = (r: string | null) => (r ? ` (${r})` : '');
    return [
      ...regs.map((x): Mouvement => ({
        jour: x.r.recuLe,
        sens: 'entree',
        categorie: CAISSE.reglements,
        libelle: `Règlement de ${x.client}${ref(x.r.reference)}`,
        mode: MODES[x.r.mode] ?? x.r.mode,
        montantFcfa: x.r.montantFcfa,
      })),
      ...ventes.map((x): Mouvement => ({
        jour: jourPaiement(x.c, tz),
        sens: 'entree',
        categorie: CAISSE.ventes,
        libelle: `${x.c.venteDirecte ? 'Vente' : 'Commande'} n° ${x.c.id} · ${x.c.acheteurNom ?? x.client}`,
        mode: MODES[x.c.modePaiement] ?? x.c.modePaiement,
        montantFcfa: x.c.totalFcfa,
      })),
      ...vers.map((x): Mouvement => ({
        jour: x.v.jour,
        sens: 'entree',
        categorie: CAISSE.livreurs,
        libelle: `Versement de ${x.livreur}${x.v.recuPar ? ` (reçu par ${x.v.recuPar})` : ''}`,
        mode: MODES.especes,
        montantFcfa: x.v.montantFcfa,
      })),
      ...paie.map((x): Mouvement => ({
        jour: x.p.payeLe,
        sens: 'sortie',
        categorie: CAISSE.fournisseurs,
        libelle: `Paiement à ${x.fournisseur}${ref(x.p.reference)}`,
        mode: MODES[x.p.mode] ?? x.p.mode,
        montantFcfa: x.p.montantFcfa,
      })),
      ...deps.map((d): Mouvement => {
        const cat = (CATEGORIES_DEPENSES[d.categorie] ?? d.categorie).split(' (')[0];
        return {
          jour: d.jour,
          sens: 'sortie',
          categorie: `${CAISSE.depenses} · ${cat}`,
          libelle: [`Dépense : ${cat}`, d.beneficiaire, d.description].filter(Boolean).join(' · '),
          mode: MODES[d.mode] ?? d.mode,
          montantFcfa: d.montantFcfa,
        };
      }),
      ...invs.map((x): Mouvement => ({
        jour: x.m.jour,
        sens: x.m.type === 'apport' ? 'entree' : 'sortie',
        categorie: x.m.type === 'apport' ? CAISSE.apports : CAISSE.remboursements,
        libelle:
          (x.m.type === 'apport' ? `Apport de ${x.bailleur}${x.m.projet ? ` · ${x.m.projet}` : ''}` : `Remboursement à ${x.bailleur}`) + ref(x.m.reference),
        mode: MODES[x.m.mode] ?? x.m.mode,
        montantFcfa: x.m.montantFcfa,
      })),
    ];
  }

  async ventes(du: string, au: string): Promise<Rapport> {
    const liste = await this.db
      .select()
      .from(commandes)
      .where(and(jourEffectifEntre(this.tz, du, au), ne(commandes.statut, 'annulee')))
      .orderBy(asc(commandes.dateLivraison));
    const parJour = new Map<string, typeof liste>();
    for (const c of liste) {
      const j = jourEffectif(c, this.tz);
      parJour.set(j, [...(parJour.get(j) ?? []), c]);
    }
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
      .where(and(jourEffectifEntre(this.tz, du, au), ne(commandes.statut, 'annulee')))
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
          lignes: [...parJour.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([j, l]) => [j, ...ligne(l)]),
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
    const tz = this.tz;
    const regs = await this.db
      .select({ r: reglements, client: clients.nom })
      .from(reglements)
      .innerJoin(clients, eq(clients.id, reglements.clientId))
      .where(and(gte(reglements.recuLe, du), lte(reglements.recuLe, au)))
      .orderBy(asc(reglements.recuLe), asc(reglements.id));
    const cmd = await this.db
      .select({ c: commandes, client: clients.nom, livreur: livreurs.nom, typeLivreur: livreurs.type })
      .from(commandes)
      .innerJoin(clients, eq(clients.id, commandes.clientId))
      .leftJoin(livreurs, eq(livreurs.id, commandes.livreurId))
      .where(and(jourEffectifEntre(tz, du, au), ne(commandes.statut, 'annulee')))
      .orderBy(asc(commandes.livreeLe), asc(commandes.id));
    // Payées avant la livraison (mobile money…) ou sur place, sans passer par un livreur.
    const avance = await this.db
      .select({ c: commandes })
      .from(commandes)
      .where(
        and(
          jourPaiementEntre(tz, du, au),
          ne(commandes.statut, 'annulee'),
          ne(commandes.modePaiement, 'credit'),
          eq(commandes.statutPaiement, 'paye'),
          eq(commandes.payeeALaLivraison, false),
        ),
      );
    // Argent reçu en main par un livreur à la livraison (produits + frais).
    const parLivreurs = cmd.filter((x) => x.c.statut === 'livree' && (x.c.encaisseFcfa ?? 0) > 0);
    const vers = await this.db
      .select({ v: versementsLivreurs, livreur: livreurs.nom })
      .from(versementsLivreurs)
      .innerJoin(livreurs, eq(livreurs.id, versementsLivreurs.livreurId))
      .where(and(gte(versementsLivreurs.jour, du), lte(versementsLivreurs.jour, au)))
      .orderBy(asc(versementsLivreurs.jour), asc(versementsLivreurs.id));
    const jourDe = (x: (typeof cmd)[number]) => jourEffectif(x.c, tz);

    const jours = [...new Set([...regs.map((x) => x.r.recuLe), ...avance.map((x) => jourPaiement(x.c, tz)), ...parLivreurs.map(jourDe), ...vers.map((x) => x.v.jour)])].sort();
    const parJour = jours.map((j) => {
      const a = somme(regs.filter((x) => x.r.recuLe === j), (x) => x.r.montantFcfa);
      const b = somme(avance.filter((x) => jourPaiement(x.c, tz) === j), (x) => x.c.totalFcfa);
      const c = somme(parLivreurs.filter((x) => jourDe(x) === j), (x) => x.c.encaisseFcfa ?? 0);
      const v = somme(vers.filter((x) => x.v.jour === j), (x) => x.v.montantFcfa);
      return [j, a, b, c, a + b + c, v];
    });
    const parMode = new Map<string, number>();
    const ajouter = (m: string, v: number) => parMode.set(m, (parMode.get(m) ?? 0) + v);
    for (const x of regs) ajouter(MODES[x.r.mode] ?? x.r.mode, x.r.montantFcfa);
    for (const x of avance) ajouter(MODES[x.c.modePaiement] ?? x.c.modePaiement, x.c.totalFcfa);
    for (const x of parLivreurs) ajouter('Espèces reçues par les livreurs', x.c.encaisseFcfa ?? 0);

    const noms = [...new Set([...parLivreurs.map((x) => x.livreur ?? '?'), ...vers.map((x) => x.livreur)])].sort();
    const resumeLivreurs = noms.map((n) => {
      const enc = parLivreurs.filter((x) => (x.livreur ?? '?') === n);
      const e = somme(enc, (x) => x.c.encaisseFcfa ?? 0);
      const v = somme(vers.filter((x) => x.livreur === n), (x) => x.v.montantFcfa);
      return [n, enc.length, somme(enc, (x) => x.c.fraisLivraisonFcfa), e, v, e - v];
    });

    const totalRegs = somme(regs, (x) => x.r.montantFcfa);
    const totalAvance = somme(avance, (x) => x.c.totalFcfa);
    const totalLivreurs = somme(parLivreurs, (x) => x.c.encaisseFcfa ?? 0);
    const totalVerse = somme(vers, (x) => x.v.montantFcfa);
    const frais = somme(cmd.filter((x) => x.c.statut === 'livree'), (x) => x.c.fraisLivraisonFcfa);
    const fraisGardes = somme(cmd.filter((x) => x.c.statut === 'livree' && x.typeLivreur === 'externe'), (x) => x.c.fraisLivraisonFcfa);
    return {
      titre: 'Rapport des règlements',
      du,
      au,
      resume: [
        { libelle: 'Total reçu', valeur: totalRegs + totalAvance + totalLivreurs, type: 'fcfa', accent: 'vert' },
        { libelle: 'Encaissé par les livreurs', valeur: totalLivreurs, type: 'fcfa' },
        { libelle: 'Entré dans la caisse (versé par les livreurs)', valeur: totalVerse, type: 'fcfa' },
        { libelle: 'Encore chez les livreurs', valeur: Math.max(0, totalLivreurs - totalVerse), type: 'fcfa', accent: 'rouge' },
        { libelle: 'Règlements des grands clients', valeur: totalRegs, type: 'fcfa' },
        { libelle: "Payé d'avance ou sur place", valeur: totalAvance, type: 'fcfa' },
        { libelle: 'Frais de livraison', valeur: frais, type: 'fcfa' },
        { libelle: 'Nombre de règlements', valeur: regs.length + avance.length + parLivreurs.length, type: 'nombre' },
      ],
      sections: [
        {
          titre: 'Règlements par jour',
          colonnes: [
            { titre: 'Date', type: 'date' },
            { titre: 'Grands clients', type: 'fcfa' },
            { titre: "D'avance ou sur place", type: 'fcfa' },
            { titre: 'Encaissé livreurs', type: 'fcfa' },
            { titre: 'Total reçu', type: 'fcfa' },
            { titre: 'Versé en caisse', type: 'fcfa' },
          ],
          lignes: parJour,
          total: ['Total', totalRegs, totalAvance, totalLivreurs, totalRegs + totalAvance + totalLivreurs, totalVerse],
          vide: 'Aucun règlement sur cette période.',
        },
        {
          titre: 'Argent des livreurs : encaissé et versé à la caisse',
          colonnes: [
            { titre: 'Livreur', type: 'texte' },
            { titre: 'Livraisons', type: 'nombre' },
            { titre: 'Dont frais', type: 'fcfa' },
            { titre: 'Encaissé', type: 'fcfa' },
            { titre: 'Versé en caisse', type: 'fcfa' },
            { titre: 'Encore chez lui', type: 'fcfa' },
          ],
          lignes: resumeLivreurs,
          total: ['Total', parLivreurs.length, somme(parLivreurs, (x) => x.c.fraisLivraisonFcfa), totalLivreurs, totalVerse, totalLivreurs - totalVerse],
          vide: "Aucun argent encaissé par un livreur sur cette période.",
        },
        {
          titre: 'Détail de ce que les livreurs ont encaissé',
          colonnes: [
            { titre: 'Date', type: 'date' },
            { titre: 'N°', type: 'nombre' },
            { titre: 'Livreur', type: 'texte' },
            { titre: 'Client', type: 'texte' },
            { titre: 'Produits', type: 'fcfa' },
            { titre: 'Frais livraison', type: 'fcfa' },
            { titre: 'Encaissé', type: 'fcfa' },
          ],
          lignes: parLivreurs.map((x) => [jourDe(x), x.c.id, x.livreur ?? '', x.client, x.c.totalFcfa, x.c.fraisLivraisonFcfa, x.c.encaisseFcfa ?? 0]),
          total: ['Total', '', '', '', somme(parLivreurs, (x) => x.c.totalFcfa), somme(parLivreurs, (x) => x.c.fraisLivraisonFcfa), totalLivreurs],
          vide: 'Aucun encaissement de livreur.',
        },
        {
          titre: 'Versements des livreurs à la caisse de la ferme',
          colonnes: [
            { titre: 'Date', type: 'date' },
            { titre: 'Livreur', type: 'texte' },
            { titre: 'Reçu par', type: 'texte' },
            { titre: 'Montant', type: 'fcfa' },
          ],
          lignes: vers.map((x) => [x.v.jour, x.livreur, x.v.recuPar ?? '', x.v.montantFcfa]),
          total: ['Total', '', '', totalVerse],
          vide: "Aucun versement à la caisse. Quand un livreur remet l'argent, touchez « Versement reçu » dans le menu Livreurs.",
        },
        {
          titre: 'Par mode de paiement',
          colonnes: [
            { titre: 'Mode', type: 'texte' },
            { titre: 'Montant', type: 'fcfa' },
          ],
          lignes: [...parMode.entries()].sort((a, b) => b[1] - a[1]),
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
      note:
        "L'argent encaissé par un livreur compte le jour de la livraison. Il n'entre dans la caisse de la ferme que quand le livreur le remet (« Versement reçu » dans le menu Livreurs)." +
        (fraisGardes > 0 ? ` Les livreurs externes ont gardé ${fcfaTexte(fraisGardes)} de frais de livraison.` : ''),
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
        .map((c) => ({ commandeId: c.id, clientId: c.clientId, date: c.dateLivraison, montantFcfa: resteCommandeSite(c), type: c.venteDirecte ? 'Vente, non payée' : 'Livrée, non payée' }))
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
    const retard = await this.impayesEnRetard(tous);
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
        { libelle: `En retard (plus de ${JOURS_RETARD} jours)`, valeur: retard.totalFcfa, type: 'fcfa', accent: 'rouge' },
      ],
      sections: [
        {
          titre: `Impayés en retard (plus de ${JOURS_RETARD} jours, à ce jour)`,
          colonnes: [
            { titre: 'Client', type: 'texte' },
            { titre: 'Téléphone', type: 'texte' },
            { titre: 'Depuis le', type: 'date' },
            { titre: 'Jours de retard', type: 'nombre' },
            { titre: 'En retard', type: 'fcfa' },
          ],
          lignes: retard.clients.map((c) => [c.client, c.telephone, c.depuis, c.jours, c.montantFcfa]),
          total: ['Total', '', '', '', retard.totalFcfa],
          vide: 'Aucun impayé en retard. Bravo !',
        },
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

  /** Impayés de plus de JOURS_RETARD jours, par client, le plus gros d'abord. */
  async impayesEnRetard(tous?: Awaited<ReturnType<RapportsService['tousLesImpayes']>>) {
    const jour = this.aujourdhui();
    const limite = decalerJour(jour, -JOURS_RETARD);
    const vieux = (tous ?? (await this.tousLesImpayes())).filter((i) => i.date < limite);
    const parClient = new Map<number, { client: string; telephone: string; depuis: string; montantFcfa: number }>();
    for (const i of vieux) {
      const c = parClient.get(i.clientId) ?? { client: i.client, telephone: i.telephone, depuis: i.date, montantFcfa: 0 };
      c.montantFcfa += i.montantFcfa;
      if (i.date < c.depuis) c.depuis = i.date;
      parClient.set(i.clientId, c);
    }
    const clients = [...parClient.values()]
      .map((c) => ({ ...c, jours: Math.round((Date.parse(jour) - Date.parse(c.depuis)) / 86400_000) }))
      .sort((a, b) => b.montantFcfa - a.montantFcfa);
    return { totalFcfa: somme(clients, (c) => c.montantFcfa), clients };
  }

  /** Stock restant par produit, maintenant (lots non expirés moins ce qui est commandé et pas encore livré). */
  async stockActuel() {
    const maintenant = new Date();
    const prods = await this.db.select().from(produits).orderBy(asc(produits.categorie), asc(produits.id));
    const enStock = await this.db
      .select({ produitId: lots.produitId, q: sql<number>`sum(${lots.quantiteRestante})::int` })
      .from(lots)
      .where(and(gt(lots.quantiteRestante, 0), gt(lots.expireLe, maintenant)))
      .groupBy(lots.produitId);
    const dispo = await disponibilites(this.db);
    const stockDe = new Map(enStock.map((x) => [x.produitId, x.q]));
    const lignes = prods
      .filter((p) => p.actif || (stockDe.get(p.id) ?? 0) > 0)
      .map((p) => {
        const stock = stockDe.get(p.id) ?? 0;
        const disponible = dispo.get(p.id) ?? 0;
        return {
          produitId: p.id,
          produit: `${p.nom} ${p.format}`,
          stock,
          reserve: Math.max(0, stock - disponible),
          disponible,
          seuil: p.seuilAlerte,
          valeurFcfa: disponible * (p.prixFcfa ?? 0),
          etat: disponible === 0 ? 'Épuisé' : p.seuilAlerte > 0 && disponible <= p.seuilAlerte ? 'Bas' : 'OK',
        };
      });
    const dans24h = new Date(maintenant.getTime() + 24 * 3600_000);
    const lotsBientot = await this.db
      .select({ code: lots.code, quantite: lots.quantiteRestante, expireLe: lots.expireLe, produit: sql<string>`${produits.nom} || ' ' || ${produits.format}` })
      .from(lots)
      .innerJoin(produits, eq(produits.id, lots.produitId))
      .where(and(gt(lots.quantiteRestante, 0), gt(lots.expireLe, maintenant), lte(lots.expireLe, dans24h)))
      .orderBy(asc(lots.expireLe));
    const lotsExpires = await this.db
      .select({ code: lots.code, quantite: lots.quantiteRestante, expireLe: lots.expireLe, produit: sql<string>`${produits.nom} || ' ' || ${produits.format}` })
      .from(lots)
      .innerJoin(produits, eq(produits.id, lots.produitId))
      .where(and(gt(lots.quantiteRestante, 0), lte(lots.expireLe, maintenant)))
      .orderBy(asc(lots.expireLe));
    return { lignes, lotsBientot, lotsExpires };
  }

  async stock(du: string, au: string): Promise<Rapport> {
    const tz = this.tz;
    const { lignes, lotsBientot, lotsExpires } = await this.stockActuel();
    const heure = (d: Date) =>
      new Intl.DateTimeFormat('fr-FR', { timeZone: tz, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(d);
    // Mouvements de la période : entrées (collectes), ventes, pertes.
    const [debut, fin] = [new Date(`${du}T00:00:00Z`), new Date(`${decalerJour(au, 1)}T00:00:00Z`)];
    const decal = (d: Date) => new Date(d.getTime() - decalageMs(tz, d));
    const entrees = await this.db
      .select({ produitId: lots.produitId, q: sql<number>`sum(${lots.quantiteInitiale})::int` })
      .from(lots)
      .where(and(gte(lots.collecteLe, decal(debut)), lt(lots.collecteLe, decal(fin))))
      .groupBy(lots.produitId);
    const vendus = await this.db
      .select({ produitId: lignesCommande.produitId, q: sql<number>`sum(${lignesCommande.quantite})::int` })
      .from(lignesCommande)
      .innerJoin(commandes, eq(commandes.id, lignesCommande.commandeId))
      .where(and(eq(commandes.statut, 'livree'), jourEffectifEntre(tz, du, au)))
      .groupBy(lignesCommande.produitId);
    const perdus = await this.db
      .select({ produitId: pertes.produitId, q: sql<number>`sum(${pertes.quantite})::int` })
      .from(pertes)
      .where(and(gte(pertes.creeLe, decal(debut)), lt(pertes.creeLe, decal(fin))))
      .groupBy(pertes.produitId);
    const m = (l: { produitId: number; q: number }[]) => new Map(l.map((x) => [x.produitId, x.q]));
    const [mE, mV, mP] = [m(entrees), m(vendus), m(perdus)];
    const valeur = somme(lignes, (l) => l.valeurFcfa);
    return {
      titre: 'Rapport du stock',
      du,
      au,
      resume: [
        { libelle: 'Valeur du stock disponible', valeur, type: 'fcfa', accent: 'vert' },
        { libelle: 'Unités disponibles', valeur: somme(lignes, (l) => l.disponible), type: 'nombre' },
        { libelle: 'Produits épuisés', valeur: lignes.filter((l) => l.etat === 'Épuisé').length, type: 'nombre', accent: 'rouge' },
        { libelle: 'Produits sous le seuil', valeur: lignes.filter((l) => l.etat === 'Bas').length, type: 'nombre' },
        { libelle: 'Lots qui expirent dans 24 h', valeur: lotsBientot.length, type: 'nombre' },
        { libelle: 'Lots expirés à retirer', valeur: lotsExpires.length, type: 'nombre', accent: 'rouge' },
      ],
      sections: [
        {
          titre: 'Stock restant maintenant',
          colonnes: [
            { titre: 'Produit', type: 'texte' },
            { titre: 'En stock', type: 'nombre' },
            { titre: 'Déjà commandé', type: 'nombre' },
            { titre: 'Disponible', type: 'nombre' },
            { titre: 'État', type: 'texte' },
            { titre: 'Valeur', type: 'fcfa' },
          ],
          lignes: lignes.map((l) => [l.produit, l.stock, l.reserve, l.disponible, l.etat, l.valeurFcfa]),
          total: ['Total', somme(lignes, (l) => l.stock), somme(lignes, (l) => l.reserve), somme(lignes, (l) => l.disponible), '', valeur],
          vide: 'Aucun produit.',
        },
        {
          titre: 'Lots qui expirent dans les 24 heures',
          colonnes: [
            { titre: 'Lot', type: 'texte' },
            { titre: 'Produit', type: 'texte' },
            { titre: 'Reste', type: 'nombre' },
            { titre: 'Expire le', type: 'texte' },
          ],
          lignes: lotsBientot.map((l) => [l.code, l.produit, l.quantite, heure(l.expireLe)]),
          vide: 'Aucun lot n’expire dans les 24 heures.',
        },
        {
          titre: 'Lots expirés encore en stock (à retirer)',
          colonnes: [
            { titre: 'Lot', type: 'texte' },
            { titre: 'Produit', type: 'texte' },
            { titre: 'Reste', type: 'nombre' },
            { titre: 'Expiré le', type: 'texte' },
          ],
          lignes: lotsExpires.map((l) => [l.code, l.produit, l.quantite, heure(l.expireLe)]),
          vide: 'Aucun lot expiré en stock.',
        },
        {
          titre: 'Mouvements sur la période',
          colonnes: [
            { titre: 'Produit', type: 'texte' },
            { titre: 'Entré (collectes)', type: 'nombre' },
            { titre: 'Vendu (livré)', type: 'nombre' },
            { titre: 'Pertes', type: 'nombre' },
          ],
          lignes: lignes.map((l) => [l.produit, mE.get(l.produitId) ?? 0, mV.get(l.produitId) ?? 0, mP.get(l.produitId) ?? 0]),
          vide: 'Aucun mouvement.',
        },
      ],
      note: 'Le stock restant est celui de maintenant, quelle que soit la période. « Déjà commandé » : commandes à préparer ou en route. Les pertes des œufs sont comptées en pièces.',
    };
  }

  /** Rapport des livreurs ; avec `seulement`, celui d'un seul livreur (pour le livreur lui-même). */
  async livreurs(du: string, au: string, seulement?: number): Promise<Rapport> {
    const tz = this.tz;
    const liste = (await this.db.select().from(livreurs).orderBy(asc(livreurs.nom))).filter((l) => seulement === undefined || l.id === seulement);
    const courses = (
      await this.db
        .select()
        .from(commandes)
        .where(and(jourEffectifEntre(tz, du, au), sql`${commandes.livreurId} is not null`))
    ).filter((c) => seulement === undefined || c.livreurId === seulement);
    const vers = (
      await this.db
        .select()
        .from(versementsLivreurs)
        .where(and(gte(versementsLivreurs.jour, du), lte(versementsLivreurs.jour, au)))
    ).filter((v) => seulement === undefined || v.livreurId === seulement);
    const clientsDe = new Map((await this.db.select({ id: clients.id, nom: clients.nom }).from(clients)).map((c) => [c.id, c.nom]));
    const parLivreur = liste
      .map((l) => {
        const c = courses.filter((x) => x.livreurId === l.id);
        const v = vers.filter((x) => x.livreurId === l.id);
        return { l, c, v, s: situationLivreur(c, v.map((x) => x.montantFcfa), l.type) };
      })
      .filter((x) => x.c.length > 0 || x.v.length > 0);
    const parJour: (string | number)[][] = [];
    for (const { l, c, v } of parLivreur) {
      const jours = [...new Set([...c.map((x) => jourEffectif(x, tz)), ...v.map((x) => x.jour)])].sort();
      for (const j of jours) {
        const s = situationLivreur(
          c.filter((x) => jourEffectif(x, tz) === j),
          v.filter((x) => x.jour === j).map((x) => x.montantFcfa),
          l.type,
        );
        const frais = somme(c.filter((x) => jourEffectif(x, tz) === j && x.statut === 'livree'), (x) => x.fraisLivraisonFcfa);
        parJour.push([j, l.nom, s.livrees, frais, s.encaisseFcfa, s.verseFcfa, s.resteAVerserFcfa]);
      }
    }
    parJour.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    const tot = (f: (s: ReturnType<typeof situationLivreur>) => number) => somme(parLivreur, (x) => f(x.s));
    const fraisDe = (c: typeof courses) => somme(c.filter((x) => x.statut === 'livree'), (x) => x.fraisLivraisonFcfa);
    const fraisTotal = somme(parLivreur, (x) => fraisDe(x.c));
    const nomLivreur = new Map(liste.map((l) => [l.id, l.nom]));
    const detail = courses
      .filter((c) => c.statut !== 'annulee')
      .sort((a, b) => jourEffectif(a, tz).localeCompare(jourEffectif(b, tz)) || a.id - b.id)
      .map((c) => [
        jourEffectif(c, tz),
        c.id,
        ...(seulement === undefined ? [nomLivreur.get(c.livreurId ?? 0) ?? ''] : []),
        clientsDe.get(c.clientId) ?? '',
        c.statut === 'livree' ? 'Livrée' : c.statut === 'en_route' ? 'En route' : 'À livrer',
        c.fraisLivraisonFcfa,
        c.encaisseFcfa ?? 0,
      ]);
    return {
      titre: seulement !== undefined && liste[0] ? `Rapport du livreur ${liste[0].nom}` : 'Rapport des livreurs',
      du,
      au,
      resume: [
        { libelle: seulement === undefined ? 'Encaissé par les livreurs' : 'Encaissé', valeur: tot((s) => s.encaisseFcfa), type: 'fcfa', accent: 'vert' },
        { libelle: 'Versé à la ferme', valeur: tot((s) => s.verseFcfa), type: 'fcfa' },
        { libelle: 'Reste à verser', valeur: tot((s) => s.resteAVerserFcfa), type: 'fcfa', accent: 'rouge' },
        { libelle: 'Livraisons faites', valeur: tot((s) => s.livrees), type: 'nombre' },
        { libelle: 'Frais de livraison', valeur: fraisTotal, type: 'fcfa' },
      ],
      sections: [
        {
          titre: 'Par livreur',
          colonnes: [
            { titre: 'Livreur', type: 'texte' },
            { titre: 'Courses', type: 'nombre' },
            { titre: 'Livrées', type: 'nombre' },
            { titre: 'Frais', type: 'fcfa' },
            { titre: 'À encaisser', type: 'fcfa' },
            { titre: 'Encaissé', type: 'fcfa' },
            { titre: 'Versé', type: 'fcfa' },
            { titre: 'Reste à verser', type: 'fcfa' },
          ],
          lignes: parLivreur.map(({ l, c, s }) => [
            `${l.nom}${l.type === 'externe' ? ' (externe)' : ''}`,
            s.courses,
            s.livrees,
            fraisDe(c),
            s.aEncaisserFcfa,
            s.encaisseFcfa,
            s.verseFcfa,
            s.resteAVerserFcfa,
          ]),
          total: [
            'Total',
            tot((s) => s.courses),
            tot((s) => s.livrees),
            fraisTotal,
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
            { titre: 'Frais', type: 'fcfa' },
            { titre: 'Encaissé', type: 'fcfa' },
            { titre: 'Versé', type: 'fcfa' },
            { titre: 'Reste', type: 'fcfa' },
          ],
          lignes: parJour,
          vide: 'Aucune livraison sur cette période.',
        },
        {
          titre: 'Détail des livraisons',
          colonnes: [
            { titre: 'Date', type: 'date' },
            { titre: 'N°', type: 'nombre' },
            ...(seulement === undefined ? [{ titre: 'Livreur', type: 'texte' as const }] : []),
            { titre: 'Client', type: 'texte' },
            { titre: 'État', type: 'texte' },
            { titre: 'Frais', type: 'fcfa' },
            { titre: 'Encaissé', type: 'fcfa' },
          ],
          lignes: detail,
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
        jour: jourEffectifSql(this.tz),
        quantite: lignesCommande.quantite,
        prixUnitaireFcfa: lignesCommande.prixUnitaireFcfa,
        coutUnitaireFcfa: lignesCommande.coutUnitaireFcfa,
      })
      .from(lignesCommande)
      .innerJoin(commandes, eq(commandes.id, lignesCommande.commandeId))
      .where(and(jourEffectifEntre(this.tz, du, au), ne(commandes.statut, 'annulee')));
    const lignes: LigneVendue[] = lues;
    const listeDepenses = await this.db.select().from(depenses).where(and(gte(depenses.jour, du), lte(depenses.jour, au)));
    const totalDepenses = somme(listeDepenses, (x) => x.montantFcfa);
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
        { libelle: 'Dépenses (charbon, courant, salaires…)', valeur: totalDepenses, type: 'fcfa' },
        { libelle: 'Bénéfice net (marge − dépenses)', valeur: total.marge - totalDepenses, type: 'fcfa', accent: total.marge - totalDepenses >= 0 ? 'vert' : 'rouge' },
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
        "Les ventes sans coût connu ne comptent pas dans la marge. Les pertes ne sont pas payées aux fournisseurs : elles sont montrées à part, en ventes manquées. " +
        'Bénéfice net : la marge moins les dépenses du menu « Dépenses ».',
    };
  }

  async depenses(du: string, au: string): Promise<Rapport> {
    const liste = await this.db
      .select()
      .from(depenses)
      .where(and(gte(depenses.jour, du), lte(depenses.jour, au)))
      .orderBy(asc(depenses.jour), asc(depenses.id));
    const total = somme(liste, (x) => x.montantFcfa);
    const parCat = new Map<string, { n: number; m: number }>();
    for (const x of liste) {
      const c = parCat.get(x.categorie) ?? { n: 0, m: 0 };
      parCat.set(x.categorie, { n: c.n + 1, m: c.m + x.montantFcfa });
    }
    const cats = [...parCat.entries()].sort((a, b) => b[1].m - a[1].m);
    const jours = [...new Set(liste.map((x) => x.jour))].sort();
    const cat = (c: string) => CATEGORIES_DEPENSES[c] ?? c;
    return {
      titre: 'Rapport des dépenses',
      du,
      au,
      resume: [
        { libelle: 'Total des dépenses', valeur: total, type: 'fcfa', accent: 'rouge' },
        { libelle: 'Nombre de dépenses', valeur: liste.length, type: 'nombre' },
        ...cats.slice(0, 4).map(([c, v]) => ({ libelle: cat(c).split(' (')[0], valeur: v.m, type: 'fcfa' as const })),
      ],
      sections: [
        {
          titre: 'Par catégorie',
          colonnes: [
            { titre: 'Catégorie', type: 'texte' },
            { titre: 'Nombre', type: 'nombre' },
            { titre: 'Montant', type: 'fcfa' },
            { titre: 'Part', type: 'pourcent' },
          ],
          lignes: cats.map(([c, v]) => [cat(c), v.n, v.m, taux(v.m, total)]),
          total: ['Total', liste.length, total, total ? 100 : 0],
          vide: 'Aucune dépense sur cette période.',
        },
        {
          titre: 'Par jour',
          colonnes: [
            { titre: 'Date', type: 'date' },
            { titre: 'Nombre', type: 'nombre' },
            { titre: 'Montant', type: 'fcfa' },
          ],
          lignes: jours.map((j) => {
            const l = liste.filter((x) => x.jour === j);
            return [j, l.length, somme(l, (x) => x.montantFcfa)];
          }),
          vide: 'Aucune dépense sur cette période.',
        },
        {
          titre: 'Détail des dépenses',
          colonnes: [
            { titre: 'Date', type: 'date' },
            { titre: 'Catégorie', type: 'texte' },
            { titre: 'Bénéficiaire / détail', type: 'texte' },
            { titre: 'Mode', type: 'texte' },
            { titre: 'Montant', type: 'fcfa' },
          ],
          lignes: liste.map((x) => [x.jour, cat(x.categorie), [x.beneficiaire, x.description].filter(Boolean).join(' · '), MODES[x.mode] ?? x.mode, x.montantFcfa]),
          total: ['Total', '', '', '', total],
          vide: 'Aucune dépense sur cette période.',
        },
      ],
    };
  }

  async clientsPotentiels(du: string, au: string): Promise<Rapport> {
    const toutes = await this.db
      .select({ clientId: commandes.clientId, jour: commandes.dateLivraison, totalFcfa: commandes.totalFcfa })
      .from(commandes)
      .where(and(ne(commandes.statut, 'annulee'), lte(commandes.dateLivraison, au)));
    const infos = await this.db.select().from(clients);
    // « Client divers » regroupe des acheteurs différents : ce n'est ni un nouveau client, ni un candidat, ni quelqu'un à relancer.
    const divers = infos.find((c) => c.telephone === TELEPHONE_DIVERS)?.id;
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
    const nouveaux = [...periode].filter(([id]) => id !== divers && (historique.get(id)?.premier ?? '') >= du);
    // Candidats grands clients : pas encore grand client, commandent souvent ou beaucoup.
    const seuilFrequence = Math.max(3, Math.ceil(nbJours / 7));
    const montants = [...periode.values()].map((s) => s.montant).sort((a, b) => b - a);
    const seuilMontant = montants[Math.min(montants.length - 1, 4)] ?? Infinity;
    const candidats = [...periode]
      .filter(([id, s]) => id !== divers && !client(id).grandClient && (s.n >= seuilFrequence || (s.montant >= seuilMontant && s.n >= 2)))
      .sort((a, b) => b[1].montant - a[1].montant);
    const limite = ajouterJours(au, -JOURS_RELANCE);
    const aRelancer = [...historique].filter(([id, s]) => id !== divers && s.dernier < limite).sort((a, b) => b[1].montant - a[1].montant);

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

/** La caisse (résultat, argent de la ferme) est réservée aux administrateurs. */
function verifierAcces(req: unknown, type: string) {
  if (type === 'caisse' && utilisateurDe(req).role !== 'admin') throw new ForbiddenException('La caisse est réservée aux administrateurs');
  if (type === 'investissements' && utilisateurDe(req).role !== 'admin') throw new ForbiddenException('Les investissements sont réservés aux administrateurs');
  if (type === 'bilan' && utilisateurDe(req).role !== 'admin') throw new ForbiddenException('Le bilan est réservé aux administrateurs');
}

type Reponse = { setHeader(n: string, v: string): void; end(b: Buffer): void };

@Controller('rapports')
@UseGuards(ConnecteGuard)
export class RapportsController {
  constructor(@Inject(RapportsService) private readonly service: RapportsService) {}

  @Get(':type')
  voir(@Req() req: unknown, @Param('type') type: string, @Query('du') du?: string, @Query('au') au?: string) {
    verifierAcces(req, type);
    return this.service.rapport(type, du, au);
  }

  @Get(':type/pdf')
  async pdf(@Req() req: unknown, @Param('type') type: string, @Res() res: Reponse, @Query('du') du?: string, @Query('au') au?: string) {
    verifierAcces(req, type);
    const r = await this.service.rapport(type, du, au);
    const pdf = await rapportEnPdf(r);
    const nom = `${type}_${r.du}${r.au !== r.du ? `_au_${r.au}` : ''}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="sylla-ferme_${nom}"`);
    res.end(pdf);
  }
}

/** Le livreur voit et télécharge son propre rapport. */
@Controller('mon-rapport')
@UseGuards(EquipeGuard)
export class MonRapportController {
  constructor(@Inject(RapportsService) private readonly service: RapportsService) {}

  @Get()
  voir(@Req() req: unknown, @Query('du') du?: string, @Query('au') au?: string) {
    return this.service.monRapport(utilisateurDe(req).id, du, au);
  }

  @Get('pdf')
  async pdf(@Req() req: unknown, @Res() res: Reponse, @Query('du') du?: string, @Query('au') au?: string) {
    const r = await this.service.monRapport(utilisateurDe(req).id, du, au);
    const pdf = await rapportEnPdf(r);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="sylla-ferme_mon-rapport_${r.du}${r.au !== r.du ? `_au_${r.au}` : ''}.pdf"`);
    res.end(pdf);
  }
}

/** Date AAAA-MM-JJ décalée de n jours. */
export function decalerJour(jour: string, n: number) {
  const d = new Date(`${jour}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Décalage du fuseau par rapport à UTC, en millisecondes (0 à Bamako). */
function decalageMs(tz: string, d: Date) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(d.getTime() / 1000) * 1000;
}
