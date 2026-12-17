import { describe, expect, it } from 'vitest';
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
