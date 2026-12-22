import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { and, asc, eq, inArray, isNull, or } from 'drizzle-orm';
import { z } from 'zod';
import { AdminGuard, ConnecteGuard, EquipeGuard, hacherMotDePasse, IDENTIFIANT_PRINCIPAL, utilisateurDe } from '../auth/auth';
import { CommandesService } from '../commandes/commandes';
import { jourEffectif, jourEffectifEntre } from '../commandes/jour-effectif';
import { NotificationsService } from '../notifications/notifications';
import { fcfaTexte } from '../rapports/document';
import { jourActuel } from '../commun/dates';
import { CONFIG } from '../commun/tokens';
import { ZodPipe } from '../commun/zod.pipe';
import { Config } from '../config';
import { DB, Db } from '../db/client';
import { clients, commandes, lignesCommande, livreurs, produits, utilisateurs, versementsLivreurs, zones } from '../db/schema';
import { aEncaisser, situationLivreur } from './situation';

const jourSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date AAAA-MM-JJ attendue')
  .optional();
const telephone = z
  .string()
  .transform((t) => t.replace(/[\s.-]/g, '').replace(/^\+223/, ''))
  .pipe(z.string().regex(/^\d{8}$/, 'Numéro malien à 8 chiffres attendu'));

export const zoneSchema = z.object({
  nom: z.string().trim().min(2).max(80),
  fraisFcfa: z.number().int().min(0),
  actif: z.boolean().default(true),
});
const modifZoneSchema = z.object({ nom: z.string().trim().min(2).max(80).optional(), fraisFcfa: z.number().int().min(0).optional(), actif: z.boolean().optional() });

export const nouveauLivreurSchema = z.object({
  nom: z.string().trim().min(2).max(80),
  telephone,
  type: z.enum(['ferme', 'externe']).default('ferme'),
  /** Pour que le livreur voie ses livraisons dans l'application. */
  identifiant: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9._-]{3,30}$/, "L'identifiant : 3 à 30 lettres sans accent, chiffres, point ou tiret")
    .refine((v) => v !== IDENTIFIANT_PRINCIPAL, 'Identifiant réservé')
    .optional(),
  motDePasse: z.string().min(8, 'Le mot de passe doit faire au moins 8 caractères').max(200).optional(),
});
const compteLivreurSchema = z.object({
  identifiant: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9._-]{3,30}$/, "L'identifiant : 3 à 30 lettres sans accent, chiffres, point ou tiret"),
  motDePasse: z.string().min(8, 'Le mot de passe doit faire au moins 8 caractères').max(200).optional(),
});
/** Compare deux noms sans tenir compte des majuscules, accents et espaces en trop. */
export const memeNom = (a: string, b: string) => {
  const n = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  return n(a) === n(b);
};

const modifLivreurSchema = z.object({
  nom: z.string().trim().min(2).max(80).optional(),
  type: z.enum(['ferme', 'externe']).optional(),
  actif: z.boolean().optional(),
});
const versementSchema = z.object({ montantFcfa: z.number().int().positive(), jour: jourSchema });
const livraisonSchema = z.object({
  statut: z.enum(['en_route', 'livree']),
  /** Montant reçu du client à la livraison. */
  encaisseFcfa: z.number().int().min(0).optional(),
});

@Injectable()
export class LivreursService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(CommandesService) private readonly commandesService: CommandesService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  jour(j?: string) {
    return j ?? jourActuel(this.config.TZ_ENTREPRISE);
  }

  // ---- Zones ----
  zones(toutes = false) {
    const q = this.db.select().from(zones);
    return (toutes ? q : q.where(eq(zones.actif, true))).orderBy(asc(zones.nom));
  }
  async creerZone(d: z.infer<typeof zoneSchema>) {
    const [existe] = await this.db.select({ id: zones.id }).from(zones).where(eq(zones.nom, d.nom));
    if (existe) throw new ConflictException('Ce quartier existe déjà');
    const [z_] = await this.db.insert(zones).values(d).returning();
    return z_;
  }
  async modifierZone(id: number, d: z.infer<typeof modifZoneSchema>) {
    const [z_] = await this.db.update(zones).set(d).where(eq(zones.id, id)).returning();
    if (!z_) throw new NotFoundException('Quartier introuvable');
    return z_;
  }

  // ---- Livreurs ----
  lister() {
    return this.db
      .select({ id: livreurs.id, nom: livreurs.nom, telephone: livreurs.telephone, type: livreurs.type, actif: livreurs.actif, identifiant: utilisateurs.identifiant })
      .from(livreurs)
      .leftJoin(utilisateurs, eq(utilisateurs.id, livreurs.utilisateurId))
      .orderBy(asc(livreurs.nom));
  }

  async creer(d: z.infer<typeof nouveauLivreurSchema>) {
    const [tel] = await this.db.select({ id: livreurs.id }).from(livreurs).where(eq(livreurs.telephone, d.telephone));
    if (tel) throw new ConflictException('Un livreur a déjà ce numéro');
    let utilisateurId: number | undefined;
    if (d.identifiant) {
      const [pris] = await this.db.select().from(utilisateurs).where(eq(utilisateurs.identifiant, d.identifiant));
      if (pris) {
        // Compte déjà créé (souvent dans « Utilisateurs ») : on le réutilise s'il s'agit d'un compte livreur libre.
        if (pris.role !== 'livreur') throw new ConflictException(`L'identifiant « ${d.identifiant} » est déjà pris par un compte ${pris.role === 'admin' ? 'administrateur' : 'employé'}`);
        const [deja] = await this.db.select().from(livreurs).where(eq(livreurs.utilisateurId, pris.id));
        if (deja) throw new ConflictException(`Le compte « ${d.identifiant} » est déjà relié au livreur ${deja.nom}`);
        await this.db
          .update(utilisateurs)
          .set({ actif: true, ...(d.motDePasse ? { motDePasseHash: await hacherMotDePasse(d.motDePasse) } : {}) })
          .where(eq(utilisateurs.id, pris.id));
        utilisateurId = pris.id;
      } else {
        if (!d.motDePasse) throw new BadRequestException('Choisissez un mot de passe pour le livreur');
        const [u] = await this.db
          .insert(utilisateurs)
          .values({ nom: d.nom, identifiant: d.identifiant, role: 'livreur', motDePasseHash: await hacherMotDePasse(d.motDePasse) })
          .returning();
        utilisateurId = u.id;
      }
    }
    const [l] = await this.db.insert(livreurs).values({ nom: d.nom, telephone: d.telephone, type: d.type, utilisateurId }).returning();
    return l;
  }

  async modifier(id: number, d: z.infer<typeof modifLivreurSchema>) {
    const [l] = await this.db.update(livreurs).set(d).where(eq(livreurs.id, id)).returning();
    if (!l) throw new NotFoundException('Livreur introuvable');
    if (d.actif !== undefined && l.utilisateurId) {
      await this.db.update(utilisateurs).set({ actif: d.actif }).where(eq(utilisateurs.id, l.utilisateurId));
    }
    return l;
  }

  /** Situation de la journée de chaque livreur : courses, argent à encaisser, encaissé, versé. */
  async situation(j?: string) {
    const jour = this.jour(j);
    const liste = await this.db.select().from(livreurs).orderBy(asc(livreurs.nom));
    if (liste.length === 0) return { jour, livreurs: [] };
    const ids = liste.map((l) => l.id);
    const courses = await this.db
      .select()
      .from(commandes)
      .where(and(inArray(commandes.livreurId, ids), jourEffectifEntre(this.config.TZ_ENTREPRISE, jour, jour)));
    const versements = await this.db
      .select()
      .from(versementsLivreurs)
      .where(and(inArray(versementsLivreurs.livreurId, ids), eq(versementsLivreurs.jour, jour)));
    return {
      jour,
      livreurs: liste
        .map((l) => ({
          id: l.id,
          nom: l.nom,
          telephone: l.telephone,
          type: l.type,
          actif: l.actif,
          ...situationLivreur(
            courses.filter((c) => c.livreurId === l.id),
            versements.filter((v) => v.livreurId === l.id).map((v) => v.montantFcfa),
            l.type,
          ),
          versements: versements.filter((v) => v.livreurId === l.id).map((v) => ({ id: v.id, montantFcfa: v.montantFcfa, jour: v.jour, recuPar: v.recuPar })),
        }))
        .filter((l) => l.actif || l.courses > 0),
    };
  }

  async verser(id: number, d: z.infer<typeof versementSchema>, par: string) {
    const [l] = await this.db.select({ id: livreurs.id }).from(livreurs).where(eq(livreurs.id, id));
    if (!l) throw new NotFoundException('Livreur introuvable');
    const [v] = await this.db
      .insert(versementsLivreurs)
      .values({ livreurId: id, jour: this.jour(d.jour), montantFcfa: d.montantFcfa, recuPar: par })
      .returning();
    return v;
  }

  // ---- Côté livreur ----
  private async livreurDe(utilisateurId: number) {
    let [l] = await this.db.select().from(livreurs).where(eq(livreurs.utilisateurId, utilisateurId));
    const [u] = l || utilisateurId <= 0 ? [] : await this.db.select().from(utilisateurs).where(eq(utilisateurs.id, utilisateurId));
    if (!l && (utilisateurId <= 0 || (u && u.role !== 'livreur'))) {
      // Administrateur ou employé arrivé sur l'écran des livreurs (souvent par une notification « Livraison n° … »).
      throw new ForbiddenException(
        "Vous êtes connecté avec un compte de l'équipe, pas avec un compte livreur. Les livraisons de tous les livreurs sont dans « Commandes » et « Livreurs ».",
      );
    }
    if (!l) {
      // Compte créé dans « Utilisateurs » : on le relie au livreur qui porte le même nom, s'il n'y en a qu'un.
      const libres = u ? (await this.db.select().from(livreurs).where(isNull(livreurs.utilisateurId))).filter((x) => memeNom(x.nom, u.nom)) : [];
      if (libres.length === 1) {
        [l] = await this.db.update(livreurs).set({ utilisateurId }).where(eq(livreurs.id, libres[0].id)).returning();
      }
    }
    if (!l) {
      throw new ForbiddenException(
        "Ce compte n'est relié à aucun livreur. L'administrateur doit ouvrir le menu « Livreurs » et toucher « Relier un compte » à côté du livreur.",
      );
    }
    if (!l.actif) throw new ForbiddenException("Ce livreur est désactivé. Demandez à l'administrateur de le réactiver.");
    return l;
  }

  /** Comptes de rôle livreur qui ne sont reliés à aucun livreur. */
  async comptesLibres() {
    const lies = (await this.db.select({ u: livreurs.utilisateurId }).from(livreurs)).map((x) => x.u).filter((x): x is number => x != null);
    const comptes = await this.db
      .select({ id: utilisateurs.id, nom: utilisateurs.nom, identifiant: utilisateurs.identifiant })
      .from(utilisateurs)
      .where(eq(utilisateurs.role, 'livreur'));
    return comptes.filter((c) => !lies.includes(c.id));
  }

  /** Relier un livreur à un compte existant (de rôle livreur) ou lui créer un compte. */
  async relierCompte(id: number, d: z.infer<typeof compteLivreurSchema>) {
    const [l] = await this.db.select().from(livreurs).where(eq(livreurs.id, id));
    if (!l) throw new NotFoundException('Livreur introuvable');
    const [existant] = await this.db.select().from(utilisateurs).where(eq(utilisateurs.identifiant, d.identifiant));
    let utilisateurId: number;
    if (existant) {
      if (existant.role !== 'livreur') throw new ConflictException(`« ${d.identifiant} » est un compte ${existant.role === 'admin' ? 'administrateur' : 'employé'}, pas un compte livreur`);
      const [deja] = await this.db.select().from(livreurs).where(eq(livreurs.utilisateurId, existant.id));
      if (deja && deja.id !== id) throw new ConflictException(`Le compte « ${d.identifiant} » est déjà relié à ${deja.nom}`);
      utilisateurId = existant.id;
      await this.db
        .update(utilisateurs)
        .set({ actif: true, ...(d.motDePasse ? { motDePasseHash: await hacherMotDePasse(d.motDePasse) } : {}) })
        .where(eq(utilisateurs.id, existant.id));
    } else {
      if (!d.motDePasse) throw new BadRequestException('Choisissez un mot de passe (8 caractères ou plus) pour ce nouveau compte');
      const [u] = await this.db
        .insert(utilisateurs)
        .values({ nom: l.nom, identifiant: d.identifiant, role: 'livreur', motDePasseHash: await hacherMotDePasse(d.motDePasse) })
        .returning();
      utilisateurId = u.id;
    }
    await this.db.update(livreurs).set({ utilisateurId }).where(eq(livreurs.id, id));
    return { ok: true, identifiant: d.identifiant };
  }

  async mesLivraisons(utilisateurId: number, j?: string) {
    const l = await this.livreurDe(utilisateurId);
    const jour = this.jour(j);
    const liste = await this.db
      .select({ c: commandes, client: { nom: clients.nom, telephone: clients.telephone, quartier: clients.quartier }, zone: zones.nom })
      .from(commandes)
      .innerJoin(clients, eq(clients.id, commandes.clientId))
      .leftJoin(zones, eq(zones.id, commandes.zoneId))
      .where(and(eq(commandes.livreurId, l.id), or(eq(commandes.dateLivraison, jour), jourEffectifEntre(this.config.TZ_ENTREPRISE, jour, jour))))
      .orderBy(asc(commandes.id));
    const lignes = liste.length
      ? await this.db
          .select({ commandeId: lignesCommande.commandeId, quantite: lignesCommande.quantite, nom: produits.nom, format: produits.format })
          .from(lignesCommande)
          .innerJoin(produits, eq(produits.id, lignesCommande.produitId))
          .where(inArray(lignesCommande.commandeId, liste.map((x) => x.c.id)))
      : [];
    const versements = await this.db
      .select()
      .from(versementsLivreurs)
      .where(and(eq(versementsLivreurs.livreurId, l.id), eq(versementsLivreurs.jour, jour)));
    return {
      jour,
      livreur: { nom: l.nom, type: l.type },
      // L'argent compte le jour où la livraison a été faite.
      situation: situationLivreur(liste.map((x) => x.c).filter((c) => jourEffectif(c, this.config.TZ_ENTREPRISE) === jour), versements.map((v) => v.montantFcfa), l.type),
      livraisons: liste.map(({ c, client, zone }) => ({
        id: c.id,
        statut: c.statut,
        client: { ...client, nom: c.acheteurNom ?? client.nom },
        quartier: zone ?? client.quartier,
        adresse: c.adresse,
        note: c.note,
        modePaiement: c.modePaiement,
        statutPaiement: c.statutPaiement,
        totalFcfa: c.totalFcfa,
        fraisLivraisonFcfa: c.fraisLivraisonFcfa,
        aEncaisserFcfa: aEncaisser(c, l.type),
        encaisseFcfa: c.encaisseFcfa,
        lignes: lignes.filter((x) => x.commandeId === c.id).map(({ commandeId: _i, ...x }) => x),
      })),
    };
  }

  async majLivraison(utilisateurId: number, nomLivreur: string, id: number, d: z.infer<typeof livraisonSchema>) {
    const l = await this.livreurDe(utilisateurId);
    const [c] = await this.db.select().from(commandes).where(eq(commandes.id, id));
    if (!c || c.livreurId !== l.id) throw new NotFoundException("Cette livraison ne vous est pas attribuée");
    if (c.statut === 'livree' || c.statut === 'annulee') throw new BadRequestException('Cette commande est déjà terminée');
    const du = aEncaisser(c, l.type);
    const encaisse = d.statut === 'livree' ? (d.encaisseFcfa ?? du) : undefined;
    const resultat = await this.commandesService.changerStatut(
      id,
      {
        statut: d.statut,
        ...(encaisse !== undefined ? { encaisseFcfa: encaisse } : {}),
        // Payé en espèces à la livraison : la commande est réglée.
        ...(d.statut === 'livree' && c.modePaiement !== 'credit' && encaisse !== undefined && encaisse >= du && du > 0 ? { statutPaiement: 'paye' as const, payeeALaLivraison: true } : {}),
      },
      nomLivreur,
    );
    if (d.statut === 'livree') {
      const [client] = await this.db.select({ nom: clients.nom }).from(clients).where(eq(clients.id, c.clientId));
      void this.notifications.envoyerATous({
        titre: `Livrée : commande n° ${id}`,
        corps: `${l.nom} a livré ${client?.nom ?? 'le client'}${encaisse ? ` · encaissé ${fcfaTexte(encaisse)}` : ''}`,
        url: '/gestion/commandes',
        tag: `livree-${id}`,
      });
    }
    return resultat;
  }
}

@Controller()
export class LivreursController {
  constructor(@Inject(LivreursService) private readonly service: LivreursService) {}

  /** Public : quartiers livrés et frais, pour le formulaire de commande. */
  @Get('zones')
  zones() {
    return this.service.zones();
  }

  @Get('zones/toutes')
  @UseGuards(ConnecteGuard)
  toutesZones() {
    return this.service.zones(true);
  }

  @Post('zones')
  @UseGuards(AdminGuard)
  creerZone(@Body(new ZodPipe(zoneSchema)) d: z.infer<typeof zoneSchema>) {
    return this.service.creerZone(d);
  }

  @Patch('zones/:id')
  @UseGuards(AdminGuard)
  modifierZone(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(modifZoneSchema)) d: z.infer<typeof modifZoneSchema>) {
    return this.service.modifierZone(id, d);
  }

  @Get('livreurs')
  @UseGuards(ConnecteGuard)
  lister() {
    return this.service.lister();
  }

  @Get('livreurs/situation')
  @UseGuards(ConnecteGuard)
  situation(@Query('jour', new ZodPipe(jourSchema)) jour?: string) {
    return this.service.situation(jour);
  }

  @Post('livreurs')
  @UseGuards(AdminGuard)
  creer(@Body(new ZodPipe(nouveauLivreurSchema)) d: z.infer<typeof nouveauLivreurSchema>) {
    return this.service.creer(d);
  }

  @Get('livreurs/comptes-libres')
  @UseGuards(AdminGuard)
  comptesLibres() {
    return this.service.comptesLibres();
  }

  @Put('livreurs/:id/compte')
  @UseGuards(AdminGuard)
  relierCompte(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(compteLivreurSchema)) d: z.infer<typeof compteLivreurSchema>) {
    return this.service.relierCompte(id, d);
  }

  @Patch('livreurs/:id')
  @UseGuards(AdminGuard)
  modifier(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(modifLivreurSchema)) d: z.infer<typeof modifLivreurSchema>) {
    return this.service.modifier(id, d);
  }

  /** L'argent remis par le livreur à la ferme. */
  @Post('livreurs/:id/versements')
  @UseGuards(ConnecteGuard)
  verser(@Req() req: unknown, @Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(versementSchema)) d: z.infer<typeof versementSchema>) {
    return this.service.verser(id, d, utilisateurDe(req).nom);
  }

  @Get('mes-livraisons')
  @UseGuards(EquipeGuard)
  mesLivraisons(@Req() req: unknown, @Query('jour', new ZodPipe(jourSchema)) jour?: string) {
    return this.service.mesLivraisons(utilisateurDe(req).id, jour);
  }

  @Patch('mes-livraisons/:id')
  @UseGuards(EquipeGuard)
  majLivraison(@Req() req: unknown, @Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(livraisonSchema)) d: z.infer<typeof livraisonSchema>) {
    const u = utilisateurDe(req);
    return this.service.majLivraison(u.id, u.nom, id, d);
  }
}
