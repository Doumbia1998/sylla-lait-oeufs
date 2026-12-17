import {
  Body,
  Controller,
  Get,
  Inject,
  Injectable,
  NotFoundException,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { and, asc, eq, gt, like, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { ConnecteGuard } from '../auth/auth';
import { ZodPipe } from '../commun/zod.pipe';
import { DB, Db } from '../db/client';
import { fournisseurs, lots, produits } from '../db/schema';

export const collecteSchema = z.object({
  produitId: z.number().int(),
  quantite: z.number().int().positive(),
  fournisseur: z.string().trim().max(120).optional(),
  /** Fournisseur enregistré : son portail montre ce lot. */
  fournisseurId: z.number().int().positive().optional(),
  /** Prix d'achat d'une unité, payé au fournisseur après la vente. */
  prixAchatFcfa: z.number().int().min(0).optional(),
  /** Par défaut : maintenant. */
  collecteLe: z.coerce.date().optional(),
});

const PREFIXE: Record<string, string> = { lait: 'L', fene: 'F', oeufs: 'O' };

@Injectable()
export class StockService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Saisir une collecte : crée un lot avec sa date d'expiration. */
  async saisirCollecte(d: z.infer<typeof collecteSchema>) {
    const [p] = await this.db.select().from(produits).where(eq(produits.id, d.produitId));
    if (!p) throw new NotFoundException('Produit introuvable');
    let nomFournisseur = d.fournisseur;
    if (d.fournisseurId) {
      const [f] = await this.db.select().from(fournisseurs).where(eq(fournisseurs.id, d.fournisseurId));
      if (!f) throw new NotFoundException('Fournisseur introuvable');
      nomFournisseur = f.nom;
    }
    const collecteLe = d.collecteLe ?? new Date();
    const expireLe = new Date(collecteLe.getTime() + p.conservationHeures * 3600_000);

    // Code lisible : L-1216-A, L-1216-B… (lettre = ordre dans la journée)
    const mmjj = collecteLe.toISOString().slice(5, 10).replace('-', '');
    const base = `${PREFIXE[p.categorie]}${p.id}-${mmjj}-`;
    const [{ n }] = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(lots)
      .where(like(lots.code, `${base}%`));
    const code = base + String.fromCharCode(65 + (n % 26)) + (n >= 26 ? Math.floor(n / 26) : '');

    const [lot] = await this.db
      .insert(lots)
      .values({
        code,
        produitId: p.id,
        quantiteInitiale: d.quantite,
        quantiteRestante: d.quantite,
        collecteLe,
        expireLe,
        fournisseur: nomFournisseur,
        fournisseurId: d.fournisseurId,
        prixAchatFcfa: d.prixAchatFcfa,
      })
      .returning();
    return lot;
  }

  /** Lots qui ont encore du stock. */
  lotsEnStock() {
    return this.db
      .select({ lot: lots, produit: { id: produits.id, nom: produits.nom, format: produits.format } })
      .from(lots)
      .innerJoin(produits, eq(produits.id, lots.produitId))
      .where(gt(lots.quantiteRestante, 0))
      .orderBy(asc(lots.expireLe));
  }

  /** Lots qui expirent dans les prochaines heures (ou déjà expirés) et qui ont du stock. */
  aEcouler(heures = 12, maintenant = new Date()) {
    const limite = new Date(maintenant.getTime() + heures * 3600_000);
    return this.db
      .select({
        lot: lots,
        produit: { id: produits.id, nom: produits.nom, format: produits.format, prixFcfa: produits.prixFcfa },
      })
      .from(lots)
      .innerJoin(produits, eq(produits.id, lots.produitId))
      .where(and(gt(lots.quantiteRestante, 0), lte(lots.expireLe, limite)))
      .orderBy(asc(lots.expireLe));
  }

  /** Stock total par produit, avec le seuil d'alerte. */
  parProduit() {
    return this.db
      .select({
        produitId: produits.id,
        nom: produits.nom,
        format: produits.format,
        seuilAlerte: produits.seuilAlerte,
        quantite: sql<number>`coalesce(sum(${lots.quantiteRestante}), 0)::int`,
      })
      .from(produits)
      .leftJoin(lots, eq(lots.produitId, produits.id))
      .where(eq(produits.actif, true))
      .groupBy(produits.id)
      .orderBy(asc(produits.ordre));
  }
}

@Controller('stock')
@UseGuards(ConnecteGuard)
export class StockController {
  constructor(@Inject(StockService) private readonly service: StockService) {}

  @Post('collectes')
  saisir(@Body(new ZodPipe(collecteSchema)) d: z.infer<typeof collecteSchema>) {
    return this.service.saisirCollecte(d);
  }

  @Get('lots')
  lots() {
    return this.service.lotsEnStock();
  }

  @Get('a-ecouler')
  aEcouler(@Query('heures') heures?: string) {
    const h = Number(heures ?? 12);
    return this.service.aEcouler(Number.isFinite(h) && h > 0 ? h : 12);
  }

  @Get('produits')
  parProduit() {
    return this.service.parProduit();
  }
}
