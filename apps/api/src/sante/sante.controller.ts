import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DB, Db } from '../db/client';

/** Utilisé par Docker pour savoir si l'API répond (healthcheck). */
@Controller('sante')
export class SanteController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get()
  async sante() {
    try {
      await this.db.execute(sql`select 1`);
      return { ok: true };
    } catch {
      throw new ServiceUnavailableException({ ok: false, message: 'Base de données injoignable' });
    }
  }
}
