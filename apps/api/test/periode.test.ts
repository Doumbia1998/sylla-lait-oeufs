import { describe, expect, it } from 'vitest';
import { periodeDe } from '../src/assistant/assistant';

const J = '2026-12-18';
const p = (q: string, du?: string, au?: string) => {
  const r = periodeDe(q, J, du, au);
  return [r.du, r.au];
};

describe("période d'une question", () => {
  it('prend la période choisie dans l’écran', () => {
    expect(p('ventes', '2026-12-01', '2026-12-10')).toEqual(['2026-12-01', '2026-12-10']);
    expect(p('ventes', '2026-12-10', '2026-12-01')).toEqual(['2026-12-01', '2026-12-10']);
  });
  it('lit « du … au … » dans la question', () => {
    expect(p('Mes ventes du 01/12 au 15/12 ?')).toEqual(['2026-12-01', '2026-12-15']);
    expect(p('dépenses du 1/11/2026 au 30/11/2026')).toEqual(['2026-11-01', '2026-11-30']);
    expect(p('règlements entre le 3/12 et le 5/12')).toEqual(['2026-12-03', '2026-12-05']);
  });
  it('lit une date seule, « depuis » et un mois', () => {
    expect(p('ventes le 17/12')).toEqual(['2026-12-17', '2026-12-17']);
    expect(p('impayés depuis le 10/12')).toEqual(['2026-12-10', J]);
    expect(p('dépenses en novembre')).toEqual(['2026-11-01', '2026-11-30']);
    expect(p('ventes de décembre')).toEqual(['2026-12-01', J]);
  });
  it('garde hier, semaine, mois et aujourd’hui', () => {
    expect(p('ventes hier')).toEqual(['2026-12-17', '2026-12-17']);
    expect(p('ventes de la semaine')).toEqual(['2026-12-12', J]);
    expect(p('ventes du mois')).toEqual(['2026-12-01', J]);
    expect(periodeDe('ventes', J).choisie).toBe(false);
  });
});
