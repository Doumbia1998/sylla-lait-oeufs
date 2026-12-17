// Calcul des impayés.

export type CommandeCredit = { id: number; clientId: number; date: string; montantFcfa: number };

/**
 * Grands clients : les règlements paient d'abord les commandes les plus anciennes.
 * Renvoie, pour chaque commande à crédit, ce qu'il reste à payer (> 0 seulement).
 */
export function resteParCommande(commandes: CommandeCredit[], regleParClient: Map<number, number>) {
  const reste = new Map(regleParClient);
  const tri = [...commandes].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  const res: (CommandeCredit & { resteFcfa: number })[] = [];
  for (const c of tri) {
    const dispo = reste.get(c.clientId) ?? 0;
    const paye = Math.min(dispo, c.montantFcfa);
    reste.set(c.clientId, dispo - paye);
    if (c.montantFcfa - paye > 0) res.push({ ...c, resteFcfa: c.montantFcfa - paye });
  }
  return res;
}

/**
 * Commande du site livrée mais pas encore payée.
 * L'argent reçu par le livreur couvre d'abord les frais de livraison, puis les produits.
 */
export function resteCommandeSite(c: { totalFcfa: number; fraisLivraisonFcfa: number; encaisseFcfa: number | null }) {
  const pourProduits = Math.max(0, (c.encaisseFcfa ?? 0) - c.fraisLivraisonFcfa);
  return Math.max(0, c.totalFcfa - pourProduits);
}

/** Impayés de la date du jour, du mois et de l'année de `jour`, et total. */
export function totauxImpayes(items: { date: string; montantFcfa: number }[], jour: string) {
  const t = { global: 0, jour: 0, mois: 0, annee: 0 };
  for (const i of items) {
    t.global += i.montantFcfa;
    if (i.date === jour) t.jour += i.montantFcfa;
    if (i.date.slice(0, 7) === jour.slice(0, 7)) t.mois += i.montantFcfa;
    if (i.date.slice(0, 4) === jour.slice(0, 4)) t.annee += i.montantFcfa;
  }
  return t;
}
