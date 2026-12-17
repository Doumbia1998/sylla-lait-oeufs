import { describe, expect, it } from 'vitest';
import { detailLot, situationFournisseur } from '../src/fournisseurs/situation';

describe('fournisseurs', () => {
  it('sépare vendu, en stock et perdu pour un lot', () => {
    expect(detailLot({ quantiteInitiale: 20, quantiteRestante: 5, perduUnites: 2, prixAchatFcfa: 250 })).toEqual({ vendu: 13, perdu: 2, enStock: 5 });
  });
  it('ne doit que ce qui est vendu, moins ce qui est déjà payé', () => {
    const s = situationFournisseur(
      [
        { quantiteInitiale: 20, quantiteRestante: 5, perduUnites: 2, prixAchatFcfa: 250 }, // 13 vendus
        { quantiteInitiale: 10, quantiteRestante: 10, perduUnites: 0, prixAchatFcfa: 2300 }, // rien vendu
        { quantiteInitiale: 4, quantiteRestante: 0, perduUnites: 0, prixAchatFcfa: null }, // sans prix
      ],
      [2000],
    );
    expect(s.venduFcfa).toBe(13 * 250);
    expect(s.enStockFcfa).toBe(5 * 250 + 10 * 2300);
    expect(s.perduFcfa).toBe(500);
    expect(s.resteAPayerFcfa).toBe(13 * 250 - 2000);
    expect(s.lotsSansPrix).toBe(1);
  });
});
