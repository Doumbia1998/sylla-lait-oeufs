export type Produit = {
  id: number;
  categorie: 'lait' | 'fene' | 'oeufs' | 'autre';
  nom: string;
  format: string;
  prixFcfa: number | null;
  /** Quantité encore disponible. null = stock non suivi. */
  disponible?: number | null;
};

export type ModePaiement = 'orange_money' | 'moov_money' | 'wave' | 'especes';

export const PAIEMENTS: { id: ModePaiement; label: string }[] = [
  { id: 'orange_money', label: 'Orange Money' },
  { id: 'moov_money', label: 'Moov Money' },
  { id: 'wave', label: 'Wave' },
  { id: 'especes', label: 'À la livraison' },
];

export const CATEGORIES: Record<Produit['categorie'], string> = {
  lait: 'Lait frais',
  fene: 'Fenê (lait caillé)',
  oeufs: 'Œufs',
  autre: 'Autre',
};
