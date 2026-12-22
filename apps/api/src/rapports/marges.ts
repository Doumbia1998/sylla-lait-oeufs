// Module « Marges » : la marge de chaque article et la marge globale obtenue.
//
// Marge d'une unité    : prix de vente − coût d'achat, avec les prix d'aujourd'hui.
// Marge obtenue        : ventes livrées − coût d'achat des produits vendus, avec les prix réels de chaque vente.
// Bénéfice net         : marge obtenue − pertes de produits − dépenses, comme dans le bilan.
// Les ventes dont le coût est inconnu ne comptent pas dans la marge : elles sont montrées à part.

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
export type PerteMarge = { produitId: number; coutFcfa: number };

function cumul(l: VenteMarge[]) {
  const ventesFcfa = somme(l, (v) => v.ventesFcfa);
  const coutFcfa = somme(l, (v) => v.coutFcfa ?? 0);
  const sansCoutFcfa = somme(l.filter((v) => v.coutFcfa == null), (v) => v.ventesFcfa);
  const margeFcfa = ventesFcfa - sansCoutFcfa - coutFcfa;
  return { quantite: somme(l, (v) => v.quantite), ventesFcfa, coutFcfa, sansCoutFcfa, margeFcfa, tauxPourcent: taux(margeFcfa, ventesFcfa - sansCoutFcfa) };
}

/** Jour par jour jusqu'à deux mois, sinon mois par mois. */
const parMois = (du: string, au: string) => (Date.parse(au) - Date.parse(du)) / 86_400_000 > 62;

export function calculerMarges(d: { du: string; au: string; articles: ArticleMarge[]; ventes: VenteMarge[]; pertes: PerteMarge[]; depensesFcfa: number }) {
  const global = cumul(d.ventes);
  const pertesFcfa = somme(d.pertes, (p) => p.coutFcfa);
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
        pertesFcfa: somme(d.pertes.filter((p) => p.produitId === a.id), (p) => p.coutFcfa),
      };
    })
    // Un article retiré de la vente reste montré s'il a bougé sur la période.
    .filter((a) => a.actif || a.obtenu.quantite > 0 || a.pertesFcfa > 0)
    .sort((a, b) => b.obtenu.margeFcfa - a.obtenu.margeFcfa || b.obtenu.ventesFcfa - a.obtenu.ventesFcfa);

  const mensuel = parMois(d.du, d.au);
  const cle = (v: VenteMarge) => (mensuel ? v.jour.slice(0, 7) : v.jour);
  const periodes = [...new Set(d.ventes.map(cle))].sort().map((c) => ({ cle: c, ...cumul(d.ventes.filter((v) => cle(v) === c)) }));

  return {
    du: d.du,
    au: d.au,
    global: { ...global, pertesFcfa, depensesFcfa: d.depensesFcfa, beneficeFcfa: global.margeFcfa - pertesFcfa - d.depensesFcfa },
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
          { titre: 'Taux', type: 'pourcent' },
        ],
        lignes: m.periodes.map((p) => [m.parMois ? moisTexte(`${p.cle}-01`) : p.cle, p.ventesFcfa, p.coutFcfa, p.margeFcfa, p.tauxPourcent]),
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
