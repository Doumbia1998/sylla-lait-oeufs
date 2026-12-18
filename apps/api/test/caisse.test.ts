import { describe, expect, it } from 'vitest';
import { CATEGORIES, Mouvement, rapportCaisse } from '../src/caisse/caisse';
import { rapportEnPdf } from '../src/rapports/pdf';

const m = (jour: string, sens: Mouvement['sens'], categorie: string, montantFcfa: number, mode = 'Espèces'): Mouvement => ({
  jour,
  sens,
  categorie,
  libelle: `${categorie} ${montantFcfa}`,
  mode,
  montantFcfa,
});

const mouvements = [
  m('2026-12-02', 'sortie', CATEGORIES.fournisseurs, 20000),
  m('2026-12-01', 'entree', CATEGORIES.reglements, 50000, 'Orange Money'),
  m('2026-12-01', 'entree', CATEGORIES.livreurs, 12000),
  m('2026-12-02', 'sortie', `${CATEGORIES.depenses} · Charbon`, 5000),
  m('2026-12-02', 'sortie', `${CATEGORIES.depenses} · Salaires`, 30000),
  m('2026-12-03', 'entree', CATEGORIES.ventes, 8000, 'Wave'),
];

describe('caisse', () => {
  it('entrées, sorties, résultat et solde', () => {
    const r = rapportCaisse(mouvements, 10000, '2026-12-01', '2026-12-03');
    const v = Object.fromEntries(r.resume.map((x) => [x.libelle, x.valeur]));
    expect(v['Encaissé (entrées)']).toBe(70000);
    expect(v['Décaissé (sorties)']).toBe(55000);
    expect(r.resume[0]).toMatchObject({ valeur: 15000, accent: 'vert' });
    expect(v['Dépenses']).toBe(35000);
    expect(v['Paiements des fournisseurs']).toBe(20000);
    expect(v['Solde de la caisse au début']).toBe(10000);
    expect(v['Solde de la caisse à la fin']).toBe(25000);
  });

  it('par jour, avec le solde qui se suit', () => {
    const r = rapportCaisse(mouvements, 10000, '2026-12-01', '2026-12-03');
    expect(r.sections[0].lignes).toEqual([
      ['2026-12-01', 62000, 0, 62000, 72000],
      ['2026-12-02', 0, 55000, -55000, 17000],
      ['2026-12-03', 8000, 0, 8000, 25000],
    ]);
    // Journal : chaque opération, entrées du jour avant les sorties, solde courant.
    const journal = r.sections[4].lignes;
    expect(journal).toHaveLength(6);
    expect(journal.at(-1)?.[5]).toBe(25000);
  });

  it('par mois sur une année, résultat négatif en rouge', () => {
    const r = rapportCaisse(
      [m('2026-01-05', 'entree', CATEGORIES.ventes, 1000), m('2026-03-10', 'sortie', CATEGORIES.fournisseurs, 4000)],
      0,
      '2026-01-01',
      '2026-12-31',
    );
    expect(r.sections[0].titre).toBe('Caisse par mois');
    expect(r.sections[0].lignes.map((l) => l[0])).toEqual(['janvier 2026', 'mars 2026']);
    expect(r.resume[0]).toMatchObject({ valeur: -3000, accent: 'rouge' });
  });

  it('par mode de paiement', () => {
    const r = rapportCaisse(mouvements, 0, '2026-12-01', '2026-12-03');
    const modes = Object.fromEntries(r.sections[3].lignes.map((l) => [l[0], l.slice(1)]));
    expect(modes['Espèces']).toEqual([12000, 55000, -43000]);
    expect(modes['Orange Money']).toEqual([50000, 0, 50000]);
  });

  it('se télécharge en PDF', async () => {
    const pdf = await rapportEnPdf(rapportCaisse(mouvements, 0, '2026-12-01', '2026-12-03'));
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });
});
