// Investissements : le bailleur finance les projets de la ferme.
// Tout l'argent apporté lui est dû et lui est rendu petit à petit, sans intérêts :
// reste dû = total apporté - total remboursé.

import { Cellule, Rapport, somme, taux } from '../rapports/document';

export type MouvementInvestissement = {
  id?: number;
  bailleur: string;
  type: 'apport' | 'remboursement';
  jour: string;
  montantFcfa: number;
  mode: string;
  projet: string | null;
  dansCaisse: boolean;
  note?: string | null;
};

export type Situation = { apporteFcfa: number; rembourseFcfa: number; resteFcfa: number; pourcentRembourse: number };

export function situation(l: Pick<MouvementInvestissement, 'type' | 'montantFcfa'>[]): Situation {
  const apporteFcfa = somme(l.filter((m) => m.type === 'apport'), (m) => m.montantFcfa);
  const rembourseFcfa = somme(l.filter((m) => m.type === 'remboursement'), (m) => m.montantFcfa);
  return { apporteFcfa, rembourseFcfa, resteFcfa: apporteFcfa - rembourseFcfa, pourcentRembourse: taux(rembourseFcfa, apporteFcfa) };
}

const trier = (l: MouvementInvestissement[]) => [...l].sort((a, b) => a.jour.localeCompare(b.jour) || (a.id ?? 0) - (b.id ?? 0));

/**
 * Rapport des investissements sur une période.
 * tous : tous les mouvements jusqu'à la fin de la période (pour le reste dû au début et à la fin).
 */
export function rapportInvestissements(tous: MouvementInvestissement[], du: string, au: string): Rapport {
  const l = trier(tous.filter((m) => m.jour <= au));
  const avant = l.filter((m) => m.jour < du);
  const periode = l.filter((m) => m.jour >= du);
  const sAvant = situation(avant);
  const sFin = situation(l);
  const sPeriode = situation(periode);

  const bailleurs = [...new Set(l.map((m) => m.bailleur))].sort((a, b) => a.localeCompare(b, 'fr'));
  const parBailleur: Cellule[][] = bailleurs.map((b) => {
    const s = situation(l.filter((m) => m.bailleur === b));
    return [b, s.apporteFcfa, s.rembourseFcfa, s.resteFcfa, s.pourcentRembourse];
  });

  const projets = new Map<string, number>();
  for (const m of l.filter((x) => x.type === 'apport')) {
    const p = m.projet?.trim() || 'Sans projet précisé';
    projets.set(p, (projets.get(p) ?? 0) + m.montantFcfa);
  }

  let reste = sAvant.resteFcfa;
  const journal: Cellule[][] = periode.map((m) => {
    reste += m.type === 'apport' ? m.montantFcfa : -m.montantFcfa;
    const detail = [m.type === 'apport' ? 'Apport' : 'Remboursement', m.projet, m.dansCaisse ? null : 'hors caisse', m.note].filter(Boolean).join(' · ');
    return [m.jour, m.bailleur, detail, m.mode, m.type === 'apport' ? m.montantFcfa : null, m.type === 'remboursement' ? m.montantFcfa : null, reste];
  });

  return {
    titre: 'Investissements (bailleur)',
    du,
    au,
    resume: [
      { libelle: 'Reste dû au bailleur', valeur: sFin.resteFcfa, type: 'fcfa', accent: sFin.resteFcfa > 0 ? 'rouge' : 'vert' },
      { libelle: 'Total apporté (depuis le début)', valeur: sFin.apporteFcfa, type: 'fcfa' },
      { libelle: 'Total remboursé (depuis le début)', valeur: sFin.rembourseFcfa, type: 'fcfa', accent: 'vert' },
      { libelle: 'Part remboursée', valeur: sFin.pourcentRembourse, type: 'pourcent' },
      { libelle: 'Apporté sur la période', valeur: sPeriode.apporteFcfa, type: 'fcfa' },
      { libelle: 'Remboursé sur la période', valeur: sPeriode.rembourseFcfa, type: 'fcfa' },
      { libelle: 'Reste dû au début de la période', valeur: sAvant.resteFcfa, type: 'fcfa' },
    ],
    sections: [
      {
        titre: 'Par bailleur (à la fin de la période)',
        colonnes: [
          { titre: 'Bailleur', type: 'texte' },
          { titre: 'Apporté', type: 'fcfa' },
          { titre: 'Remboursé', type: 'fcfa' },
          { titre: 'Reste dû', type: 'fcfa' },
          { titre: '% remboursé', type: 'pourcent' },
        ],
        lignes: parBailleur,
        total: ['Total', sFin.apporteFcfa, sFin.rembourseFcfa, sFin.resteFcfa, sFin.pourcentRembourse],
        vide: 'Aucun investissement enregistré.',
      },
      {
        titre: 'Projets financés (depuis le début)',
        colonnes: [
          { titre: 'Projet', type: 'texte' },
          { titre: 'Apporté', type: 'fcfa' },
        ],
        lignes: [...projets.entries()].sort((a, b) => b[1] - a[1]),
        total: ['Total', sFin.apporteFcfa],
        vide: 'Aucun apport enregistré.',
      },
      {
        titre: 'Apports et remboursements de la période',
        colonnes: [
          { titre: 'Date', type: 'date' },
          { titre: 'Bailleur', type: 'texte' },
          { titre: 'Opération', type: 'texte' },
          { titre: 'Mode', type: 'texte' },
          { titre: 'Apport', type: 'fcfa' },
          { titre: 'Remboursement', type: 'fcfa' },
          { titre: 'Reste dû', type: 'fcfa' },
        ],
        lignes: journal,
        total: ['Total', '', '', '', sPeriode.apporteFcfa, sPeriode.rembourseFcfa, sFin.resteFcfa],
        vide: 'Aucun apport ni remboursement sur cette période.',
      },
    ],
    note:
      "Le bailleur finance les projets de la ferme. Tout l'argent apporté lui est dû et il est remboursé petit à petit, sans intérêts : " +
      'reste dû = apporté - remboursé. Ces montants ne sont ni des ventes ni des dépenses : ils ne changent pas le bénéfice. ' +
      "Ils entrent et sortent de la caisse, sauf quand l'opération est notée « hors caisse » (ex. le bailleur paie lui-même un achat).",
  };
}
