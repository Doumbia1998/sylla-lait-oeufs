import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  Injectable,
  NotFoundException,
  Post,
  UseGuards,
} from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { ConnecteGuard } from '../auth/auth';
import { ZodPipe } from '../commun/zod.pipe';
import { DB, Db } from '../db/client';
import { lots, pertes, produits } from '../db/schema';

export const perteSchema = z.object({
  produitId: z.number().int(),
  lotId: z.number().int().optional(),
  /** En pièces : nombre d'œufs, de bouteilles… */
  quantite: z.number().int().positive(),
  raison: z.enum(['casse', 'perime', 'tourne', 'autre']),
  note: z.string().trim().max(500).optional(),
});

/** Coût d'une perte : coût d'une unité vendue, ramené à la pièce. */
export function coutPerte(coutUnite: number, piecesParUnite: number, quantitePieces: number): number {
  return Math.round((coutUnite * quantitePieces) / Math.max(1, piecesParUnite));
}

@Injectable()
export class PertesService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async declarer(d: z.infer<typeof perteSchema>) {
    return this.db.transaction(async (tx) => {
      const [p] = await tx.select().from(produits).where(eq(produits.id, d.produitId));
      if (!p) throw new NotFoundException('Produit introuvable');

      if (d.lotId) {
        const [lot] = await tx.select().from(lots).where(eq(lots.id, d.lotId)).for('update');
        if (!lot || lot.produitId !== p.id) throw new BadRequestException('Ce lot ne correspond pas au produit');
        // Le stock d'un lot est compté en unités vendues (ex. plateaux).
        const unites = Math.ceil(d.quantite / p.piecesParUnite);
        await tx
          .update(lots)
          .set({ quantiteRestante: Math.max(0, lot.quantiteRestante - unites) })
          .where(eq(lots.id, lot.id));
      }

      const [perte] = await tx
        .insert(pertes)
        .values({ ...d, coutFcfa: coutPerte(p.coutFcfa, p.piecesParUnite, d.quantite) })
        .returning();
      return perte;
    });
  }

  lister(limite = 50) {
    return this.db
      .select({ perte: pertes, produit: { nom: produits.nom, format: produits.format } })
      .from(pertes)
      .innerJoin(produits, eq(produits.id, pertes.produitId))
      .orderBy(desc(pertes.creeLe))
      .limit(limite);
  }
}

@Controller('pertes')
@UseGuards(ConnecteGuard)
export class PertesController {
  constructor(@Inject(PertesService) private readonly service: PertesService) {}

  @Post()
  declarer(@Body(new ZodPipe(perteSchema)) d: z.infer<typeof perteSchema>) {
    return this.service.declarer(d);
  }

  @Get()
  lister() {
    return this.service.lister();
  }
}
