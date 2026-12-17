import { describe, expect, it } from 'vitest';
import { hacherMotDePasse, verifierMotDePasse } from '../src/auth/auth';
import { messageNouvelleCommande } from '../src/commandes/commandes';
import { nouvelUtilisateurSchema } from '../src/utilisateurs/utilisateurs';

describe('mots de passe', () => {
  it('vérifie le bon mot de passe et refuse un mauvais', async () => {
    const h = await hacherMotDePasse('lait-frais-2026');
    expect(h.startsWith('scrypt$')).toBe(true);
    expect(await verifierMotDePasse('lait-frais-2026', h)).toBe(true);
    expect(await verifierMotDePasse('lait-frais-2027', h)).toBe(false);
  });
  it('donne un hachage différent à chaque fois', async () => {
    expect(await hacherMotDePasse('abcdefgh')).not.toBe(await hacherMotDePasse('abcdefgh'));
  });
});

describe('utilisateurs', () => {
  const base = { nom: 'Awa', motDePasse: 'motdepasse1' };
  it("met l'identifiant en minuscules et donne le rôle employé par défaut", () => {
    expect(nouvelUtilisateurSchema.parse({ ...base, identifiant: ' Awa.Diarra ' })).toMatchObject({
      identifiant: 'awa.diarra',
      role: 'employe',
    });
  });
  it("refuse l'identifiant réservé au compte principal", () => {
    expect(nouvelUtilisateurSchema.safeParse({ ...base, identifiant: 'Admin' }).success).toBe(false);
  });
  it('refuse un mot de passe trop court', () => {
    expect(nouvelUtilisateurSchema.safeParse({ ...base, identifiant: 'awa', motDePasse: '123' }).success).toBe(false);
  });
});

describe('notification de commande', () => {
  it('dit qui a commandé, quoi et combien', () => {
    const n = messageNouvelleCommande(
      12,
      {
        client: { nom: 'Aminata Traoré', telephone: '76112233', quartier: 'Kalaban Coura' },
        lignes: [],
        modePaiement: 'wave',
      },
      ['2 × Lait frais Bouteille 500 ml', '1 × Fenê sucré 500 ml'],
      1550,
    );
    expect(n.titre).toBe('Nouvelle commande n° 12');
    expect(n.corps).toBe('Aminata Traoré (Kalaban Coura) · 2 × Lait frais Bouteille 500 ml, 1 × Fenê sucré 500 ml · 1 550 FCFA');
    expect(n.url).toBe('/gestion/commandes');
  });
});
