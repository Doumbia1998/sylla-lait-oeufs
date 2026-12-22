// Bilan de l'année (compte de résultat) : ce que la ferme a gagné, ce que cela lui a coûté, et ce qui reste.
//
// Ce qui a été gagné  : les ventes livrées (lait, œufs…).
// Ce qui a coûté      : le coût d'achat des produits vendus (ce qui est dû aux fournisseurs),
//                       les pertes de produits (cassés, périmés, tournés) et les dépenses.
// Résultat            : gagné − coûts. Positif = bénéfice, négatif = déficit.
//
// Les mêmes règles que la « marge nette du mois » du tableau de bord : la somme des 12 mois donne l'année.
// L'argent du bailleur n'est ni un gain ni un coût : il n'apparaît que dans la situation (ce que la ferme doit).

import { moisTexte } from '../caisse/caisse';
import { Cellule, Rapport, somme, taux } from '../rapports/document';

export type VenteBilan = {
  jour: string;
  produit: string;
  quantite: number;
  ventesFcfa: number;
  /** Coût d'achat de la ligne, null si on ne le connaît pas. */
  coutFcfa: number | null;
};
export type PerteBilan = { jour: string; produit: string; raison: string; quantite: number; coutFcfa: number };
export type DepenseBilan = { jour: string; categorie: string; montantFcfa: number };
export type FournisseurBilan = {
  nom: string;
  /** Valeur d'achat des produits livrés par ce fournisseur sur la période. */
  livreFcfa: number;
  /** Payé sur la période. */
  payeFcfa: number;
  /** Ce que la ferme lui doit encore aujourd'hui (négatif = avance). */
  resteFcfa: number;
};
export type SituationBilan = {
  /** Solde de la caisse à la fin de la période. */
  caisseFcfa: number;
  /** Ce que les clients doivent encore aujourd'hui. */
  impayesClientsFcfa: number;
  /** Ce que la ferme doit encore aux fournisseurs aujourd'hui. */
  detteFournisseursFcfa: number;
  /** Ce que la ferme doit encore au bailleur à la fin de la période. */
  detteBailleurFcfa: number;
};
export type DonneesBilan = {
  ventes: VenteBilan[];
  pertes: PerteBilan[];
  depenses: DepenseBilan[];
  fournisseurs: FournisseurBilan[];
  situation: SituationBilan;
};

/** Mois AAAA-MM de du à au (inclus). */
export function moisEntre(du: string, au: string): string[] {
  const l: string[] = [];
  let [a, m] = [Number(du.slice(0, 4)), Number(du.slice(5, 7))];
  const fin = au.slice(0, 7);
  for (;;) {
    const cle = `${a}-${String(m).padStart(2, '0')}`;
    l.push(cle);
    if (cle >= fin) return l;
    if (++m > 12) [a, m] = [a + 1, 1];
  }
}

/** Les chiffres du compte de résultat d'une liste (une année, un mois). */
export function resultat(d: {
  ventes: Pick<VenteBilan, 'ventesFcfa' | 'coutFcfa'>[];
  pertes: Pick<PerteBilan, 'coutFcfa'>[];
  depenses: Pick<DepenseBilan, 'montantFcfa'>[];
}) {
  const ventes = somme(d.ventes, (v) => v.ventesFcfa);
  const achats = somme(d.ventes, (v) => v.coutFcfa ?? 0);
  const sansCout = somme(d.ventes.filter((v) => v.coutFcfa == null), (v) => v.ventesFcfa);
  const pertes = somme(d.pertes, (p) => p.coutFcfa);
  const depenses = somme(d.depenses, (x) => x.montantFcfa);
  return { ventes, achats, sansCout, marge: ventes - achats, pertes, depenses, resultat: ventes - achats - pertes - depenses };
}

const grouper = <T>(l: T[], cle: (x: T) => string) => {
  const m = new Map<string, T[]>();
  for (const x of l) m.set(cle(x), [...(m.get(cle(x)) ?? []), x]);
  return m;
};

export function rapportBilan(d: DonneesBilan, du: string, au: string): Rapport {
  const r = resultat(d);
  const benefice = r.resultat >= 0;
  const annee = du.slice(0, 4) === au.slice(0, 4) && du.endsWith('-01-01') ? du.slice(0, 4) : null;
  const titre = annee ? `Bilan de l'année ${annee}` : 'Bilan (compte de résultat)';

  const depensesParCat = [...grouper(d.depenses, (x) => x.categorie)]
    .map(([c, l]) => [c, somme(l, (x) => x.montantFcfa)] as const)
    .sort((a, b) => b[1] - a[1]);

  // Compte de résultat, comme une feuille de comptable : gagné en haut, coûts en dessous, résultat en bas.
  const compte: Cellule[][] = [
    ['CE QUI A ÉTÉ GAGNÉ', null, null],
    ['Ventes (lait, œufs…)', r.ventes, 100],
    ['CE QUI A COÛTÉ', null, null],
    ['Achats aux fournisseurs (produits vendus)', r.achats, taux(r.achats, r.ventes)],
    ['= Marge sur les ventes', r.marge, taux(r.marge, r.ventes)],
    ['Pertes de produits (cassés, périmés, tournés)', r.pertes, taux(r.pertes, r.ventes)],
    ...depensesParCat.map(([c, v]): Cellule[] => [`Dépenses · ${c}`, v, taux(v, r.ventes)]),
    ['Total des coûts', r.achats + r.pertes + r.depenses, taux(r.achats + r.pertes + r.depenses, r.ventes)],
  ];

  const mois = moisEntre(du, au);
  const cleMois = (j: string) => j.slice(0, 7);
  const [vM, pM, dM] = [grouper(d.ventes, (x) => cleMois(x.jour)), grouper(d.pertes, (x) => cleMois(x.jour)), grouper(d.depenses, (x) => cleMois(x.jour))];
  const lignesMois = mois.map((m): Cellule[] => {
    const x = resultat({ ventes: vM.get(m) ?? [], pertes: pM.get(m) ?? [], depenses: dM.get(m) ?? [] });
    return [moisTexte(`${m}-01`), x.ventes, x.achats, x.pertes, x.depenses, x.resultat];
  });
  const meilleur = lignesMois.filter((l) => (l[1] as number) > 0).sort((a, b) => (b[5] as number) - (a[5] as number))[0];

  const produits = [...grouper(d.ventes, (v) => v.produit)]
    .map(([p, l]) => ({ p, q: somme(l, (x) => x.quantite), ...resultat({ ventes: l, pertes: [], depenses: [] }) }))
    .sort((a, b) => b.ventes - a.ventes);

  const pertesProduit = [...grouper(d.pertes, (p) => `${p.produit} · ${p.raison}`)]
    .map(([p, l]) => [p, somme(l, (x) => x.quantite), somme(l, (x) => x.coutFcfa)] as [string, number, number])
    .sort((a, b) => b[2] - a[2]);

  const fournisseurs = d.fournisseurs.filter((f) => f.livreFcfa || f.payeFcfa || f.resteFcfa).sort((a, b) => b.livreFcfa - a.livreFcfa);
  const s = d.situation;
  const possede = s.caisseFcfa + s.impayesClientsFcfa;
  const doit = s.detteFournisseursFcfa + s.detteBailleurFcfa;

  return {
    titre,
    du,
    au,
    resume: [
      { libelle: benefice ? 'Résultat : BÉNÉFICE' : 'Résultat : DÉFICIT (la ferme a perdu)', valeur: r.resultat, type: 'fcfa', accent: benefice ? 'vert' : 'rouge' },
      { libelle: 'Gagné (ventes)', valeur: r.ventes, type: 'fcfa', accent: 'vert' },
      { libelle: 'Achats aux fournisseurs', valeur: r.achats, type: 'fcfa' },
      { libelle: 'Pertes de produits', valeur: r.pertes, type: 'fcfa', accent: r.pertes ? 'rouge' : undefined },
      { libelle: 'Dépenses', valeur: r.depenses, type: 'fcfa' },
      { libelle: 'Taux de bénéfice (sur les ventes)', valeur: taux(r.resultat, r.ventes), type: 'pourcent', accent: benefice ? 'vert' : 'rouge' },
      { libelle: 'Payé aux fournisseurs', valeur: somme(fournisseurs, (f) => f.payeFcfa), type: 'fcfa' },
      { libelle: 'Encore dû aux fournisseurs', valeur: s.detteFournisseursFcfa, type: 'fcfa', accent: s.detteFournisseursFcfa > 0 ? 'rouge' : undefined },
      ...(r.sansCout ? [{ libelle: 'Ventes sans coût d’achat connu', valeur: r.sansCout, type: 'fcfa' as const, accent: 'rouge' as const }] : []),
    ],
    sections: [
      {
        titre: 'Compte de résultat',
        colonnes: [
          { titre: 'Poste', type: 'texte' },
          { titre: 'Montant', type: 'fcfa' },
          { titre: 'Part des ventes', type: 'pourcent' },
        ],
        lignes: compte,
        total: [benefice ? 'RÉSULTAT : BÉNÉFICE' : 'RÉSULTAT : DÉFICIT', r.resultat, taux(r.resultat, r.ventes)],
      },
      {
        titre: 'Mois par mois',
        colonnes: [
          { titre: 'Mois', type: 'texte' },
          { titre: 'Ventes', type: 'fcfa' },
          { titre: 'Achats', type: 'fcfa' },
          { titre: 'Pertes', type: 'fcfa' },
          { titre: 'Dépenses', type: 'fcfa' },
          { titre: 'Résultat', type: 'fcfa' },
        ],
        lignes: lignesMois,
        total: ['Total', r.ventes, r.achats, r.pertes, r.depenses, r.resultat],
      },
      {
        titre: 'Fournisseurs',
        colonnes: [
          { titre: 'Fournisseur', type: 'texte' },
          { titre: 'Livré (prix d’achat)', type: 'fcfa' },
          { titre: 'Payé', type: 'fcfa' },
          { titre: 'Encore dû aujourd’hui', type: 'fcfa' },
        ],
        lignes: fournisseurs.map((f) => [f.nom, f.livreFcfa, f.payeFcfa, f.resteFcfa]),
        total: ['Total', somme(fournisseurs, (f) => f.livreFcfa), somme(fournisseurs, (f) => f.payeFcfa), somme(fournisseurs, (f) => f.resteFcfa)],
        vide: 'Aucun fournisseur sur cette période.',
      },
      {
        titre: 'Pertes de produits',
        colonnes: [
          { titre: 'Produit · raison', type: 'texte' },
          { titre: 'Quantité (pièces)', type: 'nombre' },
          { titre: 'Coût', type: 'fcfa' },
        ],
        lignes: pertesProduit,
        total: ['Total', somme(pertesProduit, (x) => x[1]), r.pertes],
        vide: 'Aucune perte sur cette période. Bravo !',
      },
      {
        titre: 'Ventes par produit',
        colonnes: [
          { titre: 'Produit', type: 'texte' },
          { titre: 'Quantité', type: 'nombre' },
          { titre: 'Ventes', type: 'fcfa' },
          { titre: 'Achats', type: 'fcfa' },
          { titre: 'Marge', type: 'fcfa' },
        ],
        lignes: produits.map((p) => [`${p.p}${p.sansCout ? ' (coût inconnu)' : ''}`, p.q, p.ventes, p.achats, p.marge]),
        total: ['Total', somme(produits, (p) => p.q), r.ventes, r.achats, r.marge],
        vide: 'Aucune vente livrée sur cette période.',
      },
      {
        titre: 'Situation de la ferme (ce qu’elle a, ce qu’elle doit)',
        colonnes: [
          { titre: 'Poste', type: 'texte' },
          { titre: 'Montant', type: 'fcfa' },
        ],
        lignes: [
          ['CE QUE LA FERME A', null],
          ['Argent en caisse à la fin de la période', s.caisseFcfa],
          ['Argent que les clients doivent encore (aujourd’hui)', s.impayesClientsFcfa],
          ['Total', possede],
          ['CE QUE LA FERME DOIT', null],
          ['Aux fournisseurs (aujourd’hui)', s.detteFournisseursFcfa],
          ['Au bailleur (investissements, fin de période)', s.detteBailleurFcfa],
          ['Total', doit],
        ],
        total: [possede - doit >= 0 ? 'Ce qui reste à la ferme' : 'Il manque à la ferme', possede - doit],
      },
    ],
    note:
      (meilleur ? `Meilleur mois : ${meilleur[0]} (${Math.round(meilleur[5] as number).toLocaleString('fr-FR')} FCFA de résultat). ` : '') +
      'Ventes : commandes livrées. Achats : le coût d’achat des produits vendus (coût noté à la vente, sinon prix d’achat moyen des lots, sinon coût écrit sur la fiche) ; c’est ce que la ferme doit aux fournisseurs pour ces ventes. ' +
      'Pertes : coût des produits cassés, périmés ou tournés. Dépenses : menu « Dépenses ». ' +
      'Résultat = ventes − achats − pertes − dépenses. L’argent du bailleur n’est ni un gain ni un coût : il compte seulement dans ce que la ferme doit.' +
      (r.sansCout ? ' Attention : certaines ventes n’ont pas de coût d’achat connu ; remplir le coût dans « Produits et prix » pour un résultat juste.' : ''),
  };
}
