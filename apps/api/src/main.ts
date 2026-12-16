import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { lireConfig } from './config';
import { creerDb } from './db/client';
import { migrer } from './db/migrer';
import { semer } from './db/seed';

async function demarrer() {
  const config = lireConfig();
  const { db, pool } = creerDb(config.DATABASE_URL);
  await migrer(db);
  await semer(db); // ajoute le catalogue de départ si la base est vide

  const app = await NestFactory.create(AppModule.avec(config, db, pool), {
    logger: ['error', 'warn', 'log'],
  });
  app.setGlobalPrefix('api');
  app.enableShutdownHooks();
  await app.listen(config.PORT, '0.0.0.0');
  console.log(`API prête sur le port ${config.PORT}`);
}

demarrer().catch((e) => {
  console.error(e);
  process.exit(1);
});
