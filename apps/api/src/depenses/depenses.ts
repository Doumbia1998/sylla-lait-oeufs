import { Body, Controller, Get, Inject, Injectable, Post, Query, Req, UseGuards } from '@nestjs/common';
import { and, desc, gte, lte } from 'drizzle-orm';
import { z } from 'zod';
import { ConnecteGuard, utilisateurDe } from '../auth/auth';
import { jourActuel } from '../commun/dates';
import { CONFIG } from '../commun/tokens';
import { ZodPipe } from '../commun/zod.pipe';
import { Config } from '../config';
import { DB, Db } from '../db/client';
import { depenses } from '../db/schema';

/** Catégories proposées à l'écran (la liste reste ouverte : « autre » + description). */
export const CATEGORIES_DEPENSES: Record<string, string> = {
  charbon: 'Charbon (bouillir le lait)',
  electricite: 'Électricité (refroidir le lait)',
  salaires: 'Salaires des employés',
  transport: 'Transport et carburant',
  emballages: 'Emballages (sachets, bouteilles, plateaux)',
  eau: 'Eau',
  aliments: 'Aliments et soins des animaux',
  entretien: 'Entretien et réparations',
  loyer: 'Loyer',
  telephone: 'Téléphone et internet',
  autre: 'Autre',
};

const JOUR = /^\d{4}-\d{2}-\d{2}$/;
export const depenseSchema = z.object({
  jour: z.string().regex(JOUR).optional(),
  categorie: z.enum(Object.keys(CATEGORIES_DEPENSES) as [string, ...string[]]),
  montantFcfa: z.number().int().min(1, 'Montant obligatoire').max(100_000_000),
  mode: z.enum(['especes', 'virement', 'cheque', 'orange_money', 'moov_money', 'wave']).default('especes'),
  beneficiaire: z.string().trim().max(120).optional(),
  description: z.string().trim().max(300).optional(),
});

@Injectable()
export class DepensesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  async creer(d: z.infer<typeof depenseSchema>, par: string) {
    const [x] = await this.db
      .insert(depenses)
      .values({
        ...d,
        jour: d.jour ?? jourActuel(this.config.TZ_ENTREPRISE),
        beneficiaire: d.beneficiaire || null,
        description: d.description || null,
        enregistrePar: par,
      })
      .returning();
    return x;
  }

  async lister(du?: string, au?: string) {
    const j = jourActuel(this.config.TZ_ENTREPRISE);
    const a = au && JOUR.test(au) ? au : j;
    const d = du && JOUR.test(du) ? du : `${a.slice(0, 7)}-01`;
    const liste = await this.db
      .select()
      .from(depenses)
      .where(and(gte(depenses.jour, d), lte(depenses.jour, a)))
      .orderBy(desc(depenses.jour), desc(depenses.id));
    return { du: d, au: a, totalFcfa: liste.reduce((s, x) => s + x.montantFcfa, 0), depenses: liste };
  }
}

@Controller('depenses')
@UseGuards(ConnecteGuard)
export class DepensesController {
  constructor(@Inject(DepensesService) private readonly service: DepensesService) {}

  @Get('categories')
  categories() {
    return CATEGORIES_DEPENSES;
  }

  @Get()
  lister(@Query('du') du?: string, @Query('au') au?: string) {
    return this.service.lister(du, au);
  }

  @Post()
  creer(@Req() req: unknown, @Body(new ZodPipe(depenseSchema)) d: z.infer<typeof depenseSchema>) {
    return this.service.creer(d, utilisateurDe(req).nom);
  }
}
