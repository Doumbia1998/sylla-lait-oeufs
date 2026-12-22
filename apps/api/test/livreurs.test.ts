import { describe, expect, it } from 'vitest';
import { fraisDeLivraison } from '../src/commandes/commandes';
import { aEncaisser, CourseLivreur, situationLivreur } from '../src/livreurs/situation';

const course = (c: Partial<CourseLivreur>): CourseLivreur => ({
  statut: 'livree',
  modePaiement: 'especes',
  statutPaiement: 'en_attente',
  totalFcfa: 1000,
  fraisLivraisonFcfa: 300,
  encaisseFcfa: null,
  ...c,
});

describe('livreurs', () => {
  it('le livreur de la ferme encaisse produits et frais', () => {
    expect(aEncaisser(course({}), 'ferme')).toBe(1300);
  });
  it('le livreur externe garde les frais, il encaisse seulement les produits', () => {
    expect(aEncaisser(course({}), 'externe')).toBe(1000);
  });
  it("rien à encaisser pour les produits déjà payés ou à crédit", () => {
    expect(aEncaisser(course({ statutPaiement: 'paye' }), 'ferme')).toBe(300);
    expect(aEncaisser(course({ modePaiement: 'credit', fraisLivraisonFcfa: 0 }), 'ferme')).toBe(0);
  });
  it('fait la situation de la journée', () => {
    const s = situationLivreur(
      [
        course({ encaisseFcfa: 1300 }),
        course({ statut: 'en_route' }),
        course({ statut: 'annulee' }),
      ],
      [1000],
      'ferme',
    );
    expect(s).toMatchObject({ courses: 2, livrees: 1, aEncaisserFcfa: 2600, encaisseFcfa: 1300, verseFcfa: 1000, resteAVerserFcfa: 300 });
  });
});

describe('après la livraison', () => {
  it("garde le montant à encaisser quand le client a payé au livreur", () => {
    expect(aEncaisser(course({ statutPaiement: 'paye', payeeALaLivraison: true, encaisseFcfa: 1300 }), 'ferme')).toBe(1300);
  });
});

describe('frais de livraison des grands clients', () => {
  it('paie les frais du quartier sous le seuil, rien à partir du seuil', () => {
    expect(fraisDeLivraison(500, 10, 20)).toBe(500);
    expect(fraisDeLivraison(500, 20, 20)).toBe(0);
    expect(fraisDeLivraison(500, 50, null)).toBe(500);
    expect(fraisDeLivraison(500, 50, undefined)).toBe(500);
  });
});

import { memeNom } from '../src/livreurs/livreurs';
describe('relier un compte livreur', () => {
  it('reconnaît le même nom malgré accents, majuscules et espaces', () => {
    expect(memeNom('Seydou  Konaté', 'seydou konate')).toBe(true);
    expect(memeNom('Moussa', 'Moussa Traoré')).toBe(false);
  });
  it("n'a rien à encaisser sur une vente du menu « Vente »", () => {
    expect(aEncaisser(course({ venteDirecte: true }), 'ferme')).toBe(0);
  });
});
