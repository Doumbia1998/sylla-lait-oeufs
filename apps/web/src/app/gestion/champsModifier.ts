import { MODES_REGLEMENT } from '@/lib/compte';
import type { Champ, Option } from './BoutonModifier';

/** Choix du mode de paiement (espèces, virement…) pour le bouton « Modifier ». */
export const OPTIONS_MODES: Option[] = MODES_REGLEMENT.map((m) => ({ valeur: m.id, label: m.label }));

export const champMode = (valeur: string, label = 'Mode de paiement'): Champ => ({ nom: 'mode', label, genre: 'choix', valeur, options: OPTIONS_MODES });
