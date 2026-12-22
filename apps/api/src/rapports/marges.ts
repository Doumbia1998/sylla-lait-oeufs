// Module « Marges » : la marge de chaque article et la marge globale obtenue.
//
// Marge d'une unité    : prix de vente − coût d'achat, avec les prix d'aujourd'hui.
// Marge obtenue        : ventes livrées − coût d'achat des produits vendus, avec les prix réels de chaque vente.
// Bénéfice net         : marge obtenue − pertes de produits − dépenses, comme dans le bilan.
// Les ventes dont le coût est inconnu ne comptent pas dans la marge : elles sont montrées à part.

import { moisEntre } from '../bilan/bilan';
import { moisTexte } from '../caisse/caisse';
import { Cellule, Rapport, somme, taux } from './document';

export type ArticleMarge = {
  id: number;
  nom: string;
  format: string;
  categorie: string;
  actif: boolean;
  /** Prix de vente actuel, null s'il n'est pas fixé. */
  prixFcfa: number | null;
  /** Coût écrit sur la fiche de l'article (0 = pas rempli). */
  coutFicheFcfa: number;
  /** Prix d'achat moyen des lots, null s'il n'est pas connu. */
  coutLotsFcfa: number | null;
};
export type VenteMarge = { produitId: number; jour: string; quantite: number; ventesFcfa: number; coutFcfa: number | null };
export type PerteMarge = { produitId: number; jour: string; coutFcfa: number };
export type DepenseMarge = { jour: string; montantFcfa: number };

function cumul(l: VenteMarge[]) {
  const ventesFcfa = somme(l, (v) => v.ventesFcfa);
  const coutFcfa = somme(l, (v) => v.coutFcfa ?? 0);
  const sansCoutFcfa = somme(l.filter((v) => v.coutFcfa == null), (v) => v.ventesFcfa);
  const margeFcfa = ventesFcfa - sansCoutFcfa - coutFcfa;
  return { quantite: somme(l, (v) => v.quantite), ventesFcfa, coutFcfa, sansCoutFcfa, margeFcfa, tauxPourcent: taux(margeFcfa, ventesFcfa - sansCoutFcfa) };
}

/** Jour par jour jusqu'à un mois, sinon mois par mois. */
const parMois = (du: string, au: string) => (Date.parse(au) - Date.parse(du)) / 86_400_000 >= 31;

const grouper = <T>(l: T[], cle: (x: T) => string) => {
  const m = new Map<string, T[]>();
  for (const x of l) m.set(cle(x), [...(m.get(cle(x)) ?? []), x]);
  return [...m].sort((a, b) => a[0].localeCompare(b[0]));
};

export function calculerMarges(d: { du: string; au: string; articles: ArticleMarge[]; ventes: VenteMarge[]; pertes: PerteMarge[]; depenses: DepenseMarge[] }) {
  const global = cumul(d.ventes);
  const pertesFcfa = somme(d.pertes, (p) => p.coutFcfa);
  const depensesFcfa = somme(d.depenses, (x) => x.montantFcfa);
  const mensuel = parMois(d.du, d.au);
  const cle = (x: { jour: string }) => (mensuel ? x.jour.slice(0, 7) : x.jour);
  const articles = d.articles
    .map(({ coutFicheFcfa, coutLotsFcfa, ...a }) => {
      const cout = coutFicheFcfa > 0 ? coutFicheFcfa : coutLotsFcfa;
      const marge = a.prixFcfa == null || cout == null ? null : a.prixFcfa - cout;
      return {
        ...a,
        coutFicheFcfa,
        unite: {
          coutFcfa: cout,
          /** D'où vient le coût : la fiche de l'article, ou les achats aux fournisseurs. */
          source: coutFicheFcfa > 0 ? ('fiche' as const) : cout == null ? null : ('lots' as const),
          margeFcfa: marge,
          tauxPourcent: marge == null ? null : taux(marge, a.prixFcfa!),
        },
        obtenu: cumul(d.ventes.filter((v) => v.produitId === a.id)),
        /** Les mois (ou les jours) où l'article s'est vendu. */
        periodes: grouper(d.ventes.filter((v) => v.produitId === a.id), cle).map(([c, l]) => ({ cle: c, ...cumul(l) })),
        pertesFcfa: somme(d.pertes.filter((p) => p.produitId === a.id), (p) => p.coutFcfa),
      };
    })
    // Un article retiré de la vente reste montré s'il a bougé sur la période.
    .filter((a) => a.actif || a.obtenu.quantite > 0 || a.pertesFcfa > 0)
    .sort((a, b) => b.obtenu.margeFcfa - a.obtenu.margeFcfa || b.obtenu.ventesFcfa - a.obtenu.ventesFcfa);

  // Tous les mois sont montrés, même sans vente ; pour les jours, seulement ceux où il s'est passé quelque chose.
  const cles = mensuel ? moisEntre(d.du, d.au) : [...new Set([...d.ventes, ...d.pertes, ...d.depenses].map(cle))].sort();
  const [v, p, x] = [new Map(grouper(d.ventes, cle)), new Map(grouper(d.pertes, cle)), new Map(grouper(d.depenses, cle))];
  const periodes = cles.map((c) => {
    const m = cumul(v.get(c) ?? []);
    const pertes = somme(p.get(c) ?? [], (y) => y.coutFcfa);
    const depenses = somme(x.get(c) ?? [], (y) => y.montantFcfa);
    return { cle: c, ...m, pertesFcfa: pertes, depensesFcfa: depenses, beneficeFcfa: m.margeFcfa - pertes - depenses };
  });

  return {
    du: d.du,
    au: d.au,
    global: { ...global, pertesFcfa, depensesFcfa, beneficeFcfa: global.margeFcfa - pertesFcfa - depensesFcfa },
    articles,
    parMois: mensuel,
    periodes,
  };
}
export type Marges = ReturnType<typeof calculerMarges>;

export function rapportMarges(m: Marges): Rapport {
  const g = m.global;
  const signe = (n: number) => (n >= 0 ? ('vert' as const) : ('rouge' as const));
  const nom = (a: Marges['articles'][number]) => `${a.nom} · ${a.format}`;
  const periode = (cle: string) => (m.parMois ? moisTexte(`${cle}-01`) : cle);
  const vendus = m.articles.filter((a) => a.obtenu.quantite > 0);
  return {
    titre: 'Rapport des marges',
    du: m.du,
    au: m.au,
    resume: [
      { libelle: 'Marge globale obtenue', valeur: g.margeFcfa, type: 'fcfa', accent: signe(g.margeFcfa) },
      { libelle: 'Ventes', valeur: g.ventesFcfa, type: 'fcfa' },
      { libelle: "Coût d'achat", valeur: g.coutFcfa, type: 'fcfa' },
      { libelle: 'Taux de marge', valeur: g.tauxPourcent, type: 'pourcent', accent: signe(g.margeFcfa) },
      { libelle: 'Pertes de produits', valeur: g.pertesFcfa, type: 'fcfa', accent: g.pertesFcfa ? 'rouge' : undefined },
      { libelle: 'Dépenses', valeur: g.depensesFcfa, type: 'fcfa' },
      { libelle: 'Bénéfice net', valeur: g.beneficeFcfa, type: 'fcfa', accent: signe(g.beneficeFcfa) },
      ...(g.sansCoutFcfa ? [{ libelle: 'Ventes sans coût connu', valeur: g.sansCoutFcfa, type: 'fcfa' as const, accent: 'rouge' as const }] : []),
    ],
    sections: [
      {
        titre: 'Marge obtenue par article',
        colonnes: [
          { titre: 'Article', type: 'texte' },
          { titre: 'Vendus', type: 'nombre' },
          { titre: 'Ventes', type: 'fcfa' },
          { titre: "Coût d'achat", type: 'fcfa' },
          { titre: 'Marge', type: 'fcfa' },
          { titre: 'Taux', type: 'pourcent' },
        ],
        lignes: vendus.map((a) => [
          `${nom(a)}${a.obtenu.sansCoutFcfa ? ' (coût inconnu)' : ''}`,
          a.obtenu.quantite,
          a.obtenu.ventesFcfa,
          a.obtenu.coutFcfa,
          a.obtenu.margeFcfa,
          a.obtenu.tauxPourcent,
        ]),
        total: ['Total', g.quantite, g.ventesFcfa, g.coutFcfa, g.margeFcfa, g.tauxPourcent],
        vide: 'Aucune vente livrée sur cette période.',
      },
      {
        titre: "Marge sur une unité (prix d'aujourd'hui)",
        colonnes: [
          { titre: 'Article', type: 'texte' },
          { titre: 'Prix de vente', type: 'fcfa' },
          { titre: "Coût d'achat", type: 'fcfa' },
          { titre: 'Marge', type: 'fcfa' },
          { titre: 'Taux', type: 'pourcent' },
        ],
        lignes: m.articles
          .filter((a) => a.actif)
          .map((a): Cellule[] => [nom(a), a.prixFcfa ?? 'pas fixé', a.unite.coutFcfa ?? 'inconnu', a.unite.margeFcfa, a.unite.tauxPourcent]),
        vide: 'Aucun article.',
      },
      {
        titre: m.parMois ? 'Marge par mois' : 'Marge par jour',
        colonnes: [
          { titre: m.parMois ? 'Mois' : 'Date', type: m.parMois ? 'texte' : 'date' },
          { titre: 'Ventes', type: 'fcfa' },
          { titre: "Coût d'achat", type: 'fcfa' },
          { titre: 'Marge', type: 'fcfa' },
          { titre: 'Pertes', type: 'fcfa' },
          { titre: 'Dépenses', type: 'fcfa' },
          { titre: 'Bénéfice net', type: 'fcfa' },
        ],
        lignes: m.periodes.map((p) => [periode(p.cle), p.ventesFcfa, p.coutFcfa, p.margeFcfa, p.pertesFcfa, p.depensesFcfa, p.beneficeFcfa]),
        total: ['Total', g.ventesFcfa, g.coutFcfa, g.margeFcfa, g.pertesFcfa, g.depensesFcfa, g.beneficeFcfa],
        vide: 'Rien sur cette période.',
      },
      {
        titre: m.parMois ? 'Chaque mois, article par article' : 'Chaque jour, article par article',
        colonnes: [
          { titre: m.parMois ? 'Mois' : 'Date', type: m.parMois ? 'texte' : 'date' },
          { titre: 'Article', type: 'texte' },
          { titre: 'Vendus', type: 'nombre' },
          { titre: 'Ventes', type: 'fcfa' },
          { titre: "Coût d'achat", type: 'fcfa' },
          { titre: 'Marge', type: 'fcfa' },
        ],
        lignes: m.periodes.flatMap((p) =>
          vendus.flatMap((a) =>
            a.periodes.filter((x) => x.cle === p.cle).map((x): Cellule[] => [periode(p.cle), `${nom(a)}${x.sansCoutFcfa ? ' (coût inconnu)' : ''}`, x.quantite, x.ventesFcfa, x.coutFcfa, x.margeFcfa]),
          ),
        ),
        vide: 'Aucune vente livrée sur cette période.',
      },
    ],
    note:
      'Ventes : commandes livrées et ventes sur place, sans les frais de livraison. ' +
      "Coût d'achat : celui noté au moment de la vente ou, s'il manquait, le prix d'achat moyen des lots, sinon le coût écrit sur la fiche de l'article. " +
      'Taux : la part du prix de vente qui reste à la ferme. Les ventes sans coût connu ne comptent pas dans la marge. ' +
      'Pertes : coût des produits cassés, périmés ou tournés. Bénéfice net : la marge moins les pertes et les dépenses.',
  };
}
