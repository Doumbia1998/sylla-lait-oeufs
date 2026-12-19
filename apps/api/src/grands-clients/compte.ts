// Calcul de la situation d'un compte client (créance), sans base de données : facile à tester.

export type Echeance = 'jour' | 'semaine' | 'mois';
export const JOURS_ECHEANCE: Record<Echeance, number> = { jour: 1, semaine: 7, mois: 30 };

export type MouvementCommande = { id: number; date: string; totalFcfa: number };
export type MouvementReglement = { id: number; date: string; montantFcfa: number };

export type Situation = {
  totalCommandesFcfa: number;
  totalReglementsFcfa: number;
  /** Ce que le client doit encore (négatif = avance). */
  soldeFcfa: number;
  /** Date de la plus ancienne commande pas encore couverte par les règlements. */
  plusAncienImpaye: string | null;
  /** Date limite pour régler cette commande, selon l'échéance convenue. */
  dateLimite: string | null;
  enRetard: boolean;
  /** Crédit encore disponible (null = pas de plafond). */
  creditDisponibleFcfa: number | null;
};

function ajouterJours(jour: string, n: number) {
  const d = new Date(`${jour}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Les règlements paient d'abord les commandes les plus anciennes.
 * La première commande pas entièrement payée donne la date limite.
 */
export function situationCompte(
  commandes: MouvementCommande[],
  reglements: MouvementReglement[],
  echeance: Echeance | null,
  plafondFcfa: number | null,
  aujourdhui: string,
): Situation {
  const totalCommandesFcfa = commandes.reduce((s, c) => s + c.totalFcfa, 0);
  const totalReglementsFcfa = reglements.reduce((s, r) => s + r.montantFcfa, 0);
  const soldeFcfa = totalCommandesFcfa - totalReglementsFcfa;

  let reste = totalReglementsFcfa;
  let plusAncienImpaye: string | null = null;
  for (const c of [...commandes].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)) {
    if (reste >= c.totalFcfa) {
      reste -= c.totalFcfa;
      continue;
    }
    plusAncienImpaye = c.date;
    break;
  }
  const dateLimite = plusAncienImpaye ? ajouterJours(plusAncienImpaye, JOURS_ECHEANCE[echeance ?? 'semaine']) : null;
  return {
    totalCommandesFcfa,
    totalReglementsFcfa,
    soldeFcfa,
    plusAncienImpaye,
    dateLimite,
    enRetard: dateLimite !== null && aujourdhui > dateLimite,
    creditDisponibleFcfa: plafondFcfa == null ? null : plafondFcfa - Math.max(0, soldeFcfa),
  };
}

export type LigneReleve = {
  date: string;
  id: number;
  type: 'commande' | 'reglement';
  libelle: string;
  debitFcfa: number;
  creditFcfa: number;
  soldeFcfa: number;
};

/** Relevé de compte : commandes (ce que le client doit) et règlements, avec le solde après chaque ligne. */
export function releve(
  commandes: (MouvementCommande & { libelle: string })[],
  reglements: (MouvementReglement & { libelle: string })[],
): LigneReleve[] {
  const lignes = [
    ...commandes.map((c) => ({ date: c.date, ordre: 0, id: c.id, type: 'commande' as const, libelle: c.libelle, debitFcfa: c.totalFcfa, creditFcfa: 0 })),
    ...reglements.map((r) => ({ date: r.date, ordre: 1, id: r.id, type: 'reglement' as const, libelle: r.libelle, debitFcfa: 0, creditFcfa: r.montantFcfa })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.ordre - b.ordre || a.id - b.id);
  let solde = 0;
  return lignes.map(({ date, id, type, libelle, debitFcfa, creditFcfa }) => {
    solde += debitFcfa - creditFcfa;
    return { date, id, type, libelle, debitFcfa, creditFcfa, soldeFcfa: solde };
  });
}
