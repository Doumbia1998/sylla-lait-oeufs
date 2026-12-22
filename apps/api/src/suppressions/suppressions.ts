import { BadRequestException, ConflictException, Controller, Delete, Inject, Injectable, NotFoundException, Param, ParseIntPipe, Query, Req, UseGuards } from '@nestjs/common';
import { and, asc, eq, lt, sql } from 'drizzle-orm';
import { AdminGuard, IDENTIFIANT_PRINCIPAL, utilisateurDe } from '../auth/auth';
import { DB, Db } from '../db/client';
import {
  bailleurs,
  clients,
  commandes,
  depenses,
  factures,
  fournisseurs,
  investissements,
  lignesCommande,
  livreurs,
  lots,
  paiementsFournisseurs,
  pertes,
  produits,
  reglements,
  utilisateurs,
  versementsLivreurs,
  zones,
} from '../db/schema';

export const TYPES_SUPPRESSION = [
  'commande',
  'reglement',
  'depense',
  'investissement',
  'bailleur',
  'facture',
  'versement',
  'paiement-fournisseur',
  'perte',
  'lot',
  'client',
  'livreur',
  'fournisseur',
  'produit',
  'zone',
  'utilisateur',
] as const;
export type TypeSuppression = (typeof TYPES_SUPPRESSION)[number];

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`;

/**
 * Suppression des erreurs de saisie, réservée à l'administrateur.
 * Quand l'élément est lié à d'autres données (ex. un client qui a des commandes),
 * la première demande est refusée avec la liste de ce qui serait supprimé ;
 * l'écran redemande alors avec `tout=1` après confirmation.
 */
@Injectable()
export class SuppressionsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async supprimer(type: string, id: number, tout: boolean, moiId: number) {
    if (!TYPES_SUPPRESSION.includes(type as TypeSuppression)) throw new BadRequestException('Type inconnu');
    return this.db.transaction(async (tx) => {
      switch (type as TypeSuppression) {
        case 'commande':
          return this.commande(tx, id);
        case 'reglement':
          return this.simple(tx, reglements, id, 'Règlement');
        case 'depense': {
          const r = await tx.delete(depenses).where(eq(depenses.id, id)).returning({ id: depenses.id });
          if (!r.length) throw new NotFoundException('Dépense introuvable');
          return { ok: true, message: 'Dépense supprimée.' };
        }
        case 'investissement':
          return this.investissement(tx, id);
        case 'bailleur':
          return this.bailleur(tx, id, tout);
        case 'facture': {
          const r = await tx.delete(factures).where(eq(factures.id, id)).returning({ numero: factures.numero });
          if (!r.length) throw new NotFoundException('Facture introuvable');
          return { ok: true, message: `Facture ${r[0].numero} supprimée.` };
        }
        case 'versement':
          return this.simple(tx, versementsLivreurs, id, 'Versement');
        case 'paiement-fournisseur':
          return this.simple(tx, paiementsFournisseurs, id, 'Paiement');
        case 'perte':
          return this.perte(tx, id);
        case 'lot':
          return this.lot(tx, id);
        case 'client':
          return this.client(tx, id, tout);
        case 'livreur':
          return this.livreur(tx, id, tout);
        case 'fournisseur':
          return this.fournisseur(tx, id, tout);
        case 'produit':
          return this.produit(tx, id);
        case 'zone':
          return this.zone(tx, id);
        case 'utilisateur':
          return this.utilisateur(tx, id, moiId);
      }
    });
  }

  private async simple(tx: Tx, table: typeof reglements | typeof versementsLivreurs | typeof paiementsFournisseurs, id: number, nom: string) {
    const r = await tx.delete(table).where(eq(table.id, id)).returning({ id: table.id });
    if (!r.length) throw new NotFoundException(`${nom} introuvable`);
    return { ok: true, message: `${nom} supprimé.` };
  }

  /** Remet des unités dans les lots d'un produit (sans dépasser la quantité de départ de chaque lot). */
  private async remettreEnStock(tx: Tx, produitId: number, quantite: number) {
    let reste = quantite;
    const liste = await tx
      .select()
      .from(lots)
      .where(and(eq(lots.produitId, produitId), lt(lots.quantiteRestante, lots.quantiteInitiale)))
      .orderBy(asc(lots.expireLe))
      .for('update');
    for (const lot of liste) {
      if (reste <= 0) break;
      const place = Math.min(reste, lot.quantiteInitiale - lot.quantiteRestante);
      await tx.update(lots).set({ quantiteRestante: lot.quantiteRestante + place }).where(eq(lots.id, lot.id));
      reste -= place;
    }
  }

  private async commande(tx: Tx, id: number) {
    const [c] = await tx.select().from(commandes).where(eq(commandes.id, id));
    if (!c) throw new NotFoundException('Commande introuvable');
    // Une commande livrée avait retiré ses produits du stock : on les remet.
    if (c.statut === 'livree') {
      const lignes = await tx.select().from(lignesCommande).where(eq(lignesCommande.commandeId, id));
      for (const l of lignes) await this.remettreEnStock(tx, l.produitId, l.quantite);
    }
    await tx.delete(commandes).where(eq(commandes.id, id));
    return { ok: true, message: `${c.venteDirecte ? 'Vente' : 'Commande'} n° ${id} supprimée${c.statut === 'livree' ? ', produits remis en stock' : ''}.` };
  }

  private async perte(tx: Tx, id: number) {
    const [p] = await tx.select().from(pertes).where(eq(pertes.id, id));
    if (!p) throw new NotFoundException('Perte introuvable');
    if (p.lotId) {
      const [prod] = await tx.select().from(produits).where(eq(produits.id, p.produitId));
      const [lot] = await tx.select().from(lots).where(eq(lots.id, p.lotId)).for('update');
      if (lot) {
        const unites = Math.ceil(p.quantite / Math.max(1, prod?.piecesParUnite ?? 1));
        await tx.update(lots).set({ quantiteRestante: Math.min(lot.quantiteInitiale, lot.quantiteRestante + unites) }).where(eq(lots.id, lot.id));
      }
    }
    await tx.delete(pertes).where(eq(pertes.id, id));
    return { ok: true, message: 'Perte supprimée.' };
  }

  private async lot(tx: Tx, id: number) {
    const [l] = await tx.select().from(lots).where(eq(lots.id, id));
    if (!l) throw new NotFoundException('Lot introuvable');
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(pertes).where(eq(pertes.lotId, id));
    const perdu = n > 0;
    if (l.quantiteRestante < l.quantiteInitiale && !perdu) {
      throw new ConflictException(
        `Ce lot a déjà été vendu en partie (${l.quantiteInitiale - l.quantiteRestante} sur ${l.quantiteInitiale}). Supprimez d'abord les commandes concernées, ou déclarez le reste en perte.`,
      );
    }
    await tx.update(pertes).set({ lotId: null }).where(eq(pertes.lotId, id));
    await tx.delete(lots).where(eq(lots.id, id));
    return { ok: true, message: `Lot ${l.code} supprimé.` };
  }

  private async client(tx: Tx, id: number, tout: boolean) {
    const [c] = await tx.select().from(clients).where(eq(clients.id, id));
    if (!c) throw new NotFoundException('Client introuvable');
    const cmd = await tx.select().from(commandes).where(eq(commandes.clientId, id));
    const [{ n: nRegs }] = await tx.select({ n: sql<number>`count(*)::int` }).from(reglements).where(eq(reglements.clientId, id));
    if ((cmd.length || nRegs) && !tout) {
      const liens = [cmd.length ? pluriel(cmd.length, 'commande') : '', nRegs ? pluriel(nRegs, 'règlement') : ''].filter(Boolean).join(' et ');
      throw new ConflictException({ message: `${c.nom} a ${liens}. Tout sera supprimé avec lui.`, aConfirmer: true });
    }
    for (const x of cmd) await this.commande(tx, x.id);
    await tx.delete(reglements).where(eq(reglements.clientId, id));
    await tx.delete(factures).where(eq(factures.clientId, id));
    await tx.delete(clients).where(eq(clients.id, id));
    return { ok: true, message: `Client ${c.nom} supprimé.` };
  }

  private async livreur(tx: Tx, id: number, tout: boolean) {
    const [l] = await tx.select().from(livreurs).where(eq(livreurs.id, id));
    if (!l) throw new NotFoundException('Livreur introuvable');
    const [{ n: nCmd }] = await tx.select({ n: sql<number>`count(*)::int` }).from(commandes).where(eq(commandes.livreurId, id));
    const [{ n: nVers }] = await tx.select({ n: sql<number>`count(*)::int` }).from(versementsLivreurs).where(eq(versementsLivreurs.livreurId, id));
    if ((nCmd || nVers) && !tout) {
      const liens = [nCmd ? `${pluriel(nCmd, 'commande')} attribuée${nCmd > 1 ? 's' : ''} (qui resteront, sans livreur)` : '', nVers ? `${pluriel(nVers, 'versement')} (supprimés)` : '']
        .filter(Boolean)
        .join(' et ');
      throw new ConflictException({ message: `${l.nom} a ${liens}.`, aConfirmer: true });
    }
    await tx.update(commandes).set({ livreurId: null }).where(eq(commandes.livreurId, id));
    await tx.delete(versementsLivreurs).where(eq(versementsLivreurs.livreurId, id));
    await tx.delete(livreurs).where(eq(livreurs.id, id));
    // Son compte de connexion ne sert plus.
    if (l.utilisateurId) await tx.delete(utilisateurs).where(and(eq(utilisateurs.id, l.utilisateurId), eq(utilisateurs.role, 'livreur')));
    return { ok: true, message: `Livreur ${l.nom} supprimé.` };
  }

  private async fournisseur(tx: Tx, id: number, tout: boolean) {
    const [f] = await tx.select().from(fournisseurs).where(eq(fournisseurs.id, id));
    if (!f) throw new NotFoundException('Fournisseur introuvable');
    const [{ n: nLots }] = await tx.select({ n: sql<number>`count(*)::int` }).from(lots).where(eq(lots.fournisseurId, id));
    const [{ n: nPaie }] = await tx.select({ n: sql<number>`count(*)::int` }).from(paiementsFournisseurs).where(eq(paiementsFournisseurs.fournisseurId, id));
    if ((nLots || nPaie) && !tout) {
      const liens = [nLots ? `${pluriel(nLots, 'collecte')} (gardées dans le stock, avec son nom)` : '', nPaie ? `${pluriel(nPaie, 'paiement')} (supprimés)` : '']
        .filter(Boolean)
        .join(' et ');
      throw new ConflictException({ message: `${f.nom} a ${liens}.`, aConfirmer: true });
    }
    await tx.update(lots).set({ fournisseurId: null, fournisseur: f.nom }).where(eq(lots.fournisseurId, id));
    await tx.delete(paiementsFournisseurs).where(eq(paiementsFournisseurs.fournisseurId, id));
    await tx.delete(fournisseurs).where(eq(fournisseurs.id, id));
    return { ok: true, message: `Fournisseur ${f.nom} supprimé.` };
  }

  /** Un apport ne peut pas être supprimé si la ferme a déjà remboursé plus que ce qui resterait apporté. */
  private async investissement(tx: Tx, id: number) {
    const [m] = await tx.select().from(investissements).where(eq(investissements.id, id));
    if (!m) throw new NotFoundException('Opération introuvable');
    if (m.type === 'apport') {
      const l = await tx.select().from(investissements).where(eq(investissements.bailleurId, m.bailleurId));
      const apporte = l.filter((x) => x.type === 'apport' && x.id !== id).reduce((s, x) => s + x.montantFcfa, 0);
      const rembourse = l.filter((x) => x.type === 'remboursement').reduce((s, x) => s + x.montantFcfa, 0);
      if (rembourse > apporte)
        throw new ConflictException('Cet apport a déjà été en partie remboursé. Supprimez d’abord les remboursements en trop, ou corrigez le montant.');
    }
    await tx.delete(investissements).where(eq(investissements.id, id));
    return { ok: true, message: m.type === 'apport' ? 'Apport supprimé.' : 'Remboursement supprimé.' };
  }

  private async bailleur(tx: Tx, id: number, tout: boolean) {
    const [b] = await tx.select().from(bailleurs).where(eq(bailleurs.id, id));
    if (!b) throw new NotFoundException('Bailleur introuvable');
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(investissements).where(eq(investissements.bailleurId, id));
    if (n && !tout) throw new ConflictException({ message: `${b.nom} a ${pluriel(n, 'opération')} (apports et remboursements). Tout sera supprimé avec lui.`, aConfirmer: true });
    await tx.delete(investissements).where(eq(investissements.bailleurId, id));
    await tx.delete(bailleurs).where(eq(bailleurs.id, id));
    return { ok: true, message: `Bailleur ${b.nom} supprimé.` };
  }

  private async produit(tx: Tx, id: number) {
    const [p] = await tx.select().from(produits).where(eq(produits.id, id));
    if (!p) throw new NotFoundException('Produit introuvable');
    const compte = async (t: typeof lignesCommande | typeof lots | typeof pertes) =>
      (await tx.select({ n: sql<number>`count(*)::int` }).from(t).where(eq(t.produitId, id)))[0].n;
    const [v, l, pe] = [await compte(lignesCommande), await compte(lots), await compte(pertes)];
    if (v || l || pe) {
      throw new ConflictException(
        `${p.nom} ${p.format} est déjà utilisé (${[v ? pluriel(v, 'vente') : '', l ? pluriel(l, 'lot') : '', pe ? pluriel(pe, 'perte') : ''].filter(Boolean).join(', ')}). Pour le retirer du site sans perdre l'historique, désactivez-le.`,
      );
    }
    await tx.delete(produits).where(eq(produits.id, id));
    return { ok: true, message: `Produit ${p.nom} ${p.format} supprimé.` };
  }

  private async zone(tx: Tx, id: number) {
    const [z] = await tx.select().from(zones).where(eq(zones.id, id));
    if (!z) throw new NotFoundException('Quartier introuvable');
    await tx.update(commandes).set({ zoneId: null }).where(eq(commandes.zoneId, id));
    await tx.update(clients).set({ zoneId: null }).where(eq(clients.zoneId, id));
    await tx.delete(zones).where(eq(zones.id, id));
    return { ok: true, message: `Quartier ${z.nom} supprimé.` };
  }

  private async utilisateur(tx: Tx, id: number, moiId: number) {
    const [u] = await tx.select().from(utilisateurs).where(eq(utilisateurs.id, id));
    if (!u) throw new NotFoundException('Utilisateur introuvable');
    if (u.id === moiId) throw new BadRequestException('Vous ne pouvez pas supprimer votre propre compte.');
    if (u.identifiant === IDENTIFIANT_PRINCIPAL) throw new BadRequestException('Le compte administrateur principal ne peut pas être supprimé.');
    await tx.update(livreurs).set({ utilisateurId: null }).where(eq(livreurs.utilisateurId, id));
    await tx.delete(utilisateurs).where(eq(utilisateurs.id, id));
    return { ok: true, message: `Compte ${u.identifiant} supprimé.` };
  }
}

@Controller('suppressions')
@UseGuards(AdminGuard)
export class SuppressionsController {
  constructor(@Inject(SuppressionsService) private readonly service: SuppressionsService) {}

  @Delete(':type/:id')
  supprimer(@Req() req: unknown, @Param('type') type: string, @Param('id', ParseIntPipe) id: number, @Query('tout') tout?: string) {
    return this.service.supprimer(type, id, tout === '1', utilisateurDe(req).id);
  }
}

