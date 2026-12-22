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
import { and, asc, desc, eq, gte, inArray, ne } from 'drizzle-orm';
import { z } from 'zod';
import { AdminGuard, ConnecteGuard, hacherMotDePasse, utilisateurDe, verifierMotDePasse } from '../auth/auth';
import { CommandesService } from '../commandes/commandes';
import { jourActuel } from '../commun/dates';
import { CONFIG } from '../commun/tokens';
import { ZodPipe } from '../commun/zod.pipe';
import { Config } from '../config';
import { DB, Db } from '../db/client';
import { clients, commandes, lignesCommande, produits, reglements, zones } from '../db/schema';
import { Echeance, releve, situationCompte } from './compte';

const telephone = z
  .string()
  .transform((t) => t.replace(/[\s.-]/g, '').replace(/^\+223/, ''))
  .pipe(z.string().regex(/^\d{8}$/, 'Numéro malien à 8 chiffres attendu'));
const identifiant = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{3,30}$/, "L'identifiant : 3 à 30 lettres sans accent, chiffres, point ou tiret");
const echeance = z.enum(['jour', 'semaine', 'mois']);
const plafond = z.number().int().positive().nullable();
const zoneId = z.number().int().positive().nullable();
const seuilGratuite = z.number().int().positive('Le nombre d\'unités doit être positif').nullable();

export const nouveauGrandClientSchema = z.object({
  nom: z.string().trim().min(2).max(100),
  telephone,
  quartier: z.string().trim().max(100).optional(),
  /** Accès au portail : facultatif, peut être donné plus tard. L'identifiant et le mot de passe vont ensemble. */
  identifiant: identifiant.optional(),
  motDePasse: z.string().min(8, 'Le mot de passe doit faire au moins 8 caractères').max(200).optional(),
  echeance: echeance.default('semaine'),
  plafondFcfa: plafond.default(null),
  zoneId: zoneId.default(null),
  livraisonGratuiteDes: seuilGratuite.default(null),
}).refine((d) => !d.identifiant === !d.motDePasse, "Pour ouvrir le portail, remplissez l'identifiant et le mot de passe (ou laissez les deux vides)");
export const modifGrandClientSchema = z.object({
  nom: z.string().trim().min(2).max(100).optional(),
  quartier: z.string().trim().max(100).optional(),
  echeance: echeance.optional(),
  plafondFcfa: plafond.optional(),
  zoneId: zoneId.optional(),
  livraisonGratuiteDes: seuilGratuite.optional(),
  portailActif: z.boolean().optional(),
  identifiant: identifiant.optional(),
  motDePasse: z.string().min(8, 'Le mot de passe doit faire au moins 8 caractères').max(200).optional(),
});
export const reglementSchema = z.object({
  montantFcfa: z.number().int().positive('Le montant doit être positif'),
  mode: z.enum(['especes', 'virement', 'cheque', 'orange_money', 'moov_money', 'wave']),
  reference: z.string().trim().max(100).optional(),
  recuLe: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  note: z.string().trim().max(300).optional(),
});
const connexionSchema = z.object({ identifiant: z.string().trim().toLowerCase(), motDePasse: z.string().min(1) });
const commandePortailSchema = z.object({
  lignes: z
    .array(z.object({ produitId: z.number().int(), quantite: z.number().int().min(1).max(5000) }))
    .min(1, 'Le panier est vide'),
  dateLivraison: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  adresse: z.string().trim().max(300).optional(),
  note: z.string().trim().max(500).optional(),
});

const MODES: Record<z.infer<typeof reglementSchema>['mode'], string> = {
  especes: 'Espèces',
  virement: 'Virement',
  cheque: 'Chèque',
  orange_money: 'Orange Money',
  moov_money: 'Moov Money',
  wave: 'Wave',
};

const infosClient = {
  id: clients.id,
  nom: clients.nom,
  telephone: clients.telephone,
  quartier: clients.quartier,
  identifiant: clients.identifiant,
  echeance: clients.echeance,
  plafondFcfa: clients.plafondFcfa,
  zoneId: clients.zoneId,
  livraisonGratuiteDes: clients.livraisonGratuiteDes,
  portailActif: clients.portailActif,
};

@Injectable()
export class GrandsClientsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(CommandesService) private readonly commandesService: CommandesService,
  ) {}

  private aujourdhui() {
    return jourActuel(this.config.TZ_ENTREPRISE);
  }

  private async client(id: number) {
    const [c] = await this.db.select(infosClient).from(clients).where(and(eq(clients.id, id), eq(clients.grandClient, true)));
    if (!c) throw new NotFoundException('Grand client introuvable');
    return c;
  }

  private async mouvements(clientIds: number[]) {
    if (clientIds.length === 0) return { cmd: [], reg: [] };
    const lues = await this.db
      .select({ id: commandes.id, clientId: commandes.clientId, livraison: commandes.dateLivraison, creeLe: commandes.creeLe, totalFcfa: commandes.totalFcfa, venteDirecte: commandes.venteDirecte })
      .from(commandes)
      .where(and(inArray(commandes.clientId, clientIds), eq(commandes.modePaiement, 'credit'), ne(commandes.statut, 'annulee')));
    // La dette compte à partir du jour de la commande.
    const cmd = lues.map((c) => ({ ...c, date: jourActuel(this.config.TZ_ENTREPRISE, c.creeLe) }));
    const reg = await this.db
      .select()
      .from(reglements)
      .where(inArray(reglements.clientId, clientIds))
      .orderBy(asc(reglements.recuLe), asc(reglements.id));
    return { cmd, reg };
  }

  async situation(id: number) {
    const c = await this.client(id);
    const { cmd, reg } = await this.mouvements([id]);
    return {
      client: c,
      situation: situationCompte(
        cmd,
        reg.map((r) => ({ id: r.id, date: r.recuLe, montantFcfa: r.montantFcfa })),
        c.echeance as Echeance | null,
        c.plafondFcfa,
        this.aujourdhui(),
      ),
    };
  }

  async lister() {
    const liste = await this.db.select(infosClient).from(clients).where(eq(clients.grandClient, true)).orderBy(asc(clients.nom));
    const { cmd, reg } = await this.mouvements(liste.map((c) => c.id));
    const jour = this.aujourdhui();
    return liste.map((c) => ({
      ...c,
      situation: situationCompte(
        cmd.filter((x) => x.clientId === c.id),
        reg.filter((r) => r.clientId === c.id).map((r) => ({ id: r.id, date: r.recuLe, montantFcfa: r.montantFcfa })),
        c.echeance as Echeance | null,
        c.plafondFcfa,
        jour,
      ),
    }));
  }

  async releve(id: number) {
    const { client, situation } = await this.situation(id);
    const { cmd, reg } = await this.mouvements([id]);
    return {
      client,
      situation,
      lignes: releve(
        cmd.map((c) => ({ ...c, libelle: c.venteDirecte ? `Vente n° ${c.id}` : `Commande n° ${c.id} (livraison ${c.livraison.split('-').reverse().join('/')})` })),
        reg.map((r) => ({
          id: r.id,
          date: r.recuLe,
          montantFcfa: r.montantFcfa,
          libelle: `Règlement ${MODES[r.mode]}${r.reference ? ` (${r.reference})` : ''}`,
        })),
      )
        .reverse()
        // Détail du règlement pour le bouton « Modifier ».
        .map((l) => {
          const r = l.type === 'reglement' ? reg.find((x) => x.id === l.id) : undefined;
          return r ? { ...l, reglement: { montantFcfa: r.montantFcfa, mode: r.mode, reference: r.reference, recuLe: r.recuLe, note: r.note } } : l;
        }),
    };
  }

  private async verifierZone(id: number | null | undefined) {
    if (id == null) return;
    const [z] = await this.db.select({ id: zones.id }).from(zones).where(eq(zones.id, id));
    if (!z) throw new BadRequestException('Quartier de livraison introuvable');
  }

  private async verifierIdentifiant(voulu: string | undefined, clientId?: number) {
    if (!voulu) return;
    const [pris] = await this.db.select({ id: clients.id }).from(clients).where(eq(clients.identifiant, voulu));
    if (pris && pris.id !== clientId) throw new ConflictException(`L'identifiant « ${voulu} » est déjà pris`);
  }

  /** Frais du quartier du client et seuil de gratuité, pour l'afficher sur le portail. */
  async livraison(id: number) {
    const c = await this.client(id);
    if (c.zoneId == null) return { quartier: null, fraisFcfa: 0, gratuiteDes: c.livraisonGratuiteDes };
    const [z] = await this.db.select().from(zones).where(eq(zones.id, c.zoneId));
    return { quartier: z?.nom ?? null, fraisFcfa: z?.actif ? z.fraisFcfa : 0, gratuiteDes: c.livraisonGratuiteDes };
  }

  async creer(d: z.infer<typeof nouveauGrandClientSchema>) {
    await this.verifierZone(d.zoneId);
    const [existant] = await this.db.select().from(clients).where(eq(clients.telephone, d.telephone));
    await this.verifierIdentifiant(d.identifiant, existant?.id);
    const valeurs = {
      nom: d.nom,
      quartier: d.quartier,
      grandClient: true,
      echeance: d.echeance,
      plafondFcfa: d.plafondFcfa,
      zoneId: d.zoneId,
      livraisonGratuiteDes: d.livraisonGratuiteDes,
      // Sans identifiant, le client n'a pas de portail (et garde celui qu'il avait déjà).
      ...(d.identifiant && d.motDePasse ? { identifiant: d.identifiant, motDePasseHash: await hacherMotDePasse(d.motDePasse), portailActif: true } : {}),
    };
    // Un client qui commandait déjà sur le site garde son historique.
    const [c] = existant
      ? await this.db.update(clients).set(valeurs).where(eq(clients.id, existant.id)).returning(infosClient)
      : await this.db.insert(clients).values({ ...valeurs, telephone: d.telephone }).returning(infosClient);
    return c;
  }

  async modifier(id: number, d: z.infer<typeof modifGrandClientSchema>) {
    const c0 = await this.client(id);
    await this.verifierZone(d.zoneId);
    await this.verifierIdentifiant(d.identifiant, id);
    if (d.portailActif && !(d.identifiant ?? c0.identifiant)) throw new BadRequestException("Donnez d'abord un identifiant et un mot de passe à ce client");
    if (d.identifiant && !c0.identifiant && !d.motDePasse) throw new BadRequestException('Donnez aussi un mot de passe');
    const { motDePasse, ...reste } = d;
    const champs = { ...reste, ...(motDePasse ? { motDePasseHash: await hacherMotDePasse(motDePasse) } : {}) };
    if (Object.keys(champs).length === 0) throw new BadRequestException('Rien à modifier');
    const [c] = await this.db.update(clients).set(champs).where(eq(clients.id, id)).returning(infosClient);
    return c;
  }

  async regler(id: number, d: z.infer<typeof reglementSchema>, par: string) {
    await this.client(id);
    const [r] = await this.db
      .insert(reglements)
      .values({ ...d, clientId: id, recuLe: d.recuLe ?? this.aujourdhui(), enregistrePar: par })
      .returning();
    return r;
  }

  // ---- Portail du client ----

  async connexion(identifiantSaisi: string, motDePasse: string) {
    const [c] = await this.db.select().from(clients).where(eq(clients.identifiant, identifiantSaisi));
    if (!c || !c.grandClient || !c.portailActif || !c.motDePasseHash || !(await verifierMotDePasse(motDePasse, c.motDePasseHash))) {
      throw new UnauthorizedException('Identifiant ou mot de passe incorrect');
    }
    return c;
  }

  async commandesDuClient(id: number) {
    const depuis = new Date(Date.now() - 90 * 86400_000).toISOString().slice(0, 10);
    const liste = await this.db
      .select()
      .from(commandes)
      .where(and(eq(commandes.clientId, id), gte(commandes.dateLivraison, depuis)))
      .orderBy(desc(commandes.dateLivraison), desc(commandes.id));
    if (liste.length === 0) return [];
    const lignes = await this.db
      .select({ commandeId: lignesCommande.commandeId, quantite: lignesCommande.quantite, prix: lignesCommande.prixUnitaireFcfa, nom: produits.nom, format: produits.format })
      .from(lignesCommande)
      .innerJoin(produits, eq(produits.id, lignesCommande.produitId))
      .where(inArray(lignesCommande.commandeId, liste.map((c) => c.id)));
    return liste.map((c) => ({
      id: c.id,
      dateLivraison: c.dateLivraison,
      statut: c.statut,
      totalFcfa: c.totalFcfa,
      fraisLivraisonFcfa: c.fraisLivraisonFcfa,
      modePaiement: c.modePaiement,
      creeLe: c.creeLe,
      lignes: lignes.filter((l) => l.commandeId === c.id).map(({ commandeId: _c, ...l }) => l),
    }));
  }

  async commander(id: number, d: z.infer<typeof commandePortailSchema>) {
    const { client, situation } = await this.situation(id);
    return this.commandesService.creer({
      ...d,
      client: { nom: client.nom, telephone: client.telephone, quartier: client.quartier ?? undefined },
      modePaiement: 'credit',
      zoneId: client.zoneId ?? undefined,
      livraisonGratuiteDes: client.livraisonGratuiteDes,
      creditDisponibleFcfa: situation.creditDisponibleFcfa ?? undefined,
    });
  }
}

/** Gestion des grands clients par l'équipe. */
@Controller('grands-clients')
export class GrandsClientsController {
  constructor(@Inject(GrandsClientsService) private readonly service: GrandsClientsService) {}

  @Get()
  @UseGuards(ConnecteGuard)
  lister() {
    return this.service.lister();
  }

  @Get(':id/releve')
  @UseGuards(ConnecteGuard)
  releve(@Param('id', ParseIntPipe) id: number) {
    return this.service.releve(id);
  }

  @Post()
  @UseGuards(AdminGuard)
  creer(@Body(new ZodPipe(nouveauGrandClientSchema)) d: z.infer<typeof nouveauGrandClientSchema>) {
    return this.service.creer(d);
  }

  @Patch(':id')
  @UseGuards(AdminGuard)
  modifier(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(modifGrandClientSchema)) d: z.infer<typeof modifGrandClientSchema>) {
    return this.service.modifier(id, d);
  }

  /** L'équipe enregistre un règlement (espèces, virement, chèque, mobile money). */
  @Post(':id/reglements')
  @UseGuards(ConnecteGuard)
  regler(@Req() req: unknown, @Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(reglementSchema)) d: z.infer<typeof reglementSchema>) {
    return this.service.regler(id, d, utilisateurDe(req).nom);
  }
}

type RequeteClient = { headers: Record<string, string | undefined>; clientId?: number };

/** Portail : le grand client connecté. */
@Injectable()
export class ClientGuard implements CanActivate {
  constructor(
    @Inject(JwtService) private readonly jwt: JwtService,
    @Inject(DB) private readonly db: Db,
  ) {}

  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<RequeteClient>();
    const [type, jeton] = (req.headers.authorization ?? '').split(' ');
    if (type !== 'Bearer' || !jeton) throw new UnauthorizedException('Connexion requise');
    let p: { sub?: number; role?: string };
    try {
      p = await this.jwt.verifyAsync(jeton);
    } catch {
      throw new UnauthorizedException('Session expirée, reconnectez-vous');
    }
    if (p.role !== 'client' || !p.sub) throw new UnauthorizedException('Connexion requise');
    const [c] = await this.db.select({ actif: clients.portailActif }).from(clients).where(eq(clients.id, p.sub));
    if (!c?.actif) throw new UnauthorizedException('Accès au portail désactivé');
    req.clientId = p.sub;
    return true;
  }
}
const clientDe = (req: unknown) => (req as RequeteClient).clientId!;

@Controller('portail')
export class PortailController {
  constructor(
    @Inject(GrandsClientsService) private readonly service: GrandsClientsService,
    @Inject(JwtService) private readonly jwt: JwtService,
  ) {}

  @Post('connexion')
  async connexion(@Body(new ZodPipe(connexionSchema)) d: z.infer<typeof connexionSchema>) {
    const c = await this.service.connexion(d.identifiant, d.motDePasse);
    const jeton = await this.jwt.signAsync({ sub: c.id, nom: c.nom, role: 'client' }, { expiresIn: '30d' });
    return { jeton };
  }

  @Get('compte')
  @UseGuards(ClientGuard)
  async compte(@Req() req: unknown) {
    const [compte, livraison] = await Promise.all([this.service.releve(clientDe(req)), this.service.livraison(clientDe(req))]);
    return { ...compte, livraison };
  }

  @Get('commandes')
  @UseGuards(ClientGuard)
  commandes(@Req() req: unknown) {
    return this.service.commandesDuClient(clientDe(req));
  }

  @Post('commandes')
  @UseGuards(ClientGuard)
  commander(@Req() req: unknown, @Body(new ZodPipe(commandePortailSchema)) d: z.infer<typeof commandePortailSchema>) {
    return this.service.commander(clientDe(req), d);
  }
}
