// Calcul de la marge bénéficiaire.

export type LigneVendue = { produitId: number; jour: string; quantite: number; prixUnitaireFcfa: number; coutUnitaireFcfa: number };

/**
 * Coût d'achat d'une unité vendue : le coût noté sur la ligne de commande s'il existe,
 * sinon le prix d'achat moyen des lots de ce produit (prix fournisseur), sinon inconnu (null).
 */
export function coutUnitaire(l: LigneVendue, prixAchatMoyen: Map<number, number>): number | null {
  if (l.coutUnitaireFcfa > 0) return l.coutUnitaireFcfa;
  return prixAchatMoyen.get(l.produitId) ?? null;
}

/** Prix d'achat moyen par produit, pondéré par les quantités des lots. */
export function moyennesAchat(lots: { produitId: number; quantite: number; prixAchatFcfa: number | null }[]) {
  const acc = new Map<number, { q: number; v: number }>();
  for (const l of lots) {
    if (l.prixAchatFcfa == null || l.quantite <= 0) continue;
    const a = acc.get(l.produitId) ?? { q: 0, v: 0 };
    a.q += l.quantite;
    a.v += l.quantite * l.prixAchatFcfa;
    acc.set(l.produitId, a);
  }
  return new Map([...acc].map(([id, a]) => [id, Math.round(a.v / a.q)]));
}

export function margeDesLignes(lignes: LigneVendue[], prixAchatMoyen: Map<number, number>) {
  let ventes = 0;
  let cout = 0;
  let sansCout = 0;
  for (const l of lignes) {
    ventes += l.quantite * l.prixUnitaireFcfa;
    const c = coutUnitaire(l, prixAchatMoyen);
    if (c == null) sansCout += l.quantite * l.prixUnitaireFcfa;
    else cout += l.quantite * c;
  }
  // Les ventes dont le coût est inconnu ne comptent pas dans la marge.
  return { ventes, cout, marge: ventes - sansCout - cout, sansCout };
}
