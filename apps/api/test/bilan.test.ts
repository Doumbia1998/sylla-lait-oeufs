import { describe, expect, it } from 'vitest';
import { DonneesBilan, moisEntre, rapportBilan } from '../src/bilan/bilan';
import { rapportEnPdf } from '../src/rapports/pdf';

const donnees: DonneesBilan = {
  ventes: [
    { jour: '2026-01-10', produit: 'Lait · 1 L', quantite: 100, ventesFcfa: 100000, coutFcfa: 60000 },
    { jour: '2026-03-05', produit: 'Œufs · plateau', quantite: 20, ventesFcfa: 50000, coutFcfa: 40000 },
    { jour: '2026-03-06', produit: 'Lait · 1 L', quantite: 10, ventesFcfa: 10000, coutFcfa: null },
  ],
  pertes: [{ jour: '2026-03-07', produit: 'Œufs · plateau', raison: 'cassé', quantite: 30, coutFcfa: 2000 }],
  depenses: [
    { jour: '2026-01-31', categorie: 'Salaires des employés', montantFcfa: 30000 },
    { jour: '2026-03-02', categorie: 'Charbon', montantFcfa: 5000 },
  ],
  fournisseurs: [
    { nom: 'Ferme Diallo', livreFcfa: 120000, payeFcfa: 90000, resteFcfa: 10000 },
    { nom: 'Ancien', livreFcfa: 0, payeFcfa: 0, resteFcfa: 0 },
  ],
  situation: { caisseFcfa: 40000, impayesClientsFcfa: 15000, detteFournisseursFcfa: 10000, detteBailleurFcfa: 20000 },
};

describe('bilan de l’année', () => {
  it('compte de résultat : ventes − achats − pertes − dépenses', () => {
    const r = rapportBilan(donnees, '2026-01-01', '2026-12-31');
    expect(r.titre).toBe("Bilan de l'année 2026");
    const v = Object.fromEntries(r.resume.map((x) => [x.libelle, x.valeur]));
    expect(v['Gagné (ventes)']).toBe(160000);
    expect(v['Achats aux fournisseurs']).toBe(100000);
    expect(v['Pertes de produits']).toBe(2000);
    expect(v['Dépenses']).toBe(35000);
    expect(r.resume[0]).toMatchObject({ libelle: 'Résultat : BÉNÉFICE', valeur: 23000, accent: 'vert' });
    expect(v['Payé aux fournisseurs']).toBe(90000);
    expect(v['Ventes sans coût d’achat connu']).toBe(10000);
    expect(r.sections[0].total).toEqual(['RÉSULTAT : BÉNÉFICE', 23000, 14.4]);
  });

  it('les 12 mois, dont la somme donne l’année', () => {
    const r = rapportBilan(donnees, '2026-01-01', '2026-12-31');
    const mois = r.sections[1].lignes;
    expect(mois).toHaveLength(12);
    expect(mois[0]).toEqual(['janvier 2026', 100000, 60000, 0, 30000, 10000]);
    expect(mois[2]).toEqual(['mars 2026', 60000, 40000, 2000, 5000, 13000]);
    expect(mois[11]).toEqual(['décembre 2026', 0, 0, 0, 0, 0]);
    expect(r.sections[1].total).toEqual(['Total', 160000, 100000, 2000, 35000, 23000]);
  });

  it('fournisseurs sans activité cachés, situation de la ferme', () => {
    const r = rapportBilan(donnees, '2026-01-01', '2026-12-31');
    expect(r.sections[2].lignes).toEqual([['Ferme Diallo', 120000, 90000, 10000]]);
    expect(r.sections[5].total).toEqual(['Ce qui reste à la ferme', 25000]);
  });

  it('déficit quand les coûts dépassent les ventes', () => {
    const r = rapportBilan({ ...donnees, depenses: [{ jour: '2026-02-01', categorie: 'Loyer', montantFcfa: 100000 }] }, '2026-01-01', '2026-12-31');
    expect(r.resume[0]).toMatchObject({ valeur: -42000, accent: 'rouge' });
    expect(r.resume[0].libelle).toContain('DÉFICIT');
  });

  it('mois entre deux dates, sur deux années', () => {
    expect(moisEntre('2025-11-15', '2026-02-03')).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
    expect(moisEntre('2026-05-01', '2026-05-20')).toEqual(['2026-05']);
  });

  it('se transforme en PDF', async () => {
    const pdf = await rapportEnPdf(rapportBilan(donnees, '2026-01-01', '2026-12-31'));
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
  });
});
