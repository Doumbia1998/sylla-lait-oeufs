// La caisse : tout l'argent qui entre dans la ferme et tout ce qui en sort, sur une période.
// Entrées : règlements des clients, ventes payées directement à la ferme, versements des livreurs.
// Sorties : paiements aux fournisseurs, dépenses.
// Investissements : l'apport du bailleur entre, le remboursement sort (sauf opération « hors caisse »).

import { Cellule, Rapport, somme } from '../rapports/document';

export type Sens = 'entree' | 'sortie';
export type Mouvement = {
  jour: string;
  sens: Sens;
  /** Regroupement : « Règlements des clients », « Dépenses · Charbon »… */
  categorie: string;
  libelle: string;
  mode: string;
  montantFcfa: number;
};

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export const moisTexte = (jour: string) => `${MOIS[Number(jour.slice(5, 7)) - 1]} ${jour.slice(0, 4)}`;

/** Nombre de jours de du à au (inclus). */
const nbJours = (du: string, au: string) => Math.round((Date.parse(`${au}T12:00:00Z`) - Date.parse(`${du}T12:00:00Z`)) / 86400_000) + 1;

/** Ordre d'affichage : par jour, les entrées avant les sorties. */
export function trierMouvements(l: Mouvement[]) {
  return [...l].sort((a, b) => a.jour.localeCompare(b.jour) || (a.sens === b.sens ? 0 : a.sens === 'entree' ? -1 : 1));
}

/**
 * Rapport de caisse.
 * soldeAvantFcfa : ce qui restait dans la caisse avant le premier jour (entrées - sorties depuis le début).
 */
export function rapportCaisse(mouvements: Mouvement[], soldeAvantFcfa: number, du: string, au: string): Rapport {
  const l = trierMouvements(mouvements);
  const entrees = l.filter((m) => m.sens === 'entree');
  const sorties = l.filter((m) => m.sens === 'sortie');
  const totalEntrees = somme(entrees, (m) => m.montantFcfa);
  const totalSorties = somme(sorties, (m) => m.montantFcfa);
  const resultat = totalEntrees - totalSorties;
  const soldeFin = soldeAvantFcfa + resultat;
  // L'argent du bailleur (apport ou remboursement) passe par la caisse mais n'est ni un gain ni une perte :
  // il compte dans le solde, pas dans le résultat de l'activité.
  const bailleur = somme(l.filter((m) => m.categorie === CATEGORIES.apports), (m) => m.montantFcfa) - somme(l.filter((m) => m.categorie === CATEGORIES.remboursements), (m) => m.montantFcfa);
  const activite = resultat - bailleur;
  const parCategorie = (liste: Mouvement[]) => {
    const t = new Map<string, number>();
    for (const m of liste) t.set(m.categorie, (t.get(m.categorie) ?? 0) + m.montantFcfa);
    return t;
  };
  const catE = parCategorie(entrees);
  const catS = parCategorie(sorties);
  const total = (m: Map<string, number>, debut: string) => somme([...m.entries()].filter(([c]) => c.startsWith(debut)), ([, v]) => v);

  // Plus de deux mois : un résumé par mois, sinon par jour.
  const parMois = nbJours(du, au) > 62;
  const cle = (j: string) => (parMois ? j.slice(0, 7) : j);
  const periodes = [...new Set(l.map((m) => cle(m.jour)))].sort();
  let solde = soldeAvantFcfa;
  const lignesPeriode: Cellule[][] = periodes.map((p) => {
    const ms = l.filter((m) => cle(m.jour) === p);
    const e = somme(ms.filter((m) => m.sens === 'entree'), (m) => m.montantFcfa);
    const s = somme(ms.filter((m) => m.sens === 'sortie'), (m) => m.montantFcfa);
    solde += e - s;
    return [parMois ? moisTexte(`${p}-01`) : p, e, s, e - s, solde];
  });

  const modes = new Map<string, [number, number]>();
  for (const m of l) {
    const v = modes.get(m.mode) ?? [0, 0];
    v[m.sens === 'entree' ? 0 : 1] += m.montantFcfa;
    modes.set(m.mode, v);
  }

  solde = soldeAvantFcfa;
  const journal: Cellule[][] = l.map((m) => {
    solde += m.sens === 'entree' ? m.montantFcfa : -m.montantFcfa;
    return [m.jour, m.libelle, m.mode, m.sens === 'entree' ? m.montantFcfa : null, m.sens === 'sortie' ? m.montantFcfa : null, solde];
  });

  return {
    titre: 'Caisse',
    du,
    au,
    resume: [
      { libelle: activite >= 0 ? 'Résultat : bénéfice de caisse' : 'Résultat : la caisse a perdu', valeur: activite, type: 'fcfa', accent: activite >= 0 ? 'vert' : 'rouge' },
      { libelle: 'Encaissé (entrées)', valeur: totalEntrees, type: 'fcfa', accent: 'vert' },
      { libelle: 'Décaissé (sorties)', valeur: totalSorties, type: 'fcfa', accent: 'rouge' },
      { libelle: 'Règlements des clients', valeur: catE.get(CATEGORIES.reglements) ?? 0, type: 'fcfa' },
      { libelle: 'Ventes payées à la ferme', valeur: catE.get(CATEGORIES.ventes) ?? 0, type: 'fcfa' },
      { libelle: 'Versements des livreurs', valeur: catE.get(CATEGORIES.livreurs) ?? 0, type: 'fcfa' },
      { libelle: 'Paiements des fournisseurs', valeur: catS.get(CATEGORIES.fournisseurs) ?? 0, type: 'fcfa' },
      { libelle: 'Dépenses', valeur: total(catS, CATEGORIES.depenses), type: 'fcfa' },
      ...(catE.has(CATEGORIES.apports) ? [{ libelle: 'Apports du bailleur', valeur: catE.get(CATEGORIES.apports)!, type: 'fcfa' as const }] : []),
      ...(catS.has(CATEGORIES.remboursements) ? [{ libelle: 'Remboursements au bailleur', valeur: catS.get(CATEGORIES.remboursements)!, type: 'fcfa' as const }] : []),
      { libelle: 'Solde de la caisse au début', valeur: soldeAvantFcfa, type: 'fcfa' },
      { libelle: 'Solde de la caisse à la fin', valeur: soldeFin, type: 'fcfa', accent: soldeFin < 0 ? 'rouge' : undefined },
    ],
    sections: [
      {
        titre: parMois ? 'Caisse par mois' : 'Caisse par jour',
        colonnes: [
          { titre: parMois ? 'Mois' : 'Date', type: parMois ? 'texte' : 'date' },
          { titre: 'Entrées', type: 'fcfa' },
          { titre: 'Sorties', type: 'fcfa' },
          { titre: 'Résultat', type: 'fcfa' },
          { titre: 'Solde de caisse', type: 'fcfa' },
        ],
        lignes: lignesPeriode,
        total: ['Total', totalEntrees, totalSorties, resultat, soldeFin],
        vide: 'Aucun mouvement de caisse sur cette période.',
      },
      {
        titre: 'Ce qui est entré',
        colonnes: [
          { titre: 'Origine', type: 'texte' },
          { titre: 'Montant', type: 'fcfa' },
        ],
        lignes: [...catE.entries()].sort((a, b) => b[1] - a[1]),
        total: ['Total des entrées', totalEntrees],
        vide: 'Rien n’est entré dans la caisse sur cette période.',
      },
      {
        titre: 'Ce qui est sorti',
        colonnes: [
          { titre: 'Pour quoi', type: 'texte' },
          { titre: 'Montant', type: 'fcfa' },
        ],
        lignes: [...catS.entries()].sort((a, b) => b[1] - a[1]),
        total: ['Total des sorties', totalSorties],
        vide: 'Rien n’est sorti de la caisse sur cette période.',
      },
      {
        titre: 'Par mode de paiement',
        colonnes: [
          { titre: 'Mode', type: 'texte' },
          { titre: 'Entré', type: 'fcfa' },
          { titre: 'Sorti', type: 'fcfa' },
          { titre: 'Différence', type: 'fcfa' },
        ],
        lignes: [...modes.entries()].sort((a, b) => b[1][0] + b[1][1] - (a[1][0] + a[1][1])).map(([m, [e, s]]) => [m, e, s, e - s]),
        total: ['Total', totalEntrees, totalSorties, resultat],
        vide: 'Aucun paiement.',
      },
      {
        titre: 'Journal de caisse (chaque opération)',
        colonnes: [
          { titre: 'Date', type: 'date' },
          { titre: 'Opération', type: 'texte' },
          { titre: 'Mode', type: 'texte' },
          { titre: 'Entrée', type: 'fcfa' },
          { titre: 'Sortie', type: 'fcfa' },
          { titre: 'Solde', type: 'fcfa' },
        ],
        lignes: journal,
        total: ['Total', '', '', totalEntrees, totalSorties, soldeFin],
        vide: 'Aucune opération sur cette période.',
      },
    ],
    note:
      "Entrées : règlements des clients, ventes payées directement à la ferme (mobile money, espèces) et argent remis par les livreurs. " +
      "Sorties : paiements aux fournisseurs et dépenses. L'argent du bailleur (apports et remboursements, menu Investissements) entre et sort aussi de la caisse : il compte dans le solde, mais pas dans le résultat (ce n'est ni un gain ni une perte). L'argent encore chez un livreur n'entre dans la caisse que le jour où il le remet. " +
      'Le solde de la caisse part de zéro au premier enregistrement du logiciel.',
  };
}

/** Libellés des catégories (les dépenses ajoutent « · Charbon », « · Salaires »…). */
export const CATEGORIES = {
  reglements: 'Règlements des clients',
  ventes: 'Ventes payées à la ferme',
  livreurs: 'Versements des livreurs',
  fournisseurs: 'Paiements des fournisseurs',
  depenses: 'Dépenses',
  apports: 'Apports du bailleur',
  remboursements: 'Remboursements au bailleur',
} as const;
