import { sql } from 'drizzle-orm';
import { Db } from './client';
import { produits } from './schema';

/** Catalogue de départ, d'après les affiches de prix. Les coûts sont à compléter dans la gestion. */
export const CATALOGUE = [
  { categorie: 'lait', nom: 'Lait frais', format: 'Bouteille 500 ml', prixFcfa: 300, conservationHeures: 24, ordre: 1 },
  { categorie: 'lait', nom: 'Lait frais', format: 'Bidon 1,5 L', prixFcfa: 900, conservationHeures: 24, ordre: 2 },
  { categorie: 'fene', nom: 'Fenê sucré', format: '500 ml', prixFcfa: 350, conservationHeures: 72, ordre: 3 },
  { categorie: 'fene', nom: 'Fenê non sucré', format: '500 ml', prixFcfa: 300, conservationHeures: 72, ordre: 4 },
  { categorie: 'fene', nom: 'Fenê sucré', format: '1 L', prixFcfa: 800, conservationHeures: 72, ordre: 5 },
  { categorie: 'fene', nom: 'Fenê non sucré', format: '1 L', prixFcfa: 700, conservationHeures: 72, ordre: 6 },
  {
    categorie: 'oeufs',
    nom: 'Œufs frais',
    format: 'Plateau de 30',
    prixFcfa: null,
    conservationHeures: 24 * 21,
    seuilAlerte: 10,
    piecesParUnite: 30,
    ordre: 7,
  },
] as const;

export async function semer(db: Db) {
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(produits);
  if (n > 0) return;
  await db.insert(produits).values(CATALOGUE.map((p) => ({ ...p })));
  console.log('Catalogue de départ ajouté');
}

if (require.main === module) {
  // npm run db:seed
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { creerDb } = require('./client') as typeof import('./client');
  const { db, pool } = creerDb(process.env.DATABASE_URL!);
  semer(db).finally(() => pool.end());
}
