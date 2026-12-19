import { describe, expect, it } from 'vitest';
import { TYPES_MODIFICATION, validerModification } from '../src/modifications/modifications';
import { coutPerteCorrige, rembourseTropApres, restantApresCorrection, restantApresPerte, totalLignes } from '../src/modifications/regles';

describe('bouton Modifier : règles', () => {
  it('lot : la correction de la quantité garde ce qui est déjà vendu', () => {
    expect(restantApresCorrection(20, 12, 25)).toBe(17);
    expect(restantApresCorrection(20, 12, 8)).toBe(0);
    expect(restantApresCorrection(20, 12, 7)).toBeNull();
  });

  it('perte : rend les anciennes unités au lot puis retire les nouvelles', () => {
    // 30 œufs par plateau : 14 œufs = 1 plateau, 45 œufs = 2 plateaux.
    expect(restantApresPerte({ quantiteInitiale: 10, quantiteRestante: 9 }, 14, 45, 30)).toBe(8);
    expect(restantApresPerte({ quantiteInitiale: 10, quantiteRestante: 9 }, 14, 0, 30)).toBe(10);
    expect(restantApresPerte({ quantiteInitiale: 10, quantiteRestante: 1 }, 1, 400, 1)).toBe(0);
    expect(coutPerteCorrige(1400, 14, 7)).toBe(700);
  });

  it('commande : total recalculé', () => {
    expect(totalLignes([{ quantite: 2, prixUnitaireFcfa: 750 }, { quantite: 1, prixUnitaireFcfa: 3000 }])).toBe(4500);
  });

  it('investissement : un remboursement ne dépasse pas les apports', () => {
    const l = [
      { id: 1, type: 'apport' as const, montantFcfa: 600_000 },
      { id: 2, type: 'remboursement' as const, montantFcfa: 200_000 },
    ];
    expect(rembourseTropApres(l, 1, 150_000)).toBe(true);
    expect(rembourseTropApres(l, 1, 200_000)).toBe(false);
    expect(rembourseTropApres(l, 2, 700_000)).toBe(true);
  });

  it('valide les champs de chaque type', () => {
    expect(TYPES_MODIFICATION).toContain('investissement');
    expect(TYPES_MODIFICATION).not.toContain('facture');
    expect(validerModification('investissement', { montantFcfa: 500_000, projet: '' })).toEqual({ montantFcfa: 500_000, projet: null });
    expect(validerModification('fournisseur', { telephone: '76 01 00 09' })).toEqual({ telephone: '76010009' });
    expect(() => validerModification('depense', { montantFcfa: 0 })).toThrow(/Montant|positif/);
    expect(() => validerModification('client', { telephone: '123' })).toThrow(/8 chiffres/);
    expect(() => validerModification('utilisateur', { identifiant: 'admin' })).toThrow(/réservé/);
  });
});
