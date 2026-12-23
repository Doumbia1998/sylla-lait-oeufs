import { describe, expect, it } from 'vitest';
import { codeRecu, idDuRecu, lienWhatsapp, recuEnPdf } from '../src/ventes/recu';
import { fraisPourLaFerme, memeNom, recuParLaFerme } from '../src/ventes/regles';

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
    expect(t).not.toContain('Livraison');
  });
  it('ajoute la livraison au total', () => {
    const v = { id: 12, client: 'Awa', telephone: '76112233', totalFcfa: 600, paye: true, lignes, factureUrl: 'x', quartierLivre: 'Kalaban Coura' };
    const texte = (fraisLivraisonFcfa: number) => new URL(lienWhatsapp({ ...v, fraisLivraisonFcfa })).searchParams.get('text')!.replace(/\s/g, ' ');
    expect(texte(1000)).toContain('Livraison à Kalaban Coura : 1 000 FCFA');
    expect(texte(1000)).toContain('Total : 1 600 FCFA');
    expect(texte(0)).toContain('Livraison à Kalaban Coura : offerte');
    expect(texte(0)).toContain('Total : 600 FCFA');
  });
});

describe('frais de livraison d’une vente', () => {
  const vente = { venteDirecte: true, fraisLivraisonFcfa: 1000, totalFcfa: 5000, modePaiement: 'especes' };
  it('entrent dans la caisse avec les produits, sauf avec un livreur externe', () => {
    expect(recuParLaFerme(vente, null)).toBe(6000);
    expect(recuParLaFerme(vente, 'ferme')).toBe(6000);
    expect(recuParLaFerme(vente, 'externe')).toBe(5000);
  });
  it('sont seuls reçus quand un grand client met les produits sur son compte', () => {
    expect(recuParLaFerme({ ...vente, modePaiement: 'credit' }, 'ferme')).toBe(1000);
    expect(recuParLaFerme({ ...vente, modePaiement: 'credit' }, 'externe')).toBe(0);
  });
  it('ne changent rien pour une commande du site', () => {
    expect(fraisPourLaFerme({ ...vente, venteDirecte: false }, 'ferme')).toBe(0);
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
