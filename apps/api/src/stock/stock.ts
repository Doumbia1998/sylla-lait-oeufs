import {
  Body,
  Controller,
  Get,
  Logger,
  Put,
  Inject,
  Injectable,
  NotFoundException,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { and, asc, eq, gt, like, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { AdminGuard, ConnecteGuard } from '../auth/auth';
import { NotificationsService } from '../notifications/notifications';
import { CLE_VERIFIER_STOCK, disponibilites, verificationStockActive } from './disponibilite';
import { ZodPipe } from '../commun/zod.pipe';
import { DB, Db } from '../db/client';
import { alertesStock, fournisseurs, lots, parametres, produits } from '../db/schema';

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

export const alerteSchema = z.object({
  produitId: z.number().int().positive(),
  endpoint: z.string().url().max(1000),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});

const PREFIXE: Record<string, string> = { lait: 'L', fene: 'F', oeufs: 'O', autre: 'A' };

@Injectable()
export class StockService {
  private readonly log = new Logger('Stock');

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  /** Prévient les clients qui attendaient ce produit, puis efface leurs demandes. */
  async prevenirRetour(produitId: number) {
    try {
      const dispo = (await disponibilites(this.db, [produitId])).get(produitId) ?? 0;
      if (dispo <= 0) return 0;
      const [p] = await this.db.select().from(produits).where(eq(produits.id, produitId));
      const attente = await this.db.select().from(alertesStock).where(eq(alertesStock.produitId, produitId));
      if (!p || attente.length === 0) return 0;
      const envoyees = await this.notifications.envoyerAux(
        attente,
        {
          titre: 'De nouveau disponible chez Sylla Ferme',
          corps: `${p.nom} ${p.format} est de nouveau en stock. Commandez vite !`,
          url: `/commander?ajout=${p.id}`,
          tag: `retour-${p.id}`,
        },
        async () => {},
      );
      await this.db.delete(alertesStock).where(eq(alertesStock.produitId, produitId));
      return envoyees;
    } catch (e) {
      this.log.error(`Alerte de retour en stock impossible : ${(e as Error).message}`);
      return 0;
    }
  }

  async alerter(d: z.infer<typeof alerteSchema>) {
    const [p] = await this.db.select({ id: produits.id }).from(produits).where(eq(produits.id, d.produitId));
    if (!p) throw new NotFoundException('Produit introuvable');
    const valeurs = { produitId: d.produitId, endpoint: d.endpoint, p256dh: d.keys.p256dh, auth: d.keys.auth };
    await this.db
      .insert(alertesStock)
      .values(valeurs)
      .onConflictDoUpdate({ target: [alertesStock.produitId, alertesStock.endpoint], set: { p256dh: valeurs.p256dh, auth: valeurs.auth } });
    return { ok: true };
  }

  async reglerVerification(actif: boolean) {
    await this.db
      .insert(parametres)
      .values({ cle: CLE_VERIFIER_STOCK, valeur: actif ? 'oui' : 'non' })
      .onConflictDoUpdate({ target: parametres.cle, set: { valeur: actif ? 'oui' : 'non' } });
    return { actif };
  }

  /** Saisir une collecte : crée un lot avec sa date d'expiration. */
  async saisirCollecte(d: z.infer<typeof collecteSchema>) {
    const lot = await this.creerLot(this.db, d);
    void this.prevenirRetour(d.produitId);
    return lot;
  }

  /** Crée le lot, seul ou dans la transaction d'un achat. */
  async creerLot(db: Pick<Db, 'select' | 'insert'>, d: z.infer<typeof collecteSchema>) {
    const [p] = await db.select().from(produits).where(eq(produits.id, d.produitId));
    if (!p) throw new NotFoundException('Produit introuvable');
    let nomFournisseur = d.fournisseur;
    if (d.fournisseurId) {
      const [f] = await db.select().from(fournisseurs).where(eq(fournisseurs.id, d.fournisseurId));
      if (!f) throw new NotFoundException('Fournisseur introuvable');
      nomFournisseur = f.nom;
    }
    const collecteLe = d.collecteLe ?? new Date();
    const expireLe = new Date(collecteLe.getTime() + p.conservationHeures * 3600_000);

    // Code lisible : L-1216-A, L-1216-B… (lettre = ordre dans la journée)
    const mmjj = collecteLe.toISOString().slice(5, 10).replace('-', '');
    const base = `${PREFIXE[p.categorie]}${p.id}-${mmjj}-`;
    // Premier code libre : un lot supprimé dans la journée ne bloque pas les suivants.
    const pris = new Set((await db.select({ code: lots.code }).from(lots).where(like(lots.code, `${base}%`))).map((l) => l.code));
    let n = 0;
    const codeDe = (i: number) => base + String.fromCharCode(65 + (i % 26)) + (i >= 26 ? Math.floor(i / 26) : '');
    while (pris.has(codeDe(n))) n++;
    const code = codeDe(n);

    const [lot] = await db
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
  constructor(
    @Inject(StockService) private readonly service: StockService,
    @Inject(DB) private readonly db: Db,
  ) {}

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

  @Get('verification')
  async verification() {
    return { actif: await verificationStockActive(this.db) };
  }

  @Put('verification')
  @UseGuards(AdminGuard)
  regler(@Body(new ZodPipe(z.object({ actif: z.boolean() }))) d: { actif: boolean }) {
    return this.service.reglerVerification(d.actif);
  }
}

/** Public : un client demande à être prévenu quand un produit revient en stock. */
@Controller('alertes-stock')
export class AlertesStockController {
  constructor(@Inject(StockService) private readonly service: StockService) {}

  @Post()
  alerter(@Body(new ZodPipe(alerteSchema)) d: z.infer<typeof alerteSchema>) {
    return this.service.alerter(d);
  }
}
