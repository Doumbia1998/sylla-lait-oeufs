import { describe, expect, it } from 'vitest';
import { CATEGORIES, rapportCaisse } from '../src/caisse/caisse';
import { MouvementInvestissement, rapportInvestissements, situation } from '../src/investissements/situation';
import { rapportEnPdf } from '../src/rapports/pdf';

const m = (jour: string, type: MouvementInvestissement['type'], montantFcfa: number, projet: string | null = null, bailleur = 'Bailleur A', dansCaisse = true): MouvementInvestissement => ({
  bailleur,
  type,
  jour,
  montantFcfa,
  mode: 'Virement',
  projet,
  dansCaisse,
});

const mouvements = [
  m('2026-11-05', 'apport', 5_000_000, 'Poulailler'),
  m('2026-11-20', 'apport', 2_000_000, 'Moto de livraison', 'Bailleur A', false),
  m('2026-12-01', 'remboursement', 300_000),
  m('2026-12-10', 'apport', 1_000_000, 'Poulailler'),
  m('2026-12-15', 'remboursement', 200_000),
  m('2027-01-02', 'remboursement', 500_000),
];

describe('investissements', () => {
  it('reste dû = apporté - remboursé, sans intérêts', () => {
    expect(situation(mouvements)).toEqual({ apporteFcfa: 8_000_000, rembourseFcfa: 1_000_000, resteFcfa: 7_000_000, pourcentRembourse: 12.5 });
  });

  it('rapport : reste dû au début, sur la période et à la fin', () => {
    const r = rapportInvestissements(mouvements, '2026-12-01', '2026-12-31');
    const v = Object.fromEntries(r.resume.map((x) => [x.libelle, x.valeur]));
    expect(v['Reste dû au début de la période']).toBe(7_000_000);
    expect(v['Apporté sur la période']).toBe(1_000_000);
    expect(v['Remboursé sur la période']).toBe(500_000);
    // Le remboursement de janvier 2027 est après la période : pas compté.
    expect(v['Reste dû au bailleur']).toBe(7_500_000);
    expect(r.resume[0].accent).toBe('rouge');
    expect(r.sections[1].lignes).toEqual([
      ['Poulailler', 6_000_000],
      ['Moto de livraison', 2_000_000],
    ]);
    const journal = r.sections[2].lignes;
    expect(journal.map((l) => l[6])).toEqual([6_700_000, 7_700_000, 7_500_000]);
  });

  it('les apports et remboursements passent par la caisse', () => {
    const r = rapportCaisse(
      [
        { jour: '2026-12-01', sens: 'entree', categorie: CATEGORIES.apports, libelle: 'Apport', mode: 'Virement', montantFcfa: 1_000_000 },
        { jour: '2026-12-02', sens: 'sortie', categorie: CATEGORIES.remboursements, libelle: 'Remboursement', mode: 'Espèces', montantFcfa: 100_000 },
      ],
      0,
      '2026-12-01',
      '2026-12-02',
    );
    const v = Object.fromEntries(r.resume.map((x) => [x.libelle, x.valeur]));
    expect(v['Apports du bailleur']).toBe(1_000_000);
    expect(v['Remboursements au bailleur']).toBe(100_000);
    expect(v['Solde de la caisse à la fin']).toBe(900_000);
    // Ni un gain ni une perte : le résultat de l'activité ne bouge pas.
    expect(r.resume[0].valeur).toBe(0);
  });

  it('PDF', async () => {
    const pdf = await rapportEnPdf(rapportInvestissements(mouvements, '2026-12-01', '2026-12-31'));
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
  });
});
