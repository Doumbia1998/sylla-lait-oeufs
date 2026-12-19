import { BadRequestException, Body, Controller, Get, Inject, Injectable, NotFoundException, Param, ParseIntPipe, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { AdminGuard, utilisateurDe } from '../auth/auth';
import { jourActuel } from '../commun/dates';
import { CONFIG } from '../commun/tokens';
import { ZodPipe } from '../commun/zod.pipe';
import { Config } from '../config';
import { DB, Db } from '../db/client';
import { bailleurs, investissements } from '../db/schema';
import { fcfaTexte } from '../rapports/document';
import { situation } from './situation';

const JOUR = /^\d{4}-\d{2}-\d{2}$/;
const texte = (max: number) => z.string().trim().max(max).optional();

export const bailleurSchema = z.object({
  nom: z.string().trim().min(2, 'Nom du bailleur obligatoire').max(120),
  telephone: texte(30),
  note: texte(300),
});
export const modifBailleurSchema = bailleurSchema.partial().extend({ actif: z.boolean().optional() });

export const mouvementSchema = z.object({
  bailleurId: z.number().int().positive(),
  type: z.enum(['apport', 'remboursement']),
  jour: z.string().regex(JOUR).optional(),
  montantFcfa: z.number().int().min(1, 'Montant obligatoire').max(2_000_000_000),
  mode: z.enum(['especes', 'virement', 'cheque', 'orange_money', 'moov_money', 'wave']).default('especes'),
  projet: texte(120),
  dansCaisse: z.boolean().default(true),
  reference: texte(120),
  note: texte(300),
});

/** Investissements du bailleur : apports, remboursements, reste dû. Réservé aux administrateurs. */
@Injectable()
export class InvestissementsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  /** Tout l'écran : chaque bailleur avec sa situation, les projets et l'historique. */
  async tableau() {
    const [bs, mvts] = await Promise.all([
      this.db.select().from(bailleurs).orderBy(asc(bailleurs.nom)),
      this.db
        .select({ m: investissements, bailleur: bailleurs.nom })
        .from(investissements)
        .innerJoin(bailleurs, eq(bailleurs.id, investissements.bailleurId))
        .orderBy(desc(investissements.jour), desc(investissements.id)),
    ]);
    const liste = mvts.map((x) => ({ ...x.m, bailleur: x.bailleur }));
    const projets = new Map<string, number>();
    for (const m of liste.filter((x) => x.type === 'apport')) {
      const p = m.projet?.trim() || 'Sans projet précisé';
      projets.set(p, (projets.get(p) ?? 0) + m.montantFcfa);
    }
    return {
      total: situation(liste),
      bailleurs: bs.map((b) => {
        const l = liste.filter((m) => m.bailleurId === b.id);
        return { ...b, situation: situation(l), dernierRemboursement: l.find((m) => m.type === 'remboursement')?.jour ?? null };
      }),
      projets: [...projets.entries()].sort((a, b) => b[1] - a[1]).map(([projet, montantFcfa]) => ({ projet, montantFcfa })),
      mouvements: liste,
    };
  }

  async creerBailleur(d: z.infer<typeof bailleurSchema>) {
    const [b] = await this.db
      .insert(bailleurs)
      .values({ nom: d.nom, telephone: d.telephone || null, note: d.note || null })
      .returning();
    return b;
  }

  async modifierBailleur(id: number, d: z.infer<typeof modifBailleurSchema>) {
    const v = Object.fromEntries(Object.entries(d).filter(([, x]) => x !== undefined));
    if (!Object.keys(v).length) throw new BadRequestException('Rien à modifier');
    const [b] = await this.db.update(bailleurs).set(v).where(eq(bailleurs.id, id)).returning();
    if (!b) throw new NotFoundException('Bailleur introuvable');
    return b;
  }

  async enregistrer(d: z.infer<typeof mouvementSchema>, par: string) {
    return this.db.transaction(async (tx) => {
      const [b] = await tx.select().from(bailleurs).where(eq(bailleurs.id, d.bailleurId)).for('update');
      if (!b) throw new NotFoundException('Bailleur introuvable');
      if (d.type === 'remboursement') {
        const l = await tx.select({ type: investissements.type, montantFcfa: investissements.montantFcfa }).from(investissements).where(eq(investissements.bailleurId, b.id));
        const reste = situation(l).resteFcfa;
        if (d.montantFcfa > reste)
          throw new BadRequestException(
            reste > 0 ? `La ferme ne doit plus que ${fcfaTexte(reste)} à ${b.nom}. Le remboursement ne peut pas dépasser ce montant.` : `La ferme ne doit rien à ${b.nom}.`,
          );
      }
      const [m] = await tx
        .insert(investissements)
        .values({
          ...d,
          jour: d.jour ?? jourActuel(this.config.TZ_ENTREPRISE),
          projet: d.type === 'apport' ? d.projet || null : null,
          reference: d.reference || null,
          note: d.note || null,
          enregistrePar: par,
        })
        .returning();
      return m;
    });
  }
}

@Controller('investissements')
@UseGuards(AdminGuard)
export class InvestissementsController {
  constructor(@Inject(InvestissementsService) private readonly service: InvestissementsService) {}

  @Get()
  tableau() {
    return this.service.tableau();
  }

  @Post('bailleurs')
  creerBailleur(@Body(new ZodPipe(bailleurSchema)) d: z.infer<typeof bailleurSchema>) {
    return this.service.creerBailleur(d);
  }

  @Patch('bailleurs/:id')
  modifierBailleur(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(modifBailleurSchema)) d: z.infer<typeof modifBailleurSchema>) {
    return this.service.modifierBailleur(id, d);
  }

  @Post()
  enregistrer(@Req() req: unknown, @Body(new ZodPipe(mouvementSchema)) d: z.infer<typeof mouvementSchema>) {
    return this.service.enregistrer(d, utilisateurDe(req).nom);
  }
}
