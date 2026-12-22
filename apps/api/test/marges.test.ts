import { describe, expect, it } from 'vitest';
import { calculerMarges, rapportMarges } from '../src/rapports/marges';
import { rapportEnPdf } from '../src/rapports/pdf';

const article = (id: number, x: object = {}) => ({ id, nom: `Article ${id}`, format: '1 L', categorie: 'lait', actif: true, prixFcfa: 300, coutFicheFcfa: 200, coutLotsFcfa: null, ...x });
const donnees = {
  du: '2026-12-01',
  au: '2026-12-22',
  articles: [article(1), article(2, { prixFcfa: 1000, coutFicheFcfa: 0, coutLotsFcfa: 700 }), article(3, { coutFicheFcfa: 0 }), article(4), article(5, { actif: false })],
  ventes: [
    { produitId: 1, jour: '2026-12-02', quantite: 10, ventesFcfa: 3000, coutFcfa: 2000 },
    { produitId: 2, jour: '2026-12-02', quantite: 5, ventesFcfa: 5000, coutFcfa: 3500 },
    { produitId: 1, jour: '2026-12-03', quantite: 10, ventesFcfa: 2500, coutFcfa: 2000 },
    { produitId: 3, jour: '2026-12-03', quantite: 1, ventesFcfa: 300, coutFcfa: null },
  ],
  pertes: [{ produitId: 1, jour: '2026-12-03', coutFcfa: 400 }],
  depenses: [{ jour: '2026-12-05', montantFcfa: 600 }],
};

describe('marges', () => {
  const m = calculerMarges(donnees);
  it('additionne la marge globale sans les ventes au coût inconnu', () => {
    expect(m.global).toMatchObject({ quantite: 26, ventesFcfa: 10800, coutFcfa: 7500, sansCoutFcfa: 300, margeFcfa: 3000, tauxPourcent: 28.6, pertesFcfa: 400, depensesFcfa: 600, beneficeFcfa: 2000 });
    expect(m.articles.reduce((s, a) => s + a.obtenu.margeFcfa, 0)).toBe(m.global.margeFcfa);
    expect(m.periodes.map((p) => [p.cle, p.margeFcfa, p.beneficeFcfa])).toEqual([['2026-12-02', 2500, 2500], ['2026-12-03', 500, 100], ['2026-12-05', 0, -600]]);
  });
  it('montre tous les articles en vente, le plus rentable en premier, même sans vente', () => {
    expect(m.articles.map((a) => a.id)).toEqual([1, 2, 3, 4]);
    expect(m.articles[0]).toMatchObject({ unite: { coutFcfa: 200, source: 'fiche', margeFcfa: 100, tauxPourcent: 33.3 }, obtenu: { quantite: 20, margeFcfa: 1500 }, pertesFcfa: 400 });
    expect(m.articles[1].unite).toEqual({ coutFcfa: 700, source: 'lots', margeFcfa: 300, tauxPourcent: 30 });
    expect(m.articles[2].unite).toEqual({ coutFcfa: null, source: null, margeFcfa: null, tauxPourcent: null });
  });
  it('passe en mois sur une longue période et fait le PDF', async () => {
    const an = calculerMarges({ ...donnees, du: '2026-01-01' });
    expect(an.periodes).toHaveLength(12);
    expect(an.periodes[0]).toMatchObject({ cle: '2026-01', margeFcfa: 0, beneficeFcfa: 0 });
    expect(an.periodes[11]).toMatchObject({ cle: '2026-12', margeFcfa: 3000, beneficeFcfa: 2000 });
    expect(an.articles[0].periodes).toMatchObject([{ cle: '2026-12', quantite: 20, margeFcfa: 1500 }]);
    expect(rapportMarges(an).sections[3].lignes[0]).toEqual(['décembre 2026', 'Article 1 · 1 L', 20, 5500, 4000, 1500]);
    expect((await rapportEnPdf(rapportMarges(m))).subarray(0, 4).toString()).toBe('%PDF');
  });
});
