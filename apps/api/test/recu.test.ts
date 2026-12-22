import { describe, expect, it } from 'vitest';
import { codeRecu, idDuRecu, lienWhatsapp, recuEnPdf } from '../src/ventes/recu';
import { memeNom } from '../src/ventes/regles';

const lignes = [{ nom: 'Lait frais Bouteille 500 ml', quantite: 2, prixUnitaireFcfa: 300 }];

describe('lien de la facture', () => {
  it('redonne la vente avec le bon code', () => {
    expect(idDuRecu(codeRecu(12, 'secret'), 'secret')).toBe(12);
  });
  it("refuse un code deviné ou pris sur une autre vente", () => {
    expect(idDuRecu('12', 'secret')).toBeNull();
    expect(idDuRecu(codeRecu(12, 'secret').replace('12-', '13-'), 'secret')).toBeNull();
    expect(idDuRecu(codeRecu(12, 'autre'), 'secret')).toBeNull();
  });
});

describe('message WhatsApp', () => {
  it('part au numéro du client avec le détail, le total et le lien', () => {
    const u = new URL(lienWhatsapp({ id: 12, client: 'Doumbia', telephone: '+22376112233', totalFcfa: 600, paye: true, livreur: 'Moussa', lignes, factureUrl: 'https://syllaferme.com/api/recu/x' }));
    expect(u.pathname).toBe('/22376112233');
    const t = u.searchParams.get('text')!;
    expect(t).toContain('Bonjour Doumbia');
    expect(t).toContain('2 × Lait frais Bouteille 500 ml');
    expect(t).toContain('(payé)');
    expect(t).toContain('Livreur : Moussa');
    expect(t).toContain('https://syllaferme.com/api/recu/x');
  });
});

describe('petite facture', () => {
  it('fait un PDF d’une seule page, même avec beaucoup de produits', async () => {
    const pdf = await recuEnPdf({ id: 1, date: new Date(), client: 'Awa', telephone: '', totalFcfa: 600, paiement: 'especes', lignes: Array(60).fill(lignes[0]) });
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
    expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(1);
  });
  it('compare les noms sans accents ni majuscules', () => {
    expect(memeNom(' Fatou  KEITA', 'Fatou Keïta')).toBe(true);
    expect(memeNom('Doumbia', 'clients divers')).toBe(false);
  });
});
