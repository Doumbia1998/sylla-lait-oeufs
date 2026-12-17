import { describe, expect, it } from 'vitest';
import { releve, situationCompte } from '../src/grands-clients/compte';

const cmd = [
  { id: 1, date: '2026-12-01', totalFcfa: 10000 },
  { id: 2, date: '2026-12-05', totalFcfa: 6000 },
  { id: 3, date: '2026-12-10', totalFcfa: 4000 },
];

describe('situation du compte client', () => {
  it('calcule le solde et la plus ancienne commande impayée', () => {
    const s = situationCompte(cmd, [{ id: 1, date: '2026-12-08', montantFcfa: 12000 }], 'semaine', null, '2026-12-11');
    expect(s.soldeFcfa).toBe(8000);
    expect(s.plusAncienImpaye).toBe('2026-12-05'); // la commande 1 est payée, la 2 en partie
    expect(s.dateLimite).toBe('2026-12-12');
    expect(s.enRetard).toBe(false);
    expect(s.creditDisponibleFcfa).toBeNull();
  });
  it('signale un retard après la date limite', () => {
    const s = situationCompte(cmd, [], 'jour', null, '2026-12-03');
    expect(s.dateLimite).toBe('2026-12-02');
    expect(s.enRetard).toBe(true);
  });
  it('rien à payer quand tout est réglé', () => {
    const s = situationCompte(cmd, [{ id: 1, date: '2026-12-11', montantFcfa: 20000 }], 'mois', 50000, '2027-03-01');
    expect(s.soldeFcfa).toBe(0);
    expect(s.plusAncienImpaye).toBeNull();
    expect(s.enRetard).toBe(false);
    expect(s.creditDisponibleFcfa).toBe(50000);
  });
  it('calcule le crédit disponible avec un plafond', () => {
    expect(situationCompte(cmd, [], 'mois', 25000, '2026-12-11').creditDisponibleFcfa).toBe(5000);
  });
});

describe('relevé', () => {
  it('liste commandes et règlements dans l’ordre avec le solde', () => {
    const r = releve(
      [{ id: 1, date: '2026-12-01', totalFcfa: 10000, libelle: 'Commande n° 1' }],
      [{ id: 1, date: '2026-12-01', montantFcfa: 4000, libelle: 'Règlement Espèces' }],
    );
    expect(r.map((l) => l.soldeFcfa)).toEqual([10000, 6000]);
  });
});
