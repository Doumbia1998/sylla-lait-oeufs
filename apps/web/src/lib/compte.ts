export type Situation = {
  totalCommandesFcfa: number;
  totalReglementsFcfa: number;
  soldeFcfa: number;
  plusAncienImpaye: string | null;
  dateLimite: string | null;
  enRetard: boolean;
  creditDisponibleFcfa: number | null;
};
export type LigneReleve = {
  date: string;
  id?: number;
  type?: 'commande' | 'reglement';
  libelle: string;
  debitFcfa: number;
  creditFcfa: number;
  soldeFcfa: number;
  /** Détail d'un règlement (gestion seulement). */
  reglement?: { montantFcfa: number; mode: string; reference: string | null; recuLe: string; note: string | null };
};
export type Echeance = 'jour' | 'semaine' | 'mois';

export const ECHEANCES: { id: Echeance; label: string }[] = [
  { id: 'jour', label: 'Chaque jour' },
  { id: 'semaine', label: 'Chaque semaine' },
  { id: 'mois', label: 'Chaque mois' },
];

export const MODES_REGLEMENT = [
  { id: 'especes', label: 'Espèces' },
  { id: 'virement', label: 'Virement' },
  { id: 'cheque', label: 'Chèque' },
  { id: 'orange_money', label: 'Orange Money' },
  { id: 'moov_money', label: 'Moov Money' },
  { id: 'wave', label: 'Wave' },
] as const;

/** 2026-12-17 → 17/12/2026 */
export function dateFr(jour: string) {
  const [a, m, j] = jour.slice(0, 10).split('-');
  return `${j}/${m}/${a}`;
}
