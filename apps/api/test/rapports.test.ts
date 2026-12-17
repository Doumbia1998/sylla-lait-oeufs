import { describe, expect, it } from 'vitest';
import { resteCommandeSite, resteParCommande, totauxImpayes } from '../src/rapports/impayes';
import { rapportEnPdf } from '../src/rapports/pdf';

describe('impayés', () => {
  it('les règlements paient les commandes les plus anciennes', () => {
    const r = resteParCommande(
      [
        { id: 2, clientId: 1, date: '2026-12-10', montantFcfa: 5000 },
        { id: 1, clientId: 1, date: '2026-12-01', montantFcfa: 3000 },
        { id: 3, clientId: 2, date: '2026-12-05', montantFcfa: 1000 },
      ],
      new Map([[1, 4000]]),
    );
    expect(r).toEqual([
      { id: 3, clientId: 2, date: '2026-12-05', montantFcfa: 1000, resteFcfa: 1000 },
      { id: 2, clientId: 1, date: '2026-12-10', montantFcfa: 5000, resteFcfa: 4000 },
    ]);
  });
  it("l'argent du livreur couvre d'abord les frais", () => {
    expect(resteCommandeSite({ totalFcfa: 3000, fraisLivraisonFcfa: 500, encaisseFcfa: 1500 })).toBe(2000);
    expect(resteCommandeSite({ totalFcfa: 3000, fraisLivraisonFcfa: 0, encaisseFcfa: null })).toBe(3000);
  });
  it('totaux du jour, du mois, de l’année', () => {
    const t = totauxImpayes(
      [
        { date: '2026-12-17', montantFcfa: 100 },
        { date: '2026-12-02', montantFcfa: 200 },
        { date: '2026-03-02', montantFcfa: 400 },
        { date: '2025-12-17', montantFcfa: 800 },
      ],
      '2026-12-17',
    );
    expect(t).toEqual({ global: 1500, jour: 100, mois: 300, annee: 700 });
  });
});

describe('PDF', () => {
  it('fabrique un PDF lisible, même long', async () => {
    const pdf = await rapportEnPdf({
      titre: 'Rapport des ventes',
      du: '2026-12-01',
      au: '2026-12-17',
      resume: [{ libelle: 'Ventes', valeur: 1234567, type: 'fcfa' }],
      sections: [
        {
          titre: 'Ventes par jour',
          colonnes: [
            { titre: 'Date', type: 'date' },
            { titre: 'Client', type: 'texte' },
            { titre: 'Montant', type: 'fcfa' },
          ],
          lignes: Array.from({ length: 120 }, (_, i) => ['2026-12-01', `Client œufs n° ${i}`, i * 1000]),
          total: ['Total', '', 7140000],
        },
      ],
    });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(3000);
  });
});

import { margeDesLignes, moyennesAchat } from '../src/rapports/marge';
describe('marge', () => {
  it('utilise le coût de la ligne, sinon le prix d’achat moyen des lots', () => {
    const moy = moyennesAchat([
      { produitId: 1, quantite: 10, prixAchatFcfa: 200 },
      { produitId: 1, quantite: 30, prixAchatFcfa: 240 },
      { produitId: 2, quantite: 5, prixAchatFcfa: null },
    ]);
    expect(moy.get(1)).toBe(230);
    const m = margeDesLignes(
      [
        { produitId: 1, jour: '2026-12-17', quantite: 10, prixUnitaireFcfa: 300, coutUnitaireFcfa: 0 },
        { produitId: 3, jour: '2026-12-17', quantite: 2, prixUnitaireFcfa: 2500, coutUnitaireFcfa: 2000 },
        { produitId: 2, jour: '2026-12-17', quantite: 4, prixUnitaireFcfa: 350, coutUnitaireFcfa: 0 },
      ],
      moy,
    );
    expect(m).toEqual({ ventes: 9400, cout: 6300, marge: 1700, sansCout: 1400 });
  });
});

import { calculerDisponible, messageStockInsuffisant } from '../src/stock/disponibilite';
describe('stock disponible', () => {
  it('retire ce qui est déjà commandé et pas encore livré', () => {
    const d = calculerDisponible(
      [
        { produitId: 1, q: 50 },
        { produitId: 2, q: 3 },
      ],
      [
        { produitId: 1, q: 20 },
        { produitId: 2, q: 5 },
        { produitId: 3, q: 1 },
      ],
    );
    expect([...d]).toEqual([
      [1, 30],
      [2, 0],
      [3, 0],
    ]);
  });
  it('explique au client ce qui manque', () => {
    const d = new Map([
      [1, 4],
      [2, 0],
    ]);
    expect(messageStockInsuffisant([{ produitId: 1, quantite: 3, nom: 'Lait' }], d)).toBeNull();
    const m = messageStockInsuffisant(
      [
        { produitId: 1, quantite: 6, nom: 'Lait frais 500 ml' },
        { produitId: 2, quantite: 1, nom: 'Œufs plateau' },
      ],
      d,
    );
    expect(m).toContain('il ne reste que 4 « Lait frais 500 ml » (vous en demandez 6)');
    expect(m).toContain('« Œufs plateau » est épuisé');
  });
});
