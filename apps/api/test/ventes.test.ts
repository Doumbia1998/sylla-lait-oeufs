import { describe, expect, it } from 'vitest';
import { jourPaiement } from '../src/commandes/jour-effectif';
import { nouveauGrandClientSchema } from '../src/grands-clients/grands-clients';
import { erreurClientDivers, messageStockVente, regrouper } from '../src/ventes/regles';
import { nouvelleVenteSchema } from '../src/ventes/ventes';

const ligne = { produitId: 1, quantite: 2 };

describe('vente : client divers', () => {
  it('accepte une vente payée sans nom ni numéro', () => {
    const v = nouvelleVenteSchema.parse({ divers: { nom: ' ', telephone: '' }, lignes: [ligne], paiement: 'especes' });
    expect(v.divers).toEqual({ nom: undefined, telephone: undefined });
    expect(erreurClientDivers(v.divers, false)).toBeNull();
  });
  it('nettoie le numéro et refuse un numéro incomplet', () => {
    expect(nouvelleVenteSchema.parse({ divers: { nom: 'Awa', telephone: '+223 76 11 22 33' }, lignes: [ligne], paiement: 'wave' }).divers.telephone).toBe('76112233');
    expect(nouvelleVenteSchema.safeParse({ divers: { nom: 'Awa', telephone: '7611' }, lignes: [ligne], paiement: 'wave' }).success).toBe(false);
  });
  it('demande le nom et le numéro pour payer plus tard', () => {
    expect(erreurClientDivers({ nom: 'Awa' }, true)).toContain('obligatoires');
    expect(erreurClientDivers({ nom: 'Awa', telephone: '76112233' }, true)).toBeNull();
    expect(erreurClientDivers({ telephone: '76112233' }, false)).toContain('nom');
  });
});

describe('vente : produits', () => {
  it('additionne un produit mis deux fois', () => {
    expect(regrouper([ligne, { produitId: 2, quantite: 1 }, { produitId: 1, quantite: 3 }])).toEqual([
      { produitId: 1, quantite: 5 },
      { produitId: 2, quantite: 1 },
    ]);
  });
  it('refuse de vendre plus que le stock', () => {
    const d = [{ produitId: 1, quantite: 5, nom: 'Lait' }];
    expect(messageStockVente(d, new Map([[1, 5]]))).toBeNull();
    expect(messageStockVente(d, new Map([[1, 3]]))).toContain('il reste seulement 3');
    expect(messageStockVente(d, new Map())).toContain('épuisé');
  });
});

describe('vente payée plus tard', () => {
  const c = { livreeLe: new Date('2026-12-20T10:00:00Z'), dateLivraison: '2026-12-20' };
  it("entre dans la caisse le jour du paiement, sinon le jour de la vente", () => {
    expect(jourPaiement({ ...c, payeLe: '2026-12-22' }, 'Africa/Bamako')).toBe('2026-12-22');
    expect(jourPaiement({ ...c, payeLe: null }, 'Africa/Bamako')).toBe('2026-12-20');
  });
});

describe('création d’un grand client', () => {
  const base = { nom: 'Boutique Kalaban', telephone: '76112233' };
  it("n'exige plus l'identifiant ni le mot de passe", () => {
    expect(nouveauGrandClientSchema.safeParse(base).success).toBe(true);
  });
  it('veut les deux ensemble quand on ouvre le portail', () => {
    expect(nouveauGrandClientSchema.safeParse({ ...base, identifiant: 'boutique' }).success).toBe(false);
    expect(nouveauGrandClientSchema.safeParse({ ...base, identifiant: 'boutique', motDePasse: 'motdepasse1' }).success).toBe(true);
  });
});
