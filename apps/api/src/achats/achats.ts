import { BadRequestException, Body, Controller, ForbiddenException, Get, Inject, Injectable, Post, Query, Req, UseGuards } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { ConnecteGuard, Utilisateur, utilisateurDe } from '../auth/auth';
import { jourActuel } from '../commun/dates';
import { CONFIG } from '../commun/tokens';
import { ZodPipe } from '../commun/zod.pipe';
import { Config } from '../config';
import { DB, Db } from '../db/client';
import { fournisseurs, lots, paiementsFournisseurs, produits } from '../db/schema';
import { StockService } from '../stock/stock';

export const nouvelAchatSchema = z
  .object({
    /** Fournisseur déjà enregistré, ou un nouveau (nom et numéro). */
    fournisseurId: z.number().int().positive().optional(),
    nouveau: z
      .object({
        nom: z.string().trim().min(2, 'Mettez le nom du fournisseur').max(100),
        telephone: z
          .string()
          .transform((t) => t.replace(/[\s.-]/g, '').replace(/^\+223/, ''))
          .pipe(z.string().regex(/^\d{8}$/, 'Le numéro du fournisseur doit avoir 8 chiffres')),
      })
      .optional(),
    lignes: z
      .array(
        z.object({
          produitId: z.number().int(),
          quantite: z.number().int().positive('La quantité doit être positive').max(100_000),
          prixAchatFcfa: z.number().int().positive("Mettez le prix d'achat de chaque produit").max(10_000_000),
        }),
      )
      .min(1, 'Choisissez au moins un produit'),
    /** Argent donné tout de suite au fournisseur (sort de la caisse). Absent = payé plus tard. */
    paiement: z
      .object({ montantFcfa: z.number().int().positive('Le montant payé doit être positif'), mode: z.enum(['especes', 'virement', 'cheque', 'orange_money', 'moov_money', 'wave']) })
      .optional(),
  })
  .refine((d) => (d.fournisseurId === undefined) !== (d.nouveau === undefined), 'Choisissez le fournisseur');
export type NouvelAchat = z.infer<typeof nouvelAchatSchema>;

export const totalAchat = (lignes: { quantite: number; prixAchatFcfa: number }[]) => lignes.reduce((s, l) => s + l.quantite * l.prixAchatFcfa, 0);

/**
 * Achat à un fournisseur : chaque produit entre dans le stock (un lot par produit, avec son prix d'achat)
 * et l'argent donné sort de la caisse. Ce sont les mêmes lots et paiements que dans « Stock et lots »
 * et « Fournisseurs » : rien n'est compté deux fois.
 */
@Injectable()
export class AchatsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(StockService) private readonly stock: StockService,
  ) {}

  async creer(d: NouvelAchat, par: Utilisateur) {
    if (par.role !== 'admin' && (d.paiement || d.nouveau)) {
      throw new ForbiddenException('Seul un administrateur peut payer ou ajouter un fournisseur.');
    }
    const totalFcfa = totalAchat(d.lignes);
    if (d.paiement && d.paiement.montantFcfa > totalFcfa) throw new BadRequestException("Le montant payé dépasse le total de l'achat.");
    const resultat = await this.db.transaction(async (tx) => {
      let f: { id: number; nom: string } | undefined;
      if (d.nouveau) {
        // Un numéro déjà connu garde sa fiche.
        await tx.insert(fournisseurs).values(d.nouveau).onConflictDoNothing({ target: fournisseurs.telephone });
        [f] = await tx.select({ id: fournisseurs.id, nom: fournisseurs.nom }).from(fournisseurs).where(eq(fournisseurs.telephone, d.nouveau.telephone));
      } else {
        [f] = await tx
          .select({ id: fournisseurs.id, nom: fournisseurs.nom })
          .from(fournisseurs)
          .where(and(eq(fournisseurs.id, d.fournisseurId!), eq(fournisseurs.actif, true)));
      }
      if (!f) throw new BadRequestException('Fournisseur introuvable ou désactivé');
      const codes: string[] = [];
      for (const l of d.lignes) codes.push((await this.stock.creerLot(tx, { ...l, fournisseurId: f.id })).code);
      if (d.paiement) {
        await tx.insert(paiementsFournisseurs).values({
          ...d.paiement,
          fournisseurId: f.id,
          payeLe: jourActuel(this.config.TZ_ENTREPRISE),
          note: `Achat du jour (lots ${codes.join(', ')})`,
          enregistrePar: par.nom,
        });
      }
      return { fournisseur: f.nom, totalFcfa, payeFcfa: d.paiement?.montantFcfa ?? 0, lots: codes };
    });
    for (const id of new Set(d.lignes.map((l) => l.produitId))) void this.stock.prevenirRetour(id);
    return resultat;
  }

  /** Produits reçus un jour donné, avec leur prix d'achat (même ceux qui sont déjà tous vendus). */
  async lister(jour = jourActuel(this.config.TZ_ENTREPRISE)) {
    const achats = await this.db
      .select({
        id: lots.id,
        code: lots.code,
        collecteLe: lots.collecteLe,
        expireLe: lots.expireLe,
        fournisseur: lots.fournisseur,
        fournisseurId: lots.fournisseurId,
        quantite: lots.quantiteInitiale,
        restante: lots.quantiteRestante,
        prixAchatFcfa: lots.prixAchatFcfa,
        nom: produits.nom,
        format: produits.format,
      })
      .from(lots)
      .innerJoin(produits, eq(produits.id, lots.produitId))
      .where(sql`to_char(${lots.collecteLe} at time zone ${this.config.TZ_ENTREPRISE}, 'YYYY-MM-DD') = ${jour}`)
      .orderBy(desc(lots.id));
    return { jour, achats };
  }
}

@Controller('achats')
@UseGuards(ConnecteGuard)
export class AchatsController {
  constructor(@Inject(AchatsService) private readonly service: AchatsService) {}

  @Get()
  lister(@Query('date') date?: string) {
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException('Date AAAA-MM-JJ attendue');
    return this.service.lister(date);
  }

  @Post()
  creer(@Req() req: unknown, @Body(new ZodPipe(nouvelAchatSchema)) d: NouvelAchat) {
    return this.service.creer(d, utilisateurDe(req));
  }
}
