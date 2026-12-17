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
