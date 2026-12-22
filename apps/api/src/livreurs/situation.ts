// Argent de la journée d'un livreur.

export type TypeLivreur = 'ferme' | 'externe';
export type CourseLivreur = {
  statut: 'a_preparer' | 'en_route' | 'livree' | 'annulee';
  modePaiement: string;
  statutPaiement: 'en_attente' | 'paye';
  totalFcfa: number;
  fraisLivraisonFcfa: number;
  encaisseFcfa: number | null;
  payeeALaLivraison?: boolean;
  venteDirecte?: boolean;
};

/**
 * Ce que le livreur doit encaisser pour la ferme à la livraison :
 * - les produits, sauf si c'est déjà payé ou à crédit (grand client) ;
 * - les frais de livraison seulement s'il est livreur de la ferme
 *   (un livreur externe garde ses frais, payés par le client) ;
 * - rien pour une vente du menu « Vente » : la ferme reçoit l'argent elle-même.
 */
export function aEncaisser(c: CourseLivreur, type: TypeLivreur): number {
  if (c.venteDirecte) return 0;
  const dejaPaye = c.statutPaiement === 'paye' && !c.payeeALaLivraison;
  const produits = dejaPaye || c.modePaiement === 'credit' ? 0 : c.totalFcfa;
  return produits + (type === 'ferme' ? c.fraisLivraisonFcfa : 0);
}

export function situationLivreur(courses: CourseLivreur[], versementsFcfa: number[], type: TypeLivreur) {
  const actives = courses.filter((c) => c.statut !== 'annulee');
  const livrees = actives.filter((c) => c.statut === 'livree');
  const encaisseFcfa = livrees.reduce((s, c) => s + (c.encaisseFcfa ?? 0), 0);
  const verseFcfa = versementsFcfa.reduce((a, b) => a + b, 0);
  return {
    courses: actives.length,
    livrees: livrees.length,
    aEncaisserFcfa: actives.reduce((s, c) => s + aEncaisser(c, type), 0),
    encaisseFcfa,
    /** Frais gardés par un livreur externe (payés par les clients). */
    fraisGardesFcfa: type === 'externe' ? livrees.reduce((s, c) => s + c.fraisLivraisonFcfa, 0) : 0,
    verseFcfa,
    resteAVerserFcfa: encaisseFcfa - verseFcfa,
  };
}
