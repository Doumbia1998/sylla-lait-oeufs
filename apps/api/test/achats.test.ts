import { describe, expect, it } from 'vitest';
import { nouvelAchatSchema, totalAchat } from '../src/achats/achats';
import { produitSchema } from '../src/produits/produits';

const lignes = [{ produitId: 1, quantite: 10, prixAchatFcfa: 200 }];

describe('achat à un fournisseur', () => {
  it('calcule le total', () => {
    expect(totalAchat([...lignes, { quantite: 2, prixAchatFcfa: 2400 }])).toBe(6800);
  });
  it('demande un fournisseur, enregistré ou nouveau, mais pas les deux', () => {
    const nouveau = { nom: 'Ferme Diallo', telephone: '76 11 22 33' };
    expect(nouvelAchatSchema.safeParse({ lignes }).success).toBe(false);
    expect(nouvelAchatSchema.safeParse({ fournisseurId: 1, nouveau, lignes }).success).toBe(false);
    expect(nouvelAchatSchema.parse({ nouveau, lignes }).nouveau?.telephone).toBe('76112233');
  });
  it("refuse un produit sans prix d'achat", () => {
    expect(nouvelAchatSchema.safeParse({ fournisseurId: 1, lignes: [{ ...lignes[0], prixAchatFcfa: 0 }] }).success).toBe(false);
  });
});

describe('nouvel article', () => {
  it('accepte une famille « autre » et un article sans prix', () => {
    expect(produitSchema.parse({ categorie: 'autre', nom: 'Beurre', format: '250 g', prixFcfa: null })).toMatchObject({ actif: true, piecesParUnite: 1 });
  });
});
