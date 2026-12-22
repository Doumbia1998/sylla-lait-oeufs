import { BadRequestException, Body, ConflictException, Controller, Inject, Injectable, NotFoundException, Param, ParseIntPipe, Patch, Req, UseGuards } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { z, ZodType } from 'zod';
import { AdminGuard, IDENTIFIANT_PRINCIPAL, utilisateurDe } from '../auth/auth';
import { DB, Db } from '../db/client';
import {
  bailleurs,
  clients,
  commandes,
  depenses,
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
import { CATEGORIES_DEPENSES } from '../depenses/depenses';
import { fcfaTexte } from '../rapports/document';
import { TELEPHONE_DIVERS } from '../ventes/regles';
import { coutPerteCorrige, rembourseTropApres, restantApresCorrection, restantApresPerte, totalLignes } from './regles';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

// --- Champs communs -------------------------------------------------------
const jour = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date attendue (JJ/MM/AAAA)');
const montant = z.number().int().min(1, 'Le montant doit être positif').max(2_000_000_000);
const mode = z.enum(['especes', 'virement', 'cheque', 'orange_money', 'moov_money', 'wave']);
/** Texte facultatif : vide = effacé. */
const texte = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `${max} caractères au plus`)
    .nullable()
    .transform((v) => v || null)
    .optional();
const nom = (min = 2, max = 120) => z.string().trim().min(min, `Le nom doit faire au moins ${min} caractères`).max(max);
const telephone = z
  .string()
  .transform((t) => t.replace(/[\s.-]/g, '').replace(/^\+223/, ''))
  .pipe(z.string().regex(/^\d{8}$/, 'Numéro malien à 8 chiffres attendu'));
const identifiant = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{3,30}$/, "L'identifiant : 3 à 30 lettres sans accent, chiffres, point ou tiret")
  .refine((v) => v !== IDENTIFIANT_PRINCIPAL, `« ${IDENTIFIANT_PRINCIPAL} » est réservé au compte principal`);

// --- Ce que l'on peut corriger, type par type -------------------------------
export const SCHEMAS = {
  commande: z.object({
    /** Ventes sur place seulement. */
    livreurId: z.number().int().positive().nullable().optional(),
    dateLivraison: jour.optional(),
    adresse: texte(300),
    note: texte(500),
    modePaiement: z.enum(['orange_money', 'moov_money', 'wave', 'especes', 'credit']).optional(),
    zoneId: z.number().int().positive().nullable().optional(),
    fraisLivraisonFcfa: z.number().int().min(0).optional(),
    clientNom: nom(2, 100).optional(),
    clientQuartier: texte(100),
    lignes: z
      .array(z.object({ id: z.number().int(), quantite: z.number().int().min(0).max(5000), prixUnitaireFcfa: z.number().int().min(0) }))
      .optional(),
  }),
  reglement: z.object({ montantFcfa: montant.optional(), mode: mode.optional(), reference: texte(100), recuLe: jour.optional(), note: texte(300) }),
  'paiement-fournisseur': z.object({ montantFcfa: montant.optional(), mode: mode.optional(), reference: texte(100), payeLe: jour.optional(), note: texte(300) }),
  versement: z.object({ montantFcfa: montant.optional(), jour: jour.optional() }),
  depense: z.object({
    jour: jour.optional(),
    categorie: z.enum(Object.keys(CATEGORIES_DEPENSES) as [string, ...string[]]).optional(),
    montantFcfa: montant.optional(),
    mode: mode.optional(),
    beneficiaire: texte(120),
    description: texte(300),
  }),
  investissement: z.object({
    jour: jour.optional(),
    montantFcfa: montant.optional(),
    mode: mode.optional(),
    projet: texte(120),
    dansCaisse: z.boolean().optional(),
    reference: texte(120),
    note: texte(300),
  }),
  bailleur: z.object({ nom: nom().optional(), telephone: texte(30), note: texte(300) }),
  perte: z.object({ quantite: z.number().int().positive('La quantité doit être positive').optional(), raison: z.enum(['casse', 'perime', 'tourne', 'autre']).optional(), note: texte(500) }),
  lot: z.object({
    quantiteInitiale: z.number().int().positive('La quantité doit être positive').optional(),
    expireLe: z.coerce.date().optional(),
    prixAchatFcfa: z.number().int().min(0).nullable().optional(),
    fournisseurId: z.number().int().positive().nullable().optional(),
  }),
  client: z.object({ nom: nom(2, 100).optional(), telephone: telephone.optional(), quartier: texte(100) }),
  livreur: z.object({ nom: nom(2, 80).optional(), telephone: telephone.optional(), type: z.enum(['ferme', 'externe']).optional() }),
  fournisseur: z.object({ nom: nom(2, 100).optional(), telephone: telephone.optional(), localite: texte(100) }),
  produit: z.object({
    categorie: z.enum(['lait', 'fene', 'oeufs', 'autre']).optional(),
    actif: z.boolean().optional(),
    nom: nom(2, 80).optional(),
    format: z.string().trim().min(1, 'Format obligatoire').max(60).optional(),
    prixFcfa: z.number().int().positive().nullable().optional(),
    coutFcfa: z.number().int().min(0).optional(),
    conservationHeures: z.number().int().positive().max(24 * 365).optional(),
    seuilAlerte: z.number().int().min(0).optional(),
    piecesParUnite: z.number().int().positive().max(1000).optional(),
    ordre: z.number().int().optional(),
  }),
  zone: z.object({ nom: nom(2, 80).optional(), fraisFcfa: z.number().int().min(0).optional() }),
  utilisateur: z.object({ nom: nom(2, 80).optional(), identifiant: identifiant.optional(), role: z.enum(['admin', 'employe', 'livreur']).optional() }),
} satisfies Record<string, ZodType>;

export type TypeModification = keyof typeof SCHEMAS;
export const TYPES_MODIFICATION = Object.keys(SCHEMAS) as TypeModification[];
type Donnees<T extends TypeModification> = z.infer<(typeof SCHEMAS)[T]>;

/** Valide les champs envoyés par l'écran pour ce type ; message clair au premier champ faux. */
export function validerModification<T extends TypeModification>(type: T, corps: unknown): Donnees<T> {
  const r = (SCHEMAS[type] as unknown as ZodType<Donnees<T>>).safeParse(corps ?? {});
  if (!r.success) throw new BadRequestException(`Données invalides : ${r.error.issues[0]?.message ?? 'vérifiez le formulaire'}`);
  return r.data;
}

/** Garde seulement les champs envoyés (undefined = pas touché). */
function envoyes<T extends Record<string, unknown>>(d: T): Partial<T> {
  return Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined)) as Partial<T>;
}

/** Erreur de valeur en double dans la base (téléphone, identifiant, nom de quartier…). */
function doublon(e: unknown): boolean {
  const code = (x: unknown) => (x && typeof x === 'object' && 'code' in x ? (x as { code?: string }).code : undefined);
  return code(e) === '23505' || code((e as { cause?: unknown })?.cause) === '23505';
}

/**
 * Correction des erreurs de saisie (bouton « Modifier »), réservée à l'administrateur.
 * Chaque type ne laisse changer que ce qui peut l'être sans casser les comptes :
 * le stock des lots, la dette envers le bailleur et le total des commandes sont recalculés.
 */
@Injectable()
export class ModificationsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async modifier(type: string, id: number, corps: unknown, moiId: number) {
    if (!TYPES_MODIFICATION.includes(type as TypeModification)) {
      throw new BadRequestException(type === 'facture' ? 'Une facture ne se modifie pas : supprimez-la et refaites-la.' : 'Type inconnu');
    }
    const t = type as TypeModification;
    const d = validerModification(t, corps);
    try {
      return await this.db.transaction(async (tx) => {
        switch (t) {
          case 'commande':
            return this.commande(tx, id, d as Donnees<'commande'>);
          case 'reglement':
            return this.simple(tx, reglements, id, d, 'Règlement modifié.', 'Règlement introuvable');
          case 'paiement-fournisseur':
            return this.simple(tx, paiementsFournisseurs, id, d, 'Paiement modifié.', 'Paiement introuvable');
          case 'versement':
            return this.simple(tx, versementsLivreurs, id, d, 'Versement modifié.', 'Versement introuvable');
          case 'depense':
            return this.simple(tx, depenses, id, d, 'Dépense modifiée.', 'Dépense introuvable');
          case 'bailleur':
            return this.simple(tx, bailleurs, id, d, 'Bailleur modifié.', 'Bailleur introuvable');
          case 'client':
            return this.simple(tx, clients, id, d, 'Client modifié.', 'Client introuvable');
          case 'fournisseur':
            return this.simple(tx, fournisseurs, id, d, 'Fournisseur modifié.', 'Fournisseur introuvable');
          case 'produit':
            return this.simple(tx, produits, id, d, 'Produit modifié.', 'Produit introuvable');
          case 'zone':
            return this.simple(tx, zones, id, d, 'Quartier modifié.', 'Quartier introuvable');
          case 'investissement':
            return this.investissement(tx, id, d as Donnees<'investissement'>);
          case 'perte':
            return this.perte(tx, id, d as Donnees<'perte'>);
          case 'lot':
            return this.lot(tx, id, d as Donnees<'lot'>);
          case 'livreur':
            return this.livreur(tx, id, d as Donnees<'livreur'>);
          case 'utilisateur':
            return this.utilisateur(tx, id, d as Donnees<'utilisateur'>, moiId);
        }
      });
    } catch (e) {
      if (doublon(e)) throw new ConflictException('Cette valeur est déjà utilisée par un autre (numéro de téléphone, identifiant ou nom).');
      throw e;
    }
  }

  private async simple(
    tx: Tx,
    table: typeof reglements | typeof paiementsFournisseurs | typeof versementsLivreurs | typeof depenses | typeof bailleurs | typeof clients | typeof fournisseurs | typeof produits | typeof zones,
    id: number,
    d: Record<string, unknown>,
    ok: string,
    absent: string,
  ) {
    const champs = envoyes(d);
    if (!Object.keys(champs).length) throw new BadRequestException('Rien à modifier');
    const r = await tx.update(table).set(champs).where(eq(table.id, id)).returning({ id: table.id });
    if (!r.length) throw new NotFoundException(absent);
    return { ok: true, message: ok };
  }

  private async commande(tx: Tx, id: number, d: Donnees<'commande'>) {
    const [c] = await tx.select().from(commandes).where(eq(commandes.id, id)).for('update');
    if (!c) throw new NotFoundException('Commande introuvable');
    const { lignes: nouvelles, clientNom, clientQuartier, zoneId, fraisLivraisonFcfa, ...reste } = d;
    const champs: Partial<typeof commandes.$inferInsert> = envoyes(reste);
    if (d.livreurId !== undefined && d.livreurId !== c.livreurId) {
      // Pour une commande, le livreur se choisit dans « Commandes » : il y est prévenu.
      if (!c.venteDirecte) throw new BadRequestException('Le livreur d’une commande se choisit dans « Commandes ».');
      if (d.livreurId !== null && !(await tx.select({ id: livreurs.id }).from(livreurs).where(eq(livreurs.id, d.livreurId))).length) throw new NotFoundException('Livreur introuvable');
    }

    if (nouvelles) {
      const actuelles = await tx.select().from(lignesCommande).where(eq(lignesCommande.commandeId, id));
      const parId = new Map(actuelles.map((l) => [l.id, l]));
      for (const n of nouvelles) if (!parId.has(n.id)) throw new BadRequestException('Ligne de commande inconnue');
      const quantitesChangent = nouvelles.some((n) => parId.get(n.id)!.quantite !== n.quantite);
      if (quantitesChangent && c.statut === 'livree') {
        throw new BadRequestException(
          `${c.venteDirecte ? 'Cette vente est déjà faite' : 'Cette commande est déjà livrée'} : ses produits sont sortis du stock. Les prix peuvent changer, pas les quantités. Pour changer les quantités, supprimez-la et refaites-la.`,
        );
      }
      const finales = actuelles.map((l) => {
        const n = nouvelles.find((x) => x.id === l.id);
        return n ? { ...l, quantite: n.quantite, prixUnitaireFcfa: n.prixUnitaireFcfa } : l;
      });
      const gardees = finales.filter((l) => l.quantite > 0);
      if (!gardees.length) throw new BadRequestException('Une commande doit garder au moins un produit. Pour l’effacer, utilisez « Supprimer ».');
      for (const l of finales) {
        if (l.quantite === 0) await tx.delete(lignesCommande).where(eq(lignesCommande.id, l.id));
        else await tx.update(lignesCommande).set({ quantite: l.quantite, prixUnitaireFcfa: l.prixUnitaireFcfa }).where(eq(lignesCommande.id, l.id));
      }
      champs.totalFcfa = totalLignes(gardees);
    }

    if (zoneId !== undefined) {
      champs.zoneId = zoneId;
      if (zoneId !== null && fraisLivraisonFcfa === undefined && zoneId !== c.zoneId) {
        const [z] = await tx.select().from(zones).where(eq(zones.id, zoneId));
        if (!z) throw new NotFoundException('Quartier introuvable');
        champs.fraisLivraisonFcfa = z.fraisFcfa;
      }
      if (zoneId === null && fraisLivraisonFcfa === undefined) champs.fraisLivraisonFcfa = 0;
    }
    if (fraisLivraisonFcfa !== undefined) champs.fraisLivraisonFcfa = fraisLivraisonFcfa;

    const [cl] = await tx.select({ telephone: clients.telephone }).from(clients).where(eq(clients.id, c.clientId));
    if (cl?.telephone === TELEPHONE_DIVERS || c.acheteurNom !== null) {
      // Le nom donné à la vente est noté sur la vente : la fiche du client ne change pas.
      if (clientNom !== undefined) champs.acheteurNom = clientNom;
    } else if (clientNom !== undefined || clientQuartier !== undefined) {
      await tx
        .update(clients)
        .set(envoyes({ nom: clientNom, quartier: clientQuartier }))
        .where(eq(clients.id, c.clientId));
    }
    if (Object.keys(champs).length) {
      await tx.update(commandes).set({ ...champs, modifieeLe: new Date() }).where(eq(commandes.id, id));
    }
    return { ok: true, message: `${c.venteDirecte ? 'Vente' : 'Commande'} n° ${id} modifiée.` };
  }

  private async investissement(tx: Tx, id: number, d: Donnees<'investissement'>) {
    const [m] = await tx.select().from(investissements).where(eq(investissements.id, id));
    if (!m) throw new NotFoundException('Opération introuvable');
    if (d.montantFcfa !== undefined && d.montantFcfa !== m.montantFcfa) {
      const l = await tx.select().from(investissements).where(eq(investissements.bailleurId, m.bailleurId));
      if (rembourseTropApres(l, id, d.montantFcfa)) {
        const autres = l.filter((x) => x.id !== id);
        const apporte = autres.filter((x) => x.type === 'apport').reduce((s, x) => s + x.montantFcfa, 0);
        const rembourse = autres.filter((x) => x.type === 'remboursement').reduce((s, x) => s + x.montantFcfa, 0);
        throw new BadRequestException(
          m.type === 'apport'
            ? `La ferme a déjà remboursé ${fcfaTexte(rembourse)} : l'apport ne peut pas descendre sous ${fcfaTexte(Math.max(1, rembourse - apporte))}.`
            : `Le remboursement ne peut pas dépasser ${fcfaTexte(Math.max(0, apporte - rembourse))} (ce que la ferme doit encore).`,
        );
      }
    }
    const champs = envoyes({ ...d, projet: m.type === 'apport' ? d.projet : undefined });
    if (!Object.keys(champs).length) throw new BadRequestException('Rien à modifier');
    await tx.update(investissements).set(champs).where(eq(investissements.id, id));
    return { ok: true, message: m.type === 'apport' ? 'Apport modifié.' : 'Remboursement modifié.' };
  }

  private async perte(tx: Tx, id: number, d: Donnees<'perte'>) {
    const [p] = await tx.select().from(pertes).where(eq(pertes.id, id));
    if (!p) throw new NotFoundException('Perte introuvable');
    const champs: Partial<typeof pertes.$inferInsert> = envoyes(d);
    if (d.quantite !== undefined && d.quantite !== p.quantite) {
      champs.coutFcfa = coutPerteCorrige(p.coutFcfa, p.quantite, d.quantite);
      if (p.lotId) {
        const [prod] = await tx.select().from(produits).where(eq(produits.id, p.produitId));
        const [lot] = await tx.select().from(lots).where(eq(lots.id, p.lotId)).for('update');
        if (lot) {
          await tx
            .update(lots)
            .set({ quantiteRestante: restantApresPerte(lot, p.quantite, d.quantite, prod?.piecesParUnite ?? 1) })
            .where(eq(lots.id, lot.id));
        }
      }
    }
    if (!Object.keys(champs).length) throw new BadRequestException('Rien à modifier');
    await tx.update(pertes).set(champs).where(eq(pertes.id, id));
    return { ok: true, message: 'Perte modifiée.' };
  }

  private async lot(tx: Tx, id: number, d: Donnees<'lot'>) {
    const [l] = await tx.select().from(lots).where(eq(lots.id, id)).for('update');
    if (!l) throw new NotFoundException('Lot introuvable');
    const { quantiteInitiale, fournisseurId, ...reste } = d;
    const champs: Partial<typeof lots.$inferInsert> = envoyes(reste);
    if (quantiteInitiale !== undefined && quantiteInitiale !== l.quantiteInitiale) {
      const restant = restantApresCorrection(l.quantiteInitiale, l.quantiteRestante, quantiteInitiale);
      if (restant === null) {
        const sorti = l.quantiteInitiale - l.quantiteRestante;
        throw new BadRequestException(`${sorti} unité${sorti > 1 ? 's' : ''} de ce lot ${sorti > 1 ? 'sont' : 'est'} déjà vendue${sorti > 1 ? 's' : ''} ou perdue${sorti > 1 ? 's' : ''} : la quantité ne peut pas descendre sous ${sorti}.`);
      }
      champs.quantiteInitiale = quantiteInitiale;
      champs.quantiteRestante = restant;
    }
    if (fournisseurId !== undefined) {
      champs.fournisseurId = fournisseurId;
      if (fournisseurId !== null) {
        const [f] = await tx.select().from(fournisseurs).where(eq(fournisseurs.id, fournisseurId));
        if (!f) throw new NotFoundException('Fournisseur introuvable');
        champs.fournisseur = f.nom;
      }
    }
    if (!Object.keys(champs).length) throw new BadRequestException('Rien à modifier');
    await tx.update(lots).set(champs).where(eq(lots.id, id));
    return { ok: true, message: `Lot ${l.code} modifié.` };
  }

  private async livreur(tx: Tx, id: number, d: Donnees<'livreur'>) {
    const [l] = await tx.select().from(livreurs).where(eq(livreurs.id, id));
    if (!l) throw new NotFoundException('Livreur introuvable');
    const champs = envoyes(d);
    if (!Object.keys(champs).length) throw new BadRequestException('Rien à modifier');
    await tx.update(livreurs).set(champs).where(eq(livreurs.id, id));
    // Le compte de connexion du livreur porte le même nom.
    if (d.nom && l.utilisateurId) await tx.update(utilisateurs).set({ nom: d.nom }).where(eq(utilisateurs.id, l.utilisateurId));
    return { ok: true, message: `Livreur ${d.nom ?? l.nom} modifié.` };
  }

  private async utilisateur(tx: Tx, id: number, d: Donnees<'utilisateur'>, moiId: number) {
    const [u] = await tx.select().from(utilisateurs).where(eq(utilisateurs.id, id));
    if (!u) throw new NotFoundException('Utilisateur introuvable');
    if (u.identifiant === IDENTIFIANT_PRINCIPAL && d.identifiant && d.identifiant !== u.identifiant)
      throw new BadRequestException("L'identifiant du compte principal ne peut pas changer.");
    if (u.id === moiId && d.role && d.role !== 'admin') throw new BadRequestException('Vous ne pouvez pas retirer vos propres droits d’administrateur.');
    const champs = envoyes(d);
    if (!Object.keys(champs).length) throw new BadRequestException('Rien à modifier');
    await tx.update(utilisateurs).set(champs).where(eq(utilisateurs.id, id));
    if (d.nom) await tx.update(livreurs).set({ nom: d.nom }).where(eq(livreurs.utilisateurId, id));
    return { ok: true, message: `Compte ${d.identifiant ?? u.identifiant} modifié.` };
  }
}

@Controller('modifications')
@UseGuards(AdminGuard)
export class ModificationsController {
  constructor(@Inject(ModificationsService) private readonly service: ModificationsService) {}

  @Patch(':type/:id')
  modifier(@Req() req: unknown, @Param('type') type: string, @Param('id', ParseIntPipe) id: number, @Body() corps: unknown) {
    return this.service.modifier(type, id, corps, utilisateurDe(req).id);
  }
}
