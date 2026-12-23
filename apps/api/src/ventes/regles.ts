// Règles de la vente sur place (menu « Vente »), sans base de données : faciles à tester.

/**
 * Téléphone de la fiche commune « Client divers », pour les acheteurs qui ne laissent pas de numéro.
 * Vide : aucun vrai client ne peut l'avoir (un numéro a toujours 8 chiffres).
 */
export const TELEPHONE_DIVERS = '';
export const NOM_DIVERS = 'Client divers';

/** Additionne les lignes d'un même produit. */
export function regrouper<T extends { produitId: number; quantite: number }>(lignes: T[]): T[] {
  const m = new Map<number, T>();
  for (const l of lignes) {
    const x = m.get(l.produitId);
    m.set(l.produitId, x ? { ...x, quantite: x.quantite + l.quantite } : { ...l });
  }
  return [...m.values()];
}

/** Message pour le vendeur quand il vend plus que le stock. null si tout est disponible. */
export function messageStockVente(demandes: { produitId: number; quantite: number; nom: string }[], dispo: Map<number, number>): string | null {
  const manques = demandes
    .map((d) => ({ ...d, reste: dispo.get(d.produitId) ?? 0 }))
    .filter((d) => d.quantite > d.reste)
    .map((d) => (d.reste === 0 ? `« ${d.nom} » est épuisé` : `il reste seulement ${d.reste} « ${d.nom} »`));
  if (!manques.length) return null;
  return `Stock insuffisant : ${manques.join(' ; ')}. Si vous avez reçu des produits, ajoutez-les d'abord dans « Stock et lots ».`;
}

/**
 * Frais de livraison d'une vente sur place reçus par la ferme avec le paiement.
 * Un livreur externe garde ses frais. Pour une commande, c'est le livreur qui encaisse (voir livreurs/situation).
 */
export function fraisPourLaFerme(c: { venteDirecte: boolean; fraisLivraisonFcfa: number }, typeLivreur: 'ferme' | 'externe' | null | undefined): number {
  return c.venteDirecte && typeLivreur !== 'externe' ? c.fraisLivraisonFcfa : 0;
}

/**
 * Argent entré à la ferme pour une commande ou une vente payée sans passer par un livreur.
 * Vente sur le compte d'un grand client : seuls les frais de livraison sont payés tout de suite.
 */
export function recuParLaFerme(c: { venteDirecte: boolean; fraisLivraisonFcfa: number; totalFcfa: number; modePaiement: string }, typeLivreur: 'ferme' | 'externe' | null | undefined): number {
  return (c.modePaiement === 'credit' ? 0 : c.totalFcfa) + fraisPourLaFerme(c, typeLivreur);
}

/** Un client qui paie plus tard doit pouvoir être retrouvé : nom et numéro obligatoires. */
export function erreurClientDivers(c: { nom?: string; telephone?: string }, plusTard: boolean): string | null {
  if (plusTard && (!c.nom || !c.telephone)) return 'Pour payer plus tard, le nom et le numéro du client sont obligatoires.';
  if (c.telephone && !c.nom) return 'Mettez aussi le nom du client.';
  return null;
}

/** Même nom, sans tenir compte des majuscules, des accents et des espaces. */
export function memeNom(a: string, b: string) {
  const simple = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  return simple(a) === simple(b);
}
