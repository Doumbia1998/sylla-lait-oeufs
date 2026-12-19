// Règles de calcul des corrections (bouton « Modifier »), sans base de données : faciles à tester.

/**
 * Nouvelle quantité restante d'un lot quand on corrige sa quantité de départ.
 * Ce qui a déjà été vendu ou perdu reste sorti : la différence s'ajoute (ou se retire) du restant.
 * Renvoie null si la nouvelle quantité est plus petite que ce qui est déjà sorti du lot.
 */
export function restantApresCorrection(initiale: number, restante: number, nouvelleInitiale: number): number | null {
  const nouveauRestant = restante + (nouvelleInitiale - initiale);
  return nouveauRestant < 0 ? null : nouveauRestant;
}

/** Unités retirées d'un lot par une perte déclarée en pièces (30 œufs = 1 plateau). */
export function unitesPerdues(pieces: number, piecesParUnite: number): number {
  return Math.ceil(pieces / Math.max(1, piecesParUnite));
}

/**
 * Restant d'un lot après la correction d'une perte : on rend les unités de l'ancienne perte
 * puis on retire celles de la nouvelle, sans sortir de [0, quantité de départ].
 */
export function restantApresPerte(lot: { quantiteInitiale: number; quantiteRestante: number }, anciennes: number, nouvelles: number, piecesParUnite: number) {
  const r = lot.quantiteRestante + unitesPerdues(anciennes, piecesParUnite) - unitesPerdues(nouvelles, piecesParUnite);
  return Math.min(lot.quantiteInitiale, Math.max(0, r));
}

/** Coût d'une perte corrigée : on garde le coût unitaire d'origine (le coût du produit a pu changer depuis). */
export function coutPerteCorrige(ancienCout: number, ancienneQuantite: number, nouvelleQuantite: number): number {
  if (ancienneQuantite <= 0) return 0;
  return Math.round((ancienCout * nouvelleQuantite) / ancienneQuantite);
}

/** Total d'une commande (sans les frais de livraison, comme à la création). */
export function totalLignes(lignes: { quantite: number; prixUnitaireFcfa: number }[]): number {
  return lignes.reduce((s, l) => s + l.quantite * l.prixUnitaireFcfa, 0);
}

/** Vrai si les remboursements dépassent les apports (la ferme rendrait plus qu'elle n'a reçu). */
export function rembourseTropApres(mouvements: { id: number; type: 'apport' | 'remboursement'; montantFcfa: number }[], id: number, nouveauMontant: number): boolean {
  let apporte = 0;
  let rembourse = 0;
  for (const m of mouvements) {
    const montant = m.id === id ? nouveauMontant : m.montantFcfa;
    if (m.type === 'apport') apporte += montant;
    else rembourse += montant;
  }
  return rembourse > apporte;
}
