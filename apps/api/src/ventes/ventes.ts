import { BadRequestException, Body, Controller, Get, Inject, Injectable, NotFoundException, Param, ParseIntPipe, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { ConnecteGuard, Utilisateur, utilisateurDe } from '../auth/auth';
import { fraisDeLivraison } from '../commandes/commandes';
import { jourActuel } from '../commun/dates';
import { CONFIG } from '../commun/tokens';
import { ZodPipe } from '../commun/zod.pipe';
import { Config } from '../config';
import { DB, Db } from '../db/client';
import { clients, commandes, lignesCommande, livreurs, lots, produits, zones } from '../db/schema';
import { GrandsClientsService } from '../grands-clients/grands-clients';
import { fcfaTexte } from '../rapports/document';
import { detailStock, disponibilites, sortirDuStock } from '../stock/disponibilite';
import { codeRecu, idDuRecu, lienWhatsapp, recuEnPdf } from './recu';
import { erreurClientDivers, fraisPourLaFerme, memeNom, messageStockVente, NOM_DIVERS, regrouper, TELEPHONE_DIVERS } from './regles';

/** Vide = pas de numéro ; sinon 8 chiffres, avec ou sans +223. */
const telephoneFacultatif = z
  .string()
  .transform((t) => t.replace(/[\s.-]/g, '').replace(/^\+223/, ''))
  .pipe(z.string().regex(/^(\d{8})?$/, 'Le numéro doit avoir 8 chiffres'))
  .transform((t) => t || undefined)
  .optional();

export const nouvelleVenteSchema = z.object({
  /** Client déjà enregistré. Absent = client divers. */
  clientId: z.number().int().positive().optional(),
  divers: z
    .object({
      nom: z
        .string()
        .trim()
        .max(100)
        .transform((n) => n || undefined)
        .optional(),
      telephone: telephoneFacultatif,
    })
    .default({}),
  lignes: z
    .array(
      z.object({
        produitId: z.number().int(),
        quantite: z.number().int().min(1).max(5000),
        /** Prix négocié (administrateur seulement). Absent = prix du produit. */
        prixUnitaireFcfa: z.number().int().positive('Le prix doit être positif').max(10_000_000).optional(),
      }),
    )
    .min(1, 'Choisissez au moins un produit'),
  /** plus_tard : le client ne paie pas maintenant (compte du grand client, ou impayé). */
  paiement: z.enum(['especes', 'orange_money', 'moov_money', 'wave', 'plus_tard']),
  /** Livreur qui apporte les produits au client. Absent = le client repart avec. */
  livreurId: z.number().int().positive().optional(),
  /** Quartier livré : ses frais s'ajoutent au total de la facture. Absent = pas de livraison. */
  zoneId: z.number().int().positive().optional(),
});
export type NouvelleVente = z.infer<typeof nouvelleVenteSchema>;
const payerSchema = z.object({ mode: z.enum(['especes', 'orange_money', 'moov_money', 'wave']) });

/**
 * Vente sur place : le client repart avec les produits.
 * Elle est enregistrée comme une commande déjà livrée , donc le stock, la caisse,
 * les impayés, le bilan et les rapports la comptent sans calcul à part.
 * Un livreur peut y être noté (il est écrit sur la facture) : l'argent, lui, est reçu par la ferme.
 */
@Injectable()
export class VentesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(GrandsClientsService) private readonly grandsClients: GrandsClientsService,
  ) {}

  private aujourdhui() {
    return jourActuel(this.config.TZ_ENTREPRISE);
  }

  /** Tous les clients enregistrés, avec ce que doivent les grands clients. */
  async clients() {
    const [liste, grands] = await Promise.all([
      this.db
        .select({ id: clients.id, nom: clients.nom, telephone: clients.telephone, quartier: clients.quartier, grandClient: clients.grandClient, livraisonGratuiteDes: clients.livraisonGratuiteDes })
        .from(clients)
        .where(ne(clients.telephone, TELEPHONE_DIVERS))
        .orderBy(asc(clients.nom)),
      this.grandsClients.lister(),
    ]);
    const situation = new Map(grands.map((g) => [g.id, g.situation]));
    return liste.map((c) => ({
      ...c,
      doitFcfa: Math.max(0, situation.get(c.id)?.soldeFcfa ?? 0),
      creditDisponibleFcfa: situation.get(c.id)?.creditDisponibleFcfa ?? null,
    }));
  }

  /** Quantité que l'on peut vendre maintenant, par produit (absent = rien en stock). */
  stock() {
    return detailStock(this.db);
  }

  async creer(d: NouvelleVente, par: Utilisateur) {
    const plusTard = d.paiement === 'plus_tard';
    const lignes = regrouper(d.lignes);
    const ids = lignes.map((l) => l.produitId);
    const trouves = new Map((await this.db.select().from(produits).where(inArray(produits.id, ids))).map((p) => [p.id, p]));
    const completes = lignes.map((l) => {
      const p = trouves.get(l.produitId);
      if (!p || !p.actif) throw new BadRequestException("Un des produits n'est plus en vente. Rechargez la page.");
      if (l.prixUnitaireFcfa !== undefined && l.prixUnitaireFcfa !== p.prixFcfa && par.role !== 'admin') {
        throw new BadRequestException('Seul un administrateur peut changer un prix.');
      }
      const prix = l.prixUnitaireFcfa ?? p.prixFcfa;
      if (prix == null) throw new BadRequestException(`Le prix de « ${p.nom} ${p.format} » n'est pas encore fixé (menu « Produits et prix »).`);
      return { produitId: p.id, quantite: l.quantite, prixUnitaireFcfa: prix, coutUnitaireFcfa: p.coutFcfa, nom: `${p.nom} ${p.format}` };
    });
    const totalFcfa = completes.reduce((s, l) => s + l.quantite * l.prixUnitaireFcfa, 0);

    if (d.clientId === undefined) {
      const erreur = erreurClientDivers(d.divers, plusTard);
      if (erreur) throw new BadRequestException(erreur);
    }

    const [livreur] = d.livreurId === undefined ? [] : await this.db.select().from(livreurs).where(and(eq(livreurs.id, d.livreurId), eq(livreurs.actif, true)));
    if (d.livreurId !== undefined && !livreur) throw new BadRequestException("Ce livreur n'est plus disponible. Rechargez la page.");

    const [zone] = d.zoneId === undefined ? [] : await this.db.select().from(zones).where(and(eq(zones.id, d.zoneId), eq(zones.actif, true)));
    if (d.zoneId !== undefined && !zone) throw new BadRequestException("Ce quartier n'est plus livré. Rechargez la page.");

    return this.db.transaction(async (tx) => {
      const client = await this.trouverClient(tx, d, zone?.nom);
      const unites = completes.reduce((s, l) => s + l.quantite, 0);
      const fraisLivraisonFcfa = zone ? fraisDeLivraison(zone.fraisFcfa, unites, client.livraisonGratuiteDes) : 0;
      if (plusTard && client.grandClient) {
        const { situation } = await this.grandsClients.situation(client.id);
        const dispo = situation.creditDisponibleFcfa;
        if (dispo !== null && totalFcfa > dispo) {
          throw new BadRequestException(`${client.nom} dépasse son plafond de crédit : il lui reste ${fcfaTexte(Math.max(0, dispo))}. Encaissez maintenant ou changez son plafond.`);
        }
      }

      // Les lots sont bloqués avant de compter : deux ventes en même temps ne prennent pas le même produit.
      await tx.select({ id: lots.id }).from(lots).where(inArray(lots.produitId, ids)).orderBy(asc(lots.id)).for('update');
      // Une vente sur place remet les produits tout de suite : jamais plus que le stock, même si le site accepte les commandes sans stock.
      const message = messageStockVente(completes, await disponibilites(tx, ids));
      if (message) throw new BadRequestException(message);
      for (const l of completes) await sortirDuStock(tx, l.produitId, l.quantite, true);

      // Le nom saisi est gardé sur la vente (et la facture) quand la fiche porte un autre nom.
      const nomSaisi = d.clientId === undefined ? d.divers.nom : undefined;
      const acheteurNom = nomSaisi && !memeNom(nomSaisi, client.nom) ? nomSaisi : null;
      const maintenant = new Date();
      const [v] = await tx
        .insert(commandes)
        .values({
          clientId: client.id,
          acheteurNom,
          venteDirecte: true,
          livreurId: livreur?.id,
          zoneId: zone?.id,
          fraisLivraisonFcfa,
          statut: 'livree',
          livreeLe: maintenant,
          dateLivraison: this.aujourdhui(),
          // Grand client : sur son compte. Autre client qui paie plus tard : impayé, le vrai mode est noté au paiement.
          modePaiement: d.paiement === 'plus_tard' ? (client.grandClient ? 'credit' : 'especes') : d.paiement,
          statutPaiement: plusTard ? 'en_attente' : 'paye',
          totalFcfa,
          modifieePar: par.nom,
          modifieeLe: maintenant,
        })
        .returning({ id: commandes.id });
      await tx.insert(lignesCommande).values(completes.map(({ nom: _n, ...l }) => ({ ...l, commandeId: v.id })));
      const nom = acheteurNom ?? client.nom;
      return {
        id: v.id,
        totalFcfa,
        fraisLivraisonFcfa,
        client: nom,
        plusTard,
        ...this.liens({ id: v.id, client: nom, telephone: client.telephone, totalFcfa, fraisLivraisonFcfa, quartierLivre: zone?.nom, paye: !plusTard, livreur: livreur?.nom, lignes: completes }),
      };
    });
  }

  private async trouverClient(tx: Pick<Db, 'select' | 'insert'>, d: NouvelleVente, quartier?: string) {
    if (d.clientId !== undefined) {
      const [c] = await tx.select().from(clients).where(and(eq(clients.id, d.clientId), ne(clients.telephone, TELEPHONE_DIVERS)));
      if (!c) throw new NotFoundException('Client introuvable');
      return c;
    }
    // Avec un numéro, le client divers est enregistré : on le retrouve la prochaine fois.
    // Un numéro déjà connu garde sa fiche (le nom n'est pas remplacé).
    const telephone = d.divers.telephone ?? TELEPHONE_DIVERS;
    // Le site accepte aussi les numéros écrits avec +223.
    const chercher = () =>
      tx.select().from(clients).where(inArray(clients.telephone, telephone ? [telephone, `+223${telephone}`] : [telephone])).orderBy(asc(clients.id));
    const [connu] = await chercher();
    if (connu) return connu;
    await tx
      .insert(clients)
      .values({ nom: telephone ? d.divers.nom! : NOM_DIVERS, telephone, quartier: telephone ? quartier : undefined })
      .onConflictDoNothing({ target: clients.telephone });
    return (await chercher())[0];
  }

  /** Adresse de la facture (PDF) et lien WhatsApp déjà rempli pour le numéro du client (null sans numéro). */
  private liens(v: { id: number; client: string; telephone: string; totalFcfa: number; fraisLivraisonFcfa: number; quartierLivre?: string | null; paye: boolean; livreur?: string | null; lignes: { nom: string; quantite: number; prixUnitaireFcfa: number }[] }) {
    const factureUrl = `${this.config.SITE_URL.replace(/\/$/, '')}/api/recu/${codeRecu(v.id, this.config.JWT_SECRET)}`;
    return { factureUrl, whatsappUrl: v.telephone ? lienWhatsapp({ ...v, factureUrl }) : null };
  }

  /** Facture d'une vente, ouverte par le client avec le lien reçu (sans connexion : le lien ne se devine pas). */
  async recu(code: string) {
    const id = idDuRecu(code, this.config.JWT_SECRET);
    const [v] = id
      ? await this.db
          .select({ c: commandes, nom: clients.nom, telephone: clients.telephone, livreur: livreurs.nom, quartierLivre: zones.nom })
          .from(commandes)
          .innerJoin(clients, eq(clients.id, commandes.clientId))
          .leftJoin(livreurs, eq(livreurs.id, commandes.livreurId))
          .leftJoin(zones, eq(zones.id, commandes.zoneId))
          .where(and(eq(commandes.id, id), eq(commandes.venteDirecte, true)))
      : [];
    if (!v) throw new NotFoundException('Facture introuvable');
    const lignes = await this.db
      .select({ nom: sql<string>`${produits.nom} || ' ' || ${produits.format}`, quantite: lignesCommande.quantite, prixUnitaireFcfa: lignesCommande.prixUnitaireFcfa })
      .from(lignesCommande)
      .innerJoin(produits, eq(produits.id, lignesCommande.produitId))
      .where(eq(lignesCommande.commandeId, v.c.id))
      .orderBy(asc(lignesCommande.id));
    const pdf = await recuEnPdf(
      {
        id: v.c.id,
        date: v.c.creeLe,
        client: v.c.acheteurNom ?? v.nom,
        telephone: v.telephone,
        livreur: v.livreur,
        totalFcfa: v.c.totalFcfa,
        fraisLivraisonFcfa: v.c.fraisLivraisonFcfa,
        quartierLivre: v.quartierLivre,
        paiement: v.c.modePaiement === 'credit' ? 'compte' : v.c.statutPaiement === 'paye' ? v.c.modePaiement : 'plus_tard',
        lignes,
      },
      this.config.TZ_ENTREPRISE,
    );
    return { id: v.c.id, pdf };
  }

  /** Ventes d'un jour, et toutes les ventes sur place pas encore payées. */
  async lister(jour = this.aujourdhui()) {
    const choix = {
      id: commandes.id,
      totalFcfa: commandes.totalFcfa,
      modePaiement: commandes.modePaiement,
      statutPaiement: commandes.statutPaiement,
      jour: commandes.dateLivraison,
      payeLe: commandes.payeLe,
      creeLe: commandes.creeLe,
      par: commandes.modifieePar,
      acheteurNom: commandes.acheteurNom,
      clientNom: clients.nom,
      telephone: clients.telephone,
      livreurId: commandes.livreurId,
      livreur: livreurs.nom,
      typeLivreur: livreurs.type,
      zoneId: commandes.zoneId,
      quartierLivre: zones.nom,
      fraisLivraisonFcfa: commandes.fraisLivraisonFcfa,
    };
    const base = () => this.db.select(choix).from(commandes).innerJoin(clients, eq(clients.id, commandes.clientId)).leftJoin(livreurs, eq(livreurs.id, commandes.livreurId)).leftJoin(zones, eq(zones.id, commandes.zoneId));
    const [duJour, impayees] = await Promise.all([
      base().where(and(eq(commandes.venteDirecte, true), eq(commandes.dateLivraison, jour))).orderBy(desc(commandes.id)),
      base()
        .where(and(eq(commandes.venteDirecte, true), ne(commandes.modePaiement, 'credit'), eq(commandes.statutPaiement, 'en_attente')))
        .orderBy(asc(commandes.id)),
    ]);
    const ids = [...new Set([...duJour, ...impayees].map((v) => v.id))];
    const lignes = ids.length
      ? await this.db
          .select({
            commandeId: lignesCommande.commandeId,
            id: lignesCommande.id,
            nom: produits.nom,
            format: produits.format,
            quantite: lignesCommande.quantite,
            prixUnitaireFcfa: lignesCommande.prixUnitaireFcfa,
          })
          .from(lignesCommande)
          .innerJoin(produits, eq(produits.id, lignesCommande.produitId))
          .where(inArray(lignesCommande.commandeId, ids))
          .orderBy(asc(lignesCommande.id))
      : [];
    const complete = ({ acheteurNom, clientNom, typeLivreur, ...v }: (typeof duJour)[number]) => {
      const client = acheteurNom ?? clientNom;
      const siennes = lignes.filter((l) => l.commandeId === v.id).map(({ commandeId: _c, ...l }) => l);
      return {
        ...v,
        client,
        /** Ce que la ferme reçoit quand le client paie (un livreur externe garde ses frais). */
        aRecevoirFcfa: v.totalFcfa + fraisPourLaFerme({ venteDirecte: true, fraisLivraisonFcfa: v.fraisLivraisonFcfa }, typeLivreur),
        lignes: siennes,
        ...this.liens({ ...v, client, paye: v.statutPaiement === 'paye', lignes: siennes.map((l) => ({ ...l, nom: `${l.nom} ${l.format}` })) }),
      };
    };
    return { jour, ventes: duJour.map(complete), impayees: impayees.map(complete) };
  }

  /** Le client qui devait payer plus tard a payé : l'argent entre dans la caisse d'aujourd'hui. */
  async payer(id: number, mode: z.infer<typeof payerSchema>['mode']) {
    const [v] = await this.db
      .update(commandes)
      .set({ statutPaiement: 'paye', modePaiement: mode, payeLe: this.aujourdhui(), modifieeLe: new Date() })
      .where(and(eq(commandes.id, id), eq(commandes.venteDirecte, true), ne(commandes.modePaiement, 'credit'), eq(commandes.statutPaiement, 'en_attente')))
      .returning({ id: commandes.id, totalFcfa: commandes.totalFcfa });
    if (!v) throw new BadRequestException('Cette vente est déjà payée, ou elle est sur le compte du client (menu « Caisse »).');
    return v;
  }
}

@Controller('ventes')
@UseGuards(ConnecteGuard)
export class VentesController {
  constructor(@Inject(VentesService) private readonly service: VentesService) {}

  @Get()
  lister(@Query('date') date?: string) {
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException('Date AAAA-MM-JJ attendue');
    return this.service.lister(date);
  }

  @Get('stock')
  stock() {
    return this.service.stock();
  }

  @Get('clients')
  clients() {
    return this.service.clients();
  }

  @Post()
  creer(@Req() req: unknown, @Body(new ZodPipe(nouvelleVenteSchema)) d: NouvelleVente) {
    return this.service.creer(d, utilisateurDe(req));
  }

  @Post(':id/payer')
  payer(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(payerSchema)) d: z.infer<typeof payerSchema>) {
    return this.service.payer(id, d.mode);
  }
}

type Reponse = { setHeader(n: string, v: string): void; end(b: Buffer): void };

/** Public : le client ouvre sa facture avec le lien reçu sur WhatsApp. */
@Controller('recu')
export class RecusController {
  constructor(@Inject(VentesService) private readonly service: VentesService) {}

  @Get(':code')
  async recu(@Param('code') code: string, @Res() res: Reponse) {
    const r = await this.service.recu(code);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="facture_sylla-ferme_${r.id}.pdf"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    res.end(r.pdf);
  }
}
