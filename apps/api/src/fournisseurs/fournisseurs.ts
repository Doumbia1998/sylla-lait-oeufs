import {
  BadRequestException,
  Body,
  CanActivate,
  ConflictException,
  Controller,
  ExecutionContext,
  Get,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { asc, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { AdminGuard, ConnecteGuard, hacherMotDePasse, utilisateurDe, verifierMotDePasse } from '../auth/auth';
import { jourActuel } from '../commun/dates';
import { CONFIG } from '../commun/tokens';
import { ZodPipe } from '../commun/zod.pipe';
import { Config } from '../config';
import { DB, Db } from '../db/client';
import { fournisseurs, lots, paiementsFournisseurs, pertes, produits } from '../db/schema';
import { detailLot, situationFournisseur } from './situation';

const telephone = z
  .string()
  .transform((t) => t.replace(/[\s.-]/g, '').replace(/^\+223/, ''))
  .pipe(z.string().regex(/^\d{8}$/, 'Numéro malien à 8 chiffres attendu'));
const identifiant = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{3,30}$/, "L'identifiant : 3 à 30 lettres sans accent, chiffres, point ou tiret");
const motDePasse = z.string().min(8, 'Le mot de passe doit faire au moins 8 caractères').max(200);

export const nouveauFournisseurSchema = z.object({
  nom: z.string().trim().min(2).max(100),
  telephone,
  localite: z.string().trim().max(100).optional(),
  identifiant: identifiant.optional(),
  motDePasse: motDePasse.optional(),
});
export const modifFournisseurSchema = z.object({
  nom: z.string().trim().min(2).max(100).optional(),
  localite: z.string().trim().max(100).optional(),
  actif: z.boolean().optional(),
  identifiant: identifiant.optional(),
  motDePasse: motDePasse.optional(),
  portailActif: z.boolean().optional(),
});
export const paiementSchema = z.object({
  montantFcfa: z.number().int().positive('Le montant doit être positif'),
  mode: z.enum(['especes', 'virement', 'cheque', 'orange_money', 'moov_money', 'wave']),
  reference: z.string().trim().max(100).optional(),
  payeLe: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  note: z.string().trim().max(300).optional(),
});
const connexionSchema = z.object({ identifiant: z.string().trim().toLowerCase(), motDePasse: z.string().min(1) });

const infos = {
  id: fournisseurs.id,
  nom: fournisseurs.nom,
  telephone: fournisseurs.telephone,
  localite: fournisseurs.localite,
  actif: fournisseurs.actif,
  identifiant: fournisseurs.identifiant,
  portailActif: fournisseurs.portailActif,
};

@Injectable()
export class FournisseursService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  /** Lots livrés, avec les unités perdues de chaque lot. */
  private async lotsDe(ids: number[]) {
    if (ids.length === 0) return [];
    const liste = await this.db
      .select({ lot: lots, produit: { nom: produits.nom, format: produits.format, piecesParUnite: produits.piecesParUnite } })
      .from(lots)
      .innerJoin(produits, eq(produits.id, lots.produitId))
      .where(inArray(lots.fournisseurId, ids))
      .orderBy(desc(lots.collecteLe));
    const perdus = liste.length
      ? await this.db
          .select({ lotId: pertes.lotId, unites: sql<number>`sum(ceil(${pertes.quantite}::numeric / ${produits.piecesParUnite}))::int` })
          .from(pertes)
          .innerJoin(produits, eq(produits.id, pertes.produitId))
          .where(inArray(pertes.lotId, liste.map((l) => l.lot.id)))
          .groupBy(pertes.lotId)
      : [];
    return liste.map(({ lot, produit }) => {
      const perduUnites = perdus.find((p) => p.lotId === lot.id)?.unites ?? 0;
      return { lot, produit, perduUnites, ...detailLot({ ...lot, perduUnites }) };
    });
  }

  private async paiementsDe(ids: number[]) {
    if (ids.length === 0) return [];
    return this.db
      .select()
      .from(paiementsFournisseurs)
      .where(inArray(paiementsFournisseurs.fournisseurId, ids))
      .orderBy(desc(paiementsFournisseurs.payeLe), desc(paiementsFournisseurs.id));
  }

  async lister() {
    const liste = await this.db.select(infos).from(fournisseurs).orderBy(asc(fournisseurs.nom));
    const ids = liste.map((f) => f.id);
    const [tousLots, tousPaiements, derniers] = await Promise.all([
      this.lotsDe(ids),
      this.paiementsDe(ids),
      // Dernier prix d'achat par fournisseur et produit, proposé à la prochaine entrée de stock.
      ids.length
        ? this.db
            .selectDistinctOn([lots.fournisseurId, lots.produitId], { fournisseurId: lots.fournisseurId, produitId: lots.produitId, prix: lots.prixAchatFcfa })
            .from(lots)
            .where(isNotNull(lots.prixAchatFcfa))
            .orderBy(lots.fournisseurId, lots.produitId, desc(lots.collecteLe))
        : Promise.resolve([]),
    ]);
    return liste.map((f) => {
      const ls = tousLots.filter((l) => l.lot.fournisseurId === f.id);
      return {
        ...f,
        situation: situationFournisseur(
          ls.map((l) => ({ ...l.lot, perduUnites: l.perduUnites })),
          tousPaiements.filter((p) => p.fournisseurId === f.id).map((p) => p.montantFcfa),
        ),
        derniersPrix: Object.fromEntries(derniers.filter((d) => d.fournisseurId === f.id).map((d) => [d.produitId, d.prix])),
      };
    });
  }

  async detail(id: number) {
    const [f] = await this.db.select(infos).from(fournisseurs).where(eq(fournisseurs.id, id));
    if (!f) throw new NotFoundException('Fournisseur introuvable');
    const [ls, ps] = await Promise.all([this.lotsDe([id]), this.paiementsDe([id])]);
    return {
      fournisseur: f,
      situation: situationFournisseur(ls.map((l) => ({ ...l.lot, perduUnites: l.perduUnites })), ps.map((p) => p.montantFcfa)),
      livraisons: ls.map((l) => ({
        id: l.lot.id,
        code: l.lot.code,
        date: l.lot.collecteLe,
        produit: `${l.produit.nom} · ${l.produit.format}`,
        quantite: l.lot.quantiteInitiale,
        prixAchatFcfa: l.lot.prixAchatFcfa,
        vendu: l.vendu,
        enStock: l.enStock,
        perdu: l.perdu,
      })),
      paiements: ps.map(({ id: pid, montantFcfa, mode, reference, payeLe, note }) => ({ id: pid, montantFcfa, mode, reference, payeLe, note })),
    };
  }

  async creer(d: z.infer<typeof nouveauFournisseurSchema>) {
    const [tel] = await this.db.select({ id: fournisseurs.id }).from(fournisseurs).where(eq(fournisseurs.telephone, d.telephone));
    if (tel) throw new ConflictException('Un fournisseur a déjà ce numéro de téléphone');
    if (d.identifiant) {
      const [pris] = await this.db.select({ id: fournisseurs.id }).from(fournisseurs).where(eq(fournisseurs.identifiant, d.identifiant));
      if (pris) throw new ConflictException(`L'identifiant « ${d.identifiant} » est déjà pris`);
      if (!d.motDePasse) throw new BadRequestException('Choisissez un mot de passe pour le portail');
    }
    const { motDePasse: mdp, ...reste } = d;
    const [f] = await this.db
      .insert(fournisseurs)
      .values({
        ...reste,
        ...(d.identifiant && mdp ? { motDePasseHash: await hacherMotDePasse(mdp), portailActif: true } : {}),
      })
      .returning(infos);
    return f;
  }

  async modifier(id: number, d: z.infer<typeof modifFournisseurSchema>) {
    const { motDePasse: mdp, ...reste } = d;
    if (d.identifiant) {
      const [pris] = await this.db.select({ id: fournisseurs.id }).from(fournisseurs).where(eq(fournisseurs.identifiant, d.identifiant));
      if (pris && pris.id !== id) throw new ConflictException(`L'identifiant « ${d.identifiant} » est déjà pris`);
    }
    const champs = { ...reste, ...(mdp ? { motDePasseHash: await hacherMotDePasse(mdp), portailActif: true } : {}) };
    if (Object.keys(champs).length === 0) throw new BadRequestException('Rien à modifier');
    const [f] = await this.db.update(fournisseurs).set(champs).where(eq(fournisseurs.id, id)).returning(infos);
    if (!f) throw new NotFoundException('Fournisseur introuvable');
    return f;
  }

  async payer(id: number, d: z.infer<typeof paiementSchema>, par: string) {
    const [f] = await this.db.select({ id: fournisseurs.id }).from(fournisseurs).where(eq(fournisseurs.id, id));
    if (!f) throw new NotFoundException('Fournisseur introuvable');
    const [p] = await this.db
      .insert(paiementsFournisseurs)
      .values({ ...d, fournisseurId: id, payeLe: d.payeLe ?? jourActuel(this.config.TZ_ENTREPRISE), enregistrePar: par })
      .returning();
    return p;
  }

  async connexion(identifiantSaisi: string, mdp: string) {
    const [f] = await this.db.select().from(fournisseurs).where(eq(fournisseurs.identifiant, identifiantSaisi));
    if (!f || !f.actif || !f.portailActif || !f.motDePasseHash || !(await verifierMotDePasse(mdp, f.motDePasseHash))) {
      throw new UnauthorizedException('Identifiant ou mot de passe incorrect');
    }
    return f;
  }
}

@Controller('fournisseurs')
export class FournisseursController {
  constructor(@Inject(FournisseursService) private readonly service: FournisseursService) {}

  @Get()
  @UseGuards(ConnecteGuard)
  lister() {
    return this.service.lister();
  }

  @Get(':id')
  @UseGuards(ConnecteGuard)
  detail(@Param('id', ParseIntPipe) id: number) {
    return this.service.detail(id);
  }

  @Post()
  @UseGuards(AdminGuard)
  creer(@Body(new ZodPipe(nouveauFournisseurSchema)) d: z.infer<typeof nouveauFournisseurSchema>) {
    return this.service.creer(d);
  }

  @Patch(':id')
  @UseGuards(AdminGuard)
  modifier(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(modifFournisseurSchema)) d: z.infer<typeof modifFournisseurSchema>) {
    return this.service.modifier(id, d);
  }

  /** Paiements aux fournisseurs : réservés aux administrateurs. */
  @Post(':id/paiements')
  @UseGuards(AdminGuard)
  payer(@Req() req: unknown, @Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(paiementSchema)) d: z.infer<typeof paiementSchema>) {
    return this.service.payer(id, d, utilisateurDe(req).nom);
  }
}

type RequeteFournisseur = { headers: Record<string, string | undefined>; fournisseurId?: number };

@Injectable()
export class FournisseurGuard implements CanActivate {
  constructor(
    @Inject(JwtService) private readonly jwt: JwtService,
    @Inject(DB) private readonly db: Db,
  ) {}

  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<RequeteFournisseur>();
    const [type, jeton] = (req.headers.authorization ?? '').split(' ');
    if (type !== 'Bearer' || !jeton) throw new UnauthorizedException('Connexion requise');
    let p: { sub?: number; role?: string };
    try {
      p = await this.jwt.verifyAsync(jeton);
    } catch {
      throw new UnauthorizedException('Session expirée, reconnectez-vous');
    }
    if (p.role !== 'fournisseur' || !p.sub) throw new UnauthorizedException('Connexion requise');
    const [f] = await this.db.select({ actif: fournisseurs.actif, portail: fournisseurs.portailActif }).from(fournisseurs).where(eq(fournisseurs.id, p.sub));
    if (!f?.actif || !f.portail) throw new UnauthorizedException('Accès au portail désactivé');
    req.fournisseurId = p.sub;
    return true;
  }
}

@Controller('portail-fournisseur')
export class PortailFournisseurController {
  constructor(
    @Inject(FournisseursService) private readonly service: FournisseursService,
    @Inject(JwtService) private readonly jwt: JwtService,
  ) {}

  @Post('connexion')
  async connexion(@Body(new ZodPipe(connexionSchema)) d: z.infer<typeof connexionSchema>) {
    const f = await this.service.connexion(d.identifiant, d.motDePasse);
    return { jeton: await this.jwt.signAsync({ sub: f.id, nom: f.nom, role: 'fournisseur' }, { expiresIn: '30d' }) };
  }

  @Get('compte')
  @UseGuards(FournisseurGuard)
  compte(@Req() req: unknown) {
    return this.service.detail((req as RequeteFournisseur).fournisseurId!);
  }
}
