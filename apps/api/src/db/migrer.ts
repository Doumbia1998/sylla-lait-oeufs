import { migrate } from 'drizzle-orm/node-postgres/migrator';
import path from 'node:path';
import { Db } from './client';

/** Applique les migrations SQL du dossier drizzle/ au démarrage. */
export async function migrer(db: Db) {
  await migrate(db, { migrationsFolder: path.join(__dirname, '..', '..', 'drizzle') });
}
