import { sql } from 'drizzle-orm';
import { jourActuel } from '../commun/dates';
import { commandes } from '../db/schema';

/**
 * Jour où l'argent d'une commande compte : le jour où elle a été livrée
 * (le livreur a encaissé ce jour-là), sinon le jour de livraison prévu.
 * Une commande prévue pour demain mais livrée aujourd'hui compte donc aujourd'hui.
 */
export function jourEffectifSql(tz: string) {
  return sql<string>`coalesce(to_char(${commandes.livreeLe} at time zone ${tz}, 'YYYY-MM-DD'), ${commandes.dateLivraison}::text)`;
}

export function jourEffectif(c: { livreeLe: Date | null; dateLivraison: string }, tz: string): string {
  return c.livreeLe ? jourActuel(tz, c.livreeLe) : c.dateLivraison;
}

/**
 * Jour où l'argent est entré dans la caisse : le jour du paiement pour une vente sur place
 * payée plus tard, sinon le jour effectif.
 */
export function jourPaiement(c: { livreeLe: Date | null; dateLivraison: string; payeLe: string | null }, tz: string): string {
  return c.payeLe ?? jourEffectif(c, tz);
}

/** Filtre SQL : jour du paiement compris entre du et au (inclus). */
export function jourPaiementEntre(tz: string, du: string, au: string) {
  const j = sql<string>`coalesce(${commandes.payeLe}::text, ${jourEffectifSql(tz)})`;
  return sql`${j} >= ${du} and ${j} <= ${au}`;
}

/** Filtre SQL : jour effectif compris entre du et au (inclus). */
export function jourEffectifEntre(tz: string, du: string, au: string) {
  const j = jourEffectifSql(tz);
  return sql`${j} >= ${du} and ${j} <= ${au}`;
}
