import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { and, asc, desc, eq, gt, inArray, isNull, lte, max, sql, SQL } from 'drizzle-orm';
import { z } from 'zod';
import { ConnecteGuard, EquipeGuard, utilisateurDe } from '../auth/auth';
import { Config } from '../config';
import { jourActuel, lendemain } from '../commun/dates';
import { CONFIG } from '../commun/tokens';
import { ZodPipe } from '../commun/zod.pipe';
import { DB, Db } from '../db/client';
import { clients, commandes, lignesCommande, livreurs, lots, produits, versementsLivreurs, zones } from '../db/schema';
import { NotificationsService } from '../notifications/notifications';
import { disponibilites, messageStockInsuffisant, verificationStockActive } from '../stock/disponibilite';

const telephone = z
  .string()
  .transform((t) => t.replace(/[\s.-]/g, ''))
  .pipe(z.string().regex(/^(\+223)?\d{8}$/, 'Numéro malien à 8 chiffres attendu'));

export const nouvelleCommandeSchema = z.object({
  client: z.object({
    nom: z.string().trim().min(2),
    telephone,
    quartier: z.string().trim().optional(),
  }),
  lignes: z
    .array(z.object({ produitId: z.number().int(), quantite: z.number().int().min(1).max(500) }))
    .min(1, 'Le panier est vide'),
  modePaiement: z.enum(['orange_money', 'moov_money', 'wave', 'especes']),
  dateLivraison: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  adresse: z.string().trim().max(300).optional(),
  note: z.string().trim().max(500).optional(),
  /** Quartier choisi dans la liste : donne les frais de livraison. */
  zoneId: z.number().int().positive().optional(),
});
export type NouvelleCommande = z.infer<typeof nouvelleCommandeSchema>;
/** Commande venant du site (paiement immédiat) ou du portail d'un grand client (à crédit). */
export type CommandeInterne = Omit<NouvelleCommande, 'modePaiement'> & {
  modePaiement: NouvelleCommande['modePaiement'] | 'credit';
  /** Crédit encore disponible pour un grand client (undefined = pas de limite). */
  creditDisponibleFcfa?: number;
  /** Grand client : livraison offerte à partir de ce nombre d'unités (null = toujours payante). */
  livraisonGratuiteDes?: number | null;
};

/** Frais de livraison d'une commande : ceux du quartier, sauf si la quantité atteint le seuil de gratuité. */
export function fraisDeLivraison(fraisZoneFcfa: number, quantiteTotale: number, livraisonGratuiteDes?: number | null) {
  if (livraisonGratuiteDes != null && quantiteTotale >= livraisonGratuiteDes) return 0;
  return fraisZoneFcfa;
}

const statutSchema = z.object({
  statut: z.enum(['a_preparer', 'en_route', 'livree', 'annulee']).optional(),
  statutPaiement: z.enum(['en_attente', 'paye']).optional(),
  /** Attribuer la livraison à un livreur (null = retirer). */
  livreurId: z.number().int().positive().nullable().optional(),
  encaisseFcfa: z.number().int().min(0).nullable().optional(),
  payeeALaLivraison: z.boolean().optional(),
});

/** Texte de la notification envoyée à l'équipe pour une nouvelle commande. */
export function messageNouvelleCommande(id: number, d: CommandeInterne, resume: string[], totalFcfa: number) {
  const qui =
    (d.client.quartier ? `${d.client.nom} (${d.client.quartier})` : d.client.nom) +
    (d.modePaiement === 'credit' ? ' · grand client, à crédit' : '');
  const total = `${totalFcfa.toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ')} FCFA`;
  return {
    titre: `Nouvelle commande n° ${id}`,
    corps: `${qui} · ${resume.join(', ')} · ${total}`,
    url: '/gestion/commandes',
    tag: `commande-${id}`,
  };
}

@Injectable()
export class CommandesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  async creer(d: CommandeInterne) {
    const resultat = await this.enregistrer(d);
    // Prévenir l'équipe sans faire attendre le client.
    void this.notifications.envoyerATous(messageNouvelleCommande(resultat.id, d, resultat.resume, resultat.totalFcfa));
    const { resume: _r, ...public_ } = resultat;
    return public_;
  }

  private async enregistrer(d: CommandeInterne) {
    const ids = [...new Set(d.lignes.map((l) => l.produitId))];
    const trouves = await this.db.select().from(produits).where(inArray(produits.id, ids));
    const parId = new Map(trouves.map((p) => [p.id, p]));

    const lignes = d.lignes.map((l) => {
      const p = parId.get(l.produitId);
      if (!p || !p.actif) throw new BadRequestException(`Produit ${l.produitId} indisponible`);
      if (p.prixFcfa == null) throw new BadRequestException(`Le prix de « ${p.nom} » n'est pas encore fixé`);
      return { ...l, prixUnitaireFcfa: p.prixFcfa, coutUnitaireFcfa: p.coutFcfa };
    });
    if (await verificationStockActive(this.db)) {
      const demandes = new Map<number, number>();
      for (const l of d.lignes) demandes.set(l.produitId, (demandes.get(l.produitId) ?? 0) + l.quantite);
      const dispo = await disponibilites(this.db, ids);
      const message = messageStockInsuffisant(
        [...demandes].map(([produitId, quantite]) => {
          const p = parId.get(produitId)!;
          return { produitId, quantite, nom: `${p.nom} ${p.format}` };
        }),
        dispo,
      );
      if (message) throw new BadRequestException(message);
    }
    const total = lignes.reduce((s, l) => s + l.prixUnitaireFcfa * l.quantite, 0);
    if (d.creditDisponibleFcfa !== undefined && total > d.creditDisponibleFcfa) {
      const dispo = Math.max(0, d.creditDisponibleFcfa).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ');
      throw new BadRequestException(
        `Cette commande dépasse votre crédit disponible (${dispo} FCFA). Réglez une partie de votre compte ou contactez Sylla Ferme.`,
      );
    }
    const dateLivraison = d.dateLivraison ?? lendemain(jourActuel(this.config.TZ_ENTREPRISE));
    let fraisLivraisonFcfa = 0;
    let quartier = d.client.quartier;
    if (d.zoneId) {
      const [z] = await this.db.select().from(zones).where(eq(zones.id, d.zoneId));
      if (!z || !z.actif) throw new BadRequestException("Ce quartier n'est pas livré");
      const quantite = d.lignes.reduce((n, l) => n + l.quantite, 0);
      fraisLivraisonFcfa = fraisDeLivraison(z.fraisFcfa, quantite, d.livraisonGratuiteDes);
      quartier = quartier || z.nom;
    }
    const client = { ...d.client, quartier };

    return this.db.transaction(async (tx) => {
      const [clientEnregistre] = await tx
        .insert(clients)
        .values(client)
        .onConflictDoUpdate({
          target: clients.telephone,
          set: { nom: client.nom, quartier: client.quartier ?? sql`${clients.quartier}` },
        })
        .returning();
      const [commande] = await tx
        .insert(commandes)
        .values({
          clientId: clientEnregistre.id,
          modePaiement: d.modePaiement,
          zoneId: d.zoneId,
          fraisLivraisonFcfa,
          totalFcfa: total,
          dateLivraison,
          adresse: d.adresse,
          note: d.note,
        })
        .returning();
      await tx.insert(lignesCommande).values(lignes.map((l) => ({ ...l, commandeId: commande.id })));
      const resume = lignes.map((l) => {
        const p = parId.get(l.produitId)!;
        return `${l.quantite} × ${p.nom} ${p.format}`;
      });
      return { id: commande.id, totalFcfa: total, fraisLivraisonFcfa, dateLivraison, modePaiement: d.modePaiement, resume };
    });
  }

  async lister(date?: string) {
    const jour = date ?? jourActuel(this.config.TZ_ENTREPRISE);
    return this.listerOu(eq(commandes.dateLivraison, jour));
  }

  /** Nouvelles commandes : pas encore de livreur et pas encore parties, toutes dates confondues. */
  aAttribuer() {
    return this.listerOu(and(eq(commandes.statut, 'a_preparer'), isNull(commandes.livreurId))!);
  }

  /**
   * Compteur pour la cloche de la Gestion.
   * Équipe : commandes à attribuer et n° de la dernière commande (pour sonner quand il y en a une nouvelle).
   * Livreur : ses livraisons du jour (et en retard) pas encore faites.
   */
  async compteur(utilisateurId: number, role: string) {
    // « version » change dès qu'une commande est créée ou modifiée : les pages se mettent alors à jour toutes seules.
    const version = sql<string>`coalesce(max(greatest(${commandes.creeLe}, coalesce(${commandes.modifieeLe}, ${commandes.creeLe})))::text, '') || ':' || count(*)::text`;
    if (role === 'livreur') {
      const [l] = await this.db.select({ id: livreurs.id }).from(livreurs).where(eq(livreurs.utilisateurId, utilisateurId));
      if (!l) return { nombre: 0, derniereId: 0, version: '' };
      const [r] = await this.db
        .select({ n: sql<number>`count(*)::int`, d: max(commandes.id) })
        .from(commandes)
        .where(
          and(
            eq(commandes.livreurId, l.id),
            inArray(commandes.statut, ['a_preparer', 'en_route']),
            lte(commandes.dateLivraison, lendemain(jourActuel(this.config.TZ_ENTREPRISE))),
          ),
        );
      const [v] = await this.db.select({ v: version }).from(commandes).where(eq(commandes.livreurId, l.id));
      return { nombre: r?.n ?? 0, derniereId: r?.d ?? 0, version: v?.v ?? '' };
    }
    const [r] = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(commandes)
      .where(and(eq(commandes.statut, 'a_preparer'), isNull(commandes.livreurId)));
    const [d] = await this.db.select({ d: max(commandes.id), v: version }).from(commandes);
    const [vv] = await this.db.select({ v: sql<string>`coalesce(max(${versementsLivreurs.id})::text, '0')` }).from(versementsLivreurs);
    return { nombre: r?.n ?? 0, derniereId: d?.d ?? 0, version: `${d?.v ?? ''}:${vv?.v ?? ''}` };
  }

  private async listerOu(filtre: SQL) {
    const liste = await this.db
      .select({ commande: commandes, client: clients, livreur: { id: livreurs.id, nom: livreurs.nom, type: livreurs.type } })
      .from(commandes)
      .innerJoin(clients, eq(clients.id, commandes.clientId))
      .leftJoin(livreurs, eq(livreurs.id, commandes.livreurId))
      .where(filtre)
      .orderBy(desc(commandes.creeLe));
    if (liste.length === 0) return [];
    const lignes = await this.db
      .select({ ligne: lignesCommande, produit: produits })
      .from(lignesCommande)
      .innerJoin(produits, eq(produits.id, lignesCommande.produitId))
      .where(inArray(lignesCommande.commandeId, liste.map((l) => l.commande.id)));
    return liste.map(({ commande, client, livreur }) => ({
      ...commande,
      livreur,
      client: { id: client.id, nom: client.nom, telephone: client.telephone, quartier: client.quartier, grandClient: client.grandClient },
      lignes: lignes
        .filter((l) => l.ligne.commandeId === commande.id)
        .map((l) => ({
          id: l.ligne.id,
          produitId: l.produit.id,
          nom: l.produit.nom,
          format: l.produit.format,
          quantite: l.ligne.quantite,
          prixUnitaireFcfa: l.ligne.prixUnitaireFcfa,
        })),
    }));
  }

  async changerStatut(id: number, d: z.infer<typeof statutSchema>, par: string) {
    const resultat = await this.db.transaction(async (tx) => {
      const [avant] = await tx.select().from(commandes).where(eq(commandes.id, id)).for('update');
      if (!avant) throw new NotFoundException('Commande introuvable');
      const [apres] = await tx
        .update(commandes)
        .set({
          ...d,
          ...(d.statut === 'livree' && avant.statut !== 'livree' ? { livreeLe: new Date() } : {}),
          modifieePar: par,
          modifieeLe: new Date(),
        })
        .where(eq(commandes.id, id))
        .returning();

      // À la livraison, on retire les produits du stock, en commençant
      // par les lots qui expirent le plus tôt.
      if (d.statut === 'livree' && avant.statut !== 'livree') {
        const lignes = await tx.select().from(lignesCommande).where(eq(lignesCommande.commandeId, id));
        for (const l of lignes) {
          let reste = l.quantite;
          const dispo = await tx
            .select()
            .from(lots)
            .where(and(eq(lots.produitId, l.produitId), gt(lots.quantiteRestante, 0)))
            .orderBy(asc(lots.expireLe))
            .for('update');
          for (const lot of dispo) {
            if (reste <= 0) break;
            const pris = Math.min(reste, lot.quantiteRestante);
            await tx
              .update(lots)
              .set({ quantiteRestante: lot.quantiteRestante - pris })
              .where(eq(lots.id, lot.id));
            reste -= pris;
          }
        }
      }
      return { avant, apres };
    });
    const { avant, apres } = resultat;
    if (apres.livreurId && apres.livreurId !== avant.livreurId) void this.prevenirLivreur(apres.id, apres.livreurId);
    return apres;
  }

  /** Notification au livreur quand une livraison lui est attribuée. */
  private async prevenirLivreur(commandeId: number, livreurId: number) {
    const [l] = await this.db.select().from(livreurs).where(eq(livreurs.id, livreurId));
    if (!l?.utilisateurId) return;
    const [c] = await this.db
      .select({ nom: clients.nom, quartier: clients.quartier })
      .from(commandes)
      .innerJoin(clients, eq(clients.id, commandes.clientId))
      .where(eq(commandes.id, commandeId));
    await this.notifications.envoyerATous(
      {
        titre: `Livraison n° ${commandeId}`,
        corps: `${c?.nom ?? 'Client'}${c?.quartier ? ` · ${c.quartier}` : ''}`,
        url: '/gestion/livraisons',
        tag: `livraison-${commandeId}`,
      },
      l.utilisateurId,
    );
  }
}

@Controller('commandes')
export class CommandesController {
  constructor(@Inject(CommandesService) private readonly service: CommandesService) {}

  /** Public : un client passe commande depuis le site. */
  @Post()
  creer(@Body(new ZodPipe(nouvelleCommandeSchema)) d: NouvelleCommande) {
    return this.service.creer(d);
  }

  @Get()
  @UseGuards(ConnecteGuard)
  lister(@Query('date') date?: string) {
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException('Date AAAA-MM-JJ attendue');
    return this.service.lister(date);
  }

  @Get('a-attribuer')
  @UseGuards(ConnecteGuard)
  aAttribuer() {
    return this.service.aAttribuer();
  }

  @Get('compteur')
  @UseGuards(EquipeGuard)
  compteur(@Req() req: unknown) {
    const u = utilisateurDe(req);
    return this.service.compteur(u.id, u.role);
  }

  @Patch(':id')
  @UseGuards(ConnecteGuard)
  changerStatut(
    @Req() req: unknown,
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(statutSchema)) d: z.infer<typeof statutSchema>,
  ) {
    return this.service.changerStatut(id, d, utilisateurDe(req).nom);
  }
}
