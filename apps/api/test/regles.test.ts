import { describe, expect, it } from 'vitest';
import { debutDuMois, jourActuel, lendemain } from '../src/commun/dates';
import { coutPerte } from '../src/pertes/pertes';
import { modifSchema } from '../src/produits/produits';

describe('dates', () => {
  it('donne le jour à Bamako', () => {
    expect(jourActuel('Africa/Bamako', new Date('2026-12-16T23:30:00Z'))).toBe('2026-12-16');
  });
  it('calcule le lendemain, y compris en fin de mois', () => {
    expect(lendemain('2026-12-31')).toBe('2027-01-01');
  });
  it('donne le début du mois', () => {
    expect(debutDuMois('2026-12-16')).toBe('2026-12-01');
  });
});

describe('coût des pertes', () => {
  it('ramène le coût d’un plateau à l’œuf', () => {
    // plateau de 30 qui coûte 2 400 FCFA → 80 FCFA l'œuf
    expect(coutPerte(2400, 30, 14)).toBe(1120);
  });
  it('compte une bouteille entière', () => {
    expect(coutPerte(200, 1, 3)).toBe(600);
  });
});

describe('modification d’un produit', () => {
  it('ne remet pas à zéro les champs non envoyés', () => {
    expect(modifSchema.parse({ coutFcfa: 200 })).toEqual({ coutFcfa: 200 });
  });
});
