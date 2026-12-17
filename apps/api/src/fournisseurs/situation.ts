// Ce que la ferme doit à un fournisseur : elle le paie quand ses produits sont vendus.

export type LotFournisseur = {
  quantiteInitiale: number;
  quantiteRestante: number;
  /** Unités du lot déclarées en perte (cassé, périmé, tourné). */
  perduUnites: number;
  prixAchatFcfa: number | null;
};

export type SituationFournisseur = {
  livreFcfa: number;
  /** Valeur des produits déjà vendus : c'est ce qui est dû. */
  venduFcfa: number;
  enStockFcfa: number;
  perduFcfa: number;
  payeFcfa: number;
  /** Ce que la ferme doit encore payer (négatif = avance versée). */
  resteAPayerFcfa: number;
  /** Lots sans prix d'achat : leur valeur n'est pas comptée. */
  lotsSansPrix: number;
};

export function detailLot(l: LotFournisseur) {
  const sorti = Math.max(0, l.quantiteInitiale - l.quantiteRestante);
  const perdu = Math.min(sorti, l.perduUnites);
  return { vendu: sorti - perdu, perdu, enStock: l.quantiteRestante };
}

export function situationFournisseur(lots: LotFournisseur[], paiementsFcfa: number[]): SituationFournisseur {
  const s = { livreFcfa: 0, venduFcfa: 0, enStockFcfa: 0, perduFcfa: 0, lotsSansPrix: 0 };
  for (const l of lots) {
    if (l.prixAchatFcfa == null) {
      s.lotsSansPrix++;
      continue;
    }
    const d = detailLot(l);
    s.livreFcfa += l.quantiteInitiale * l.prixAchatFcfa;
    s.venduFcfa += d.vendu * l.prixAchatFcfa;
    s.enStockFcfa += d.enStock * l.prixAchatFcfa;
    s.perduFcfa += d.perdu * l.prixAchatFcfa;
  }
  const payeFcfa = paiementsFcfa.reduce((a, b) => a + b, 0);
  return { ...s, payeFcfa, resteAPayerFcfa: s.venduFcfa - payeFcfa };
}
