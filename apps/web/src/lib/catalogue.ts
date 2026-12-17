import type { Produit } from './types';

/** Catalogue côté serveur. Si l'API ne répond pas, on n'affiche pas une page cassée. */
export async function chargerCatalogue(): Promise<Produit[]> {
  const api = process.env.API_INTERNE_URL ?? 'http://localhost:3001';
  try {
    const r = await fetch(`${api}/api/produits`, { cache: 'no-store' });
    if (!r.ok) return [];
    return (await r.json()) as Produit[];
  } catch {
    return [];
  }
}

export type ZonePublique = { id: number; nom: string; fraisFcfa: number };

/** Quartiers livrés (menu Livreurs de la gestion). */
export async function chargerZones(): Promise<ZonePublique[]> {
  const api = process.env.API_INTERNE_URL ?? 'http://localhost:3001';
  try {
    const r = await fetch(`${api}/api/zones`, { cache: 'no-store' });
    if (!r.ok) return [];
    return (await r.json()) as ZonePublique[];
  } catch {
    return [];
  }
}
