import { and, asc, eq, gt, inArray, lte, sql } from 'drizzle-orm';
import { Db } from '../db/client';
import { commandes, lignesCommande, lots, parametres } from '../db/schema';

/** Réglage « refuser une commande du site quand le stock ne suffit pas » (activé par défaut). Le menu « Vente », lui, refuse toujours. */
export const CLE_VERIFIER_STOCK = 'verifier_stock';
export async function verificationStockActive(db: Pick<Db, 'select'>) {
  const [p] = await db.select().from(parametres).where(eq(parametres.cle, CLE_VERIFIER_STOCK));
  return p?.valeur !== 'non';
}

/**
 * Quantité encore disponible par produit : stock des lots non expirés,
 * moins ce qui est déjà commandé mais pas encore livré.
 */
export async function disponibilites(db: Pick<Db, 'select'>, produitIds?: number[]) {
  const { enStock, reserve } = await stockEtReserve(db, produitIds);
  return calculerDisponible(enStock, reserve);
}

/** Pour l'écran « Vente » : ce qui peut être vendu, et pourquoi le reste ne peut pas l'être (réservé ou expiré). */
export async function detailStock(db: Pick<Db, 'select'>) {
  const [{ enStock, reserve }, expires] = await Promise.all([
    stockEtReserve(db),
    db
      .select({ produitId: lots.produitId, q: sql<number>`sum(${lots.quantiteRestante})::int` })
      .from(lots)
      .where(and(gt(lots.quantiteRestante, 0), lte(lots.expireLe, new Date())))
      .groupBy(lots.produitId),
  ]);
  const dispo = calculerDisponible(enStock, reserve);
  const de = (l: { produitId: number; q: number }[], id: number) => l.find((x) => x.produitId === id)?.q ?? 0;
  const ids = [...new Set([...enStock, ...reserve, ...expires].map((x) => x.produitId))];
  return ids.map((id) => ({ produitId: id, disponible: dispo.get(id) ?? 0, reserve: de(reserve, id), expire: de(expires, id) }));
}

async function stockEtReserve(db: Pick<Db, 'select'>, produitIds?: number[]) {
  const filtreLots = and(gt(lots.quantiteRestante, 0), gt(lots.expireLe, new Date()), produitIds ? inArray(lots.produitId, produitIds) : undefined);
  const enStock = await db
    .select({ produitId: lots.produitId, q: sql<number>`sum(${lots.quantiteRestante})::int` })
    .from(lots)
    .where(filtreLots)
    .groupBy(lots.produitId);
  const reserve = await db
    .select({ produitId: lignesCommande.produitId, q: sql<number>`sum(${lignesCommande.quantite})::int` })
    .from(lignesCommande)
    .innerJoin(commandes, eq(commandes.id, lignesCommande.commandeId))
    .where(and(inArray(commandes.statut, ['a_preparer', 'en_route']), produitIds ? inArray(lignesCommande.produitId, produitIds) : undefined))
    .groupBy(lignesCommande.produitId);
  return { enStock, reserve };
}

export function calculerDisponible(enStock: { produitId: number; q: number }[], reserve: { produitId: number; q: number }[]) {
  const dispo = new Map<number, number>();
  for (const s of enStock) dispo.set(s.produitId, s.q);
  for (const r of reserve) dispo.set(r.produitId, (dispo.get(r.produitId) ?? 0) - r.q);
  for (const [id, q] of dispo) dispo.set(id, Math.max(0, q));
  return dispo;
}

/** Message pour le client quand sa commande dépasse le stock. null si tout est disponible. */
export function messageStockInsuffisant(
  demandes: { produitId: number; quantite: number; nom: string }[],
  dispo: Map<number, number>,
): string | null {
  const manques = demandes
    .map((d) => ({ ...d, reste: dispo.get(d.produitId) ?? 0 }))
    .filter((d) => d.quantite > d.reste)
    .map((d) => (d.reste === 0 ? `« ${d.nom} » est épuisé` : `il ne reste que ${d.reste} « ${d.nom} » (vous en demandez ${d.quantite})`));
  if (manques.length === 0) return null;
  return `Stock insuffisant : ${manques.join(' ; ')}. Réduisez la quantité ou touchez « Me prévenir » pour être averti quand le produit revient.`;
}

/**
 * Retire des unités des lots d'un produit, en commençant par ceux qui expirent le plus tôt.
 * `fraisDabord` : les lots déjà expirés ne servent qu'en dernier (vente sur place : le client repart avec un produit bon).
 */
export async function sortirDuStock(tx: Pick<Db, 'select' | 'update'>, produitId: number, quantite: number, fraisDabord = false) {
  let reste = quantite;
  const liste = await tx
    .select()
    .from(lots)
    .where(and(eq(lots.produitId, produitId), gt(lots.quantiteRestante, 0)))
    .orderBy(asc(lots.expireLe))
    .for('update');
  const maintenant = new Date();
  const ordre = fraisDabord ? [...liste.filter((l) => l.expireLe > maintenant), ...liste.filter((l) => l.expireLe <= maintenant)] : liste;
  for (const lot of ordre) {
    if (reste <= 0) break;
    const pris = Math.min(reste, lot.quantiteRestante);
    await tx.update(lots).set({ quantiteRestante: lot.quantiteRestante - pris }).where(eq(lots.id, lot.id));
    reste -= pris;
  }
}
