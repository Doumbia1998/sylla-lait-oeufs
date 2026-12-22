import {
  boolean,
  index,
  integer,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  date,
  unique,
  jsonb,
} from 'drizzle-orm/pg-core';

// Tous les montants sont en FCFA, en nombres entiers.

export const categorieProduit = pgEnum('categorie_produit', ['lait', 'fene', 'oeufs', 'autre']);
export const statutCommande = pgEnum('statut_commande', [
  'a_preparer',
  'en_route',
  'livree',
  'annulee',
]);
export const modePaiement = pgEnum('mode_paiement', [
  'orange_money',
  'moov_money',
  'wave',
  'especes',
  /** Grand client : la commande s'ajoute à son compte (créance). */
  'credit',
]);
export const echeanceCredit = pgEnum('echeance_credit', ['jour', 'semaine', 'mois']);
export const modeReglement = pgEnum('mode_reglement', [
  'especes',
  'virement',
  'cheque',
  'orange_money',
  'moov_money',
  'wave',
]);
export const statutPaiement = pgEnum('statut_paiement', ['en_attente', 'paye']);
export const raisonPerte = pgEnum('raison_perte', ['casse', 'perime', 'tourne', 'autre']);
export const roleUtilisateur = pgEnum('role_utilisateur', ['admin', 'employe', 'livreur']);
export const typeLivreur = pgEnum('type_livreur', ['ferme', 'externe']);

/** Comptes de l'espace gestion, créés par un administrateur. */
export const utilisateurs = pgTable('utilisateurs', {
  id: serial('id').primaryKey(),
  nom: text('nom').notNull(),
  /** Ce que la personne tape pour se connecter (en minuscules). */
  identifiant: text('identifiant').notNull().unique(),
  motDePasseHash: text('mot_de_passe_hash').notNull(),
  role: roleUtilisateur('role').notNull().default('employe'),
  actif: boolean('actif').notNull().default(true),
  creeLe: timestamp('cree_le', { withTimezone: true }).notNull().defaultNow(),
});

/** Téléphones et ordinateurs qui reçoivent les notifications (Web Push). */
export const abonnementsPush = pgTable('abonnements_push', {
  id: serial('id').primaryKey(),
  /** null = compte principal (mot de passe ADMIN_PASSWORD). */
  utilisateurId: integer('utilisateur_id').references(() => utilisateurs.id, { onDelete: 'cascade' }),
  endpoint: text('endpoint').notNull().unique(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  creeLe: timestamp('cree_le', { withTimezone: true }).notNull().defaultNow(),
});

/** Réglages enregistrés par l'application elle-même (ex. clés des notifications). */
export const parametres = pgTable('parametres', {
  cle: text('cle').primaryKey(),
  valeur: text('valeur').notNull(),
});

export const produits = pgTable('produits', {
  id: serial('id').primaryKey(),
  categorie: categorieProduit('categorie').notNull(),
  nom: text('nom').notNull(),
  format: text('format').notNull(),
  /** Prix de vente. null = prix pas encore fixé (affiché « Prix sur demande »). */
  prixFcfa: integer('prix_fcfa'),
  /** Coût de revient d'une unité, pour calculer les marges. */
  coutFcfa: integer('cout_fcfa').notNull().default(0),
  /** Durée de conservation d'un lot, en heures. */
  conservationHeures: integer('conservation_heures').notNull().default(24),
  /** Seuil d'alerte de stock (en unités). */
  seuilAlerte: integer('seuil_alerte').notNull().default(0),
  /**
   * Nombre de pièces dans une unité vendue (30 pour un plateau d'œufs, 1 sinon).
   * Les pertes se déclarent en pièces : « 14 œufs cassés ».
   */
  piecesParUnite: integer('pieces_par_unite').notNull().default(1),
  actif: boolean('actif').notNull().default(true),
  ordre: integer('ordre').notNull().default(0),
});

export const clients = pgTable('clients', {
  id: serial('id').primaryKey(),
  nom: text('nom').notNull(),
  telephone: text('telephone').notNull().unique(),
  quartier: text('quartier'),
  /** Grand client : a un portail et peut commander à crédit. */
  grandClient: boolean('grand_client').notNull().default(false),
  /** Rythme de paiement convenu (chaque jour, semaine ou mois). */
  echeance: echeanceCredit('echeance'),
  /** Crédit maximum accordé. null = pas de limite. */
  plafondFcfa: integer('plafond_fcfa'),
  /** Quartier de livraison habituel (donne les frais). */
  zoneId: integer('zone_id'),
  /** Livraison offerte à partir de ce nombre d'unités commandées. null = toujours payante. */
  livraisonGratuiteDes: integer('livraison_gratuite_des'),
  /** Connexion au portail client. */
  identifiant: text('identifiant').unique(),
  motDePasseHash: text('mot_de_passe_hash'),
  portailActif: boolean('portail_actif').notNull().default(false),
  creeLe: timestamp('cree_le', { withTimezone: true }).notNull().defaultNow(),
});

/** Argent reçu d'un client pour régler son compte (créance). */
export const reglements = pgTable(
  'reglements',
  {
    id: serial('id').primaryKey(),
    clientId: integer('client_id')
      .notNull()
      .references(() => clients.id),
    montantFcfa: integer('montant_fcfa').notNull(),
    mode: modeReglement('mode').notNull(),
    /** N° de chèque, référence du virement ou de la transaction. */
    reference: text('reference'),
    recuLe: date('recu_le').notNull(),
    note: text('note'),
    enregistrePar: text('enregistre_par'),
    creeLe: timestamp('cree_le', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('reglements_client_idx').on(t.clientId)],
);

/** Quartiers livrés et frais de livraison payés par le client. */
export const zones = pgTable('zones', {
  id: serial('id').primaryKey(),
  nom: text('nom').notNull().unique(),
  fraisFcfa: integer('frais_fcfa').notNull().default(0),
  actif: boolean('actif').notNull().default(true),
});

/**
 * Livreurs moto-taxi. « ferme » : employé salarié, les frais de livraison reviennent à la ferme.
 * « externe » : commissionné, le client lui paie les frais à la réception.
 */
export const livreurs = pgTable('livreurs', {
  id: serial('id').primaryKey(),
  nom: text('nom').notNull(),
  telephone: text('telephone').notNull().unique(),
  type: typeLivreur('type').notNull().default('ferme'),
  /** Compte pour voir ses livraisons du jour dans l'application (rôle livreur). */
  utilisateurId: integer('utilisateur_id')
    .unique()
    .references(() => utilisateurs.id),
  actif: boolean('actif').notNull().default(true),
  creeLe: timestamp('cree_le', { withTimezone: true }).notNull().defaultNow(),
});

/** Argent remis à la ferme par un livreur (encaissements de la journée). */
export const versementsLivreurs = pgTable('versements_livreurs', {
  id: serial('id').primaryKey(),
  livreurId: integer('livreur_id')
    .notNull()
    .references(() => livreurs.id),
  jour: date('jour').notNull(),
  montantFcfa: integer('montant_fcfa').notNull(),
  recuPar: text('recu_par'),
  creeLe: timestamp('cree_le', { withTimezone: true }).notNull().defaultNow(),
});

export const commandes = pgTable(
  'commandes',
  {
    id: serial('id').primaryKey(),
    clientId: integer('client_id')
      .notNull()
      .references(() => clients.id),
    statut: statutCommande('statut').notNull().default('a_preparer'),
    modePaiement: modePaiement('mode_paiement').notNull(),
    statutPaiement: statutPaiement('statut_paiement').notNull().default('en_attente'),
    totalFcfa: integer('total_fcfa').notNull(),
    dateLivraison: date('date_livraison').notNull(),
    adresse: text('adresse'),
    note: text('note'),
    zoneId: integer('zone_id').references(() => zones.id),
    /** Frais de livraison payés par le client (selon le quartier). */
    fraisLivraisonFcfa: integer('frais_livraison_fcfa').notNull().default(0),
    livreurId: integer('livreur_id').references(() => livreurs.id),
    /** Argent reçu par le livreur à la livraison. */
    encaisseFcfa: integer('encaisse_fcfa'),
    /** Payée au livreur à la livraison (et non avant, par mobile money par exemple). */
    payeeALaLivraison: boolean('payee_a_la_livraison').notNull().default(false),
    livreeLe: timestamp('livree_le', { withTimezone: true }),
    /** Vente faite sur place (menu « Vente ») : remise au client tout de suite, sans passer par « Commandes ». */
    venteDirecte: boolean('vente_directe').notNull().default(false),
    /** Nom donné à la vente par un client divers : sans numéro, ou avec un numéro enregistré sous un autre nom. */
    acheteurNom: text('acheteur_nom'),
    /** Vente sur place payée plus tard : jour où l'argent est entré dans la caisse. null = payée le jour même. */
    payeLe: date('paye_le'),
    /** Nom de la dernière personne de l'équipe qui a changé le statut. */
    modifieePar: text('modifiee_par'),
    modifieeLe: timestamp('modifiee_le', { withTimezone: true }),
    creeLe: timestamp('cree_le', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('commandes_date_idx').on(t.dateLivraison)],
);

export const lignesCommande = pgTable('lignes_commande', {
  id: serial('id').primaryKey(),
  commandeId: integer('commande_id')
    .notNull()
    .references(() => commandes.id, { onDelete: 'cascade' }),
  produitId: integer('produit_id')
    .notNull()
    .references(() => produits.id),
  quantite: integer('quantite').notNull(),
  prixUnitaireFcfa: integer('prix_unitaire_fcfa').notNull(),
  coutUnitaireFcfa: integer('cout_unitaire_fcfa').notNull().default(0),
});

/** Fermes et aviculteurs qui livrent le lait et les œufs. Payés après la vente. */
export const fournisseurs = pgTable('fournisseurs', {
  id: serial('id').primaryKey(),
  nom: text('nom').notNull(),
  telephone: text('telephone').notNull().unique(),
  localite: text('localite'),
  actif: boolean('actif').notNull().default(true),
  /** Connexion au portail fournisseur. */
  identifiant: text('identifiant').unique(),
  motDePasseHash: text('mot_de_passe_hash'),
  portailActif: boolean('portail_actif').notNull().default(false),
  creeLe: timestamp('cree_le', { withTimezone: true }).notNull().defaultNow(),
});

/** Argent versé par la ferme à un fournisseur. */
export const paiementsFournisseurs = pgTable(
  'paiements_fournisseurs',
  {
    id: serial('id').primaryKey(),
    fournisseurId: integer('fournisseur_id')
      .notNull()
      .references(() => fournisseurs.id),
    montantFcfa: integer('montant_fcfa').notNull(),
    mode: modeReglement('mode').notNull(),
    reference: text('reference'),
    payeLe: date('paye_le').notNull(),
    note: text('note'),
    enregistrePar: text('enregistre_par'),
    creeLe: timestamp('cree_le', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('paiements_fournisseurs_idx').on(t.fournisseurId)],
);

/** Un lot = une collecte ou une production (ex. 14 L de lait collectés à 6 h). */
export const lots = pgTable(
  'lots',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull().unique(),
    produitId: integer('produit_id')
      .notNull()
      .references(() => produits.id),
    quantiteInitiale: integer('quantite_initiale').notNull(),
    quantiteRestante: integer('quantite_restante').notNull(),
    collecteLe: timestamp('collecte_le', { withTimezone: true }).notNull().defaultNow(),
    expireLe: timestamp('expire_le', { withTimezone: true }).notNull(),
    fournisseur: text('fournisseur'),
    fournisseurId: integer('fournisseur_id').references(() => fournisseurs.id),
    /** Prix d'achat d'une unité à ce fournisseur, pour ce lot (le prix peut changer). */
    prixAchatFcfa: integer('prix_achat_fcfa'),
  },
  (t) => [index('lots_expire_idx').on(t.expireLe)],
);

export const pertes = pgTable('pertes', {
  id: serial('id').primaryKey(),
  produitId: integer('produit_id')
    .notNull()
    .references(() => produits.id),
  lotId: integer('lot_id').references(() => lots.id),
  quantite: integer('quantite').notNull(),
  raison: raisonPerte('raison').notNull(),
  coutFcfa: integer('cout_fcfa').notNull(),
  note: text('note'),
  creeLe: timestamp('cree_le', { withTimezone: true }).notNull().defaultNow(),
});

/** Clients du site qui veulent être prévenus quand un produit épuisé revient en stock. */
export const alertesStock = pgTable(
  'alertes_stock',
  {
    id: serial('id').primaryKey(),
    produitId: integer('produit_id')
      .notNull()
      .references(() => produits.id, { onDelete: 'cascade' }),
    endpoint: text('endpoint').notNull(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    creeLe: timestamp('cree_le', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('alertes_stock_produit_endpoint').on(t.produitId, t.endpoint)],
);

/** Dépenses de la ferme : charbon, électricité, salaires, transport, emballages… */
export const depenses = pgTable(
  'depenses',
  {
    id: serial('id').primaryKey(),
    jour: date('jour').notNull(),
    categorie: text('categorie').notNull(),
    montantFcfa: integer('montant_fcfa').notNull(),
    mode: modeReglement('mode').notNull().default('especes'),
    /** À qui l'argent a été donné (employé, fournisseur de charbon, EDM…). */
    beneficiaire: text('beneficiaire'),
    description: text('description'),
    enregistrePar: text('enregistre_par'),
    creeLe: timestamp('cree_le', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('depenses_jour_idx').on(t.jour)],
);

/** Factures des grands clients. Le contenu est figé à la création : la facture ne change plus. */
export const factures = pgTable(
  'factures',
  {
    id: serial('id').primaryKey(),
    /** FAC-2026-0001 : un compteur par année. */
    numero: text('numero').notNull().unique(),
    clientId: integer('client_id')
      .notNull()
      .references(() => clients.id),
    du: date('du').notNull(),
    au: date('au').notNull(),
    totalFcfa: integer('total_fcfa').notNull(),
    resteFcfa: integer('reste_fcfa').notNull(),
    contenu: jsonb('contenu').notNull(),
    creePar: text('cree_par'),
    creeLe: timestamp('cree_le', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('factures_client_idx').on(t.clientId)],
);

/**
 * Bailleurs : la personne (ou l'organisme) qui finance les projets de la ferme.
 * Tout l'argent apporté est dû au bailleur et remboursé petit à petit, sans intérêts.
 */
export const bailleurs = pgTable('bailleurs', {
  id: serial('id').primaryKey(),
  nom: text('nom').notNull(),
  telephone: text('telephone'),
  note: text('note'),
  actif: boolean('actif').notNull().default(true),
  creeLe: timestamp('cree_le', { withTimezone: true }).notNull().defaultNow(),
});

/** apport : argent reçu du bailleur (la ferme lui doit plus) ; remboursement : argent rendu (la ferme lui doit moins). */
export const typeInvestissement = pgEnum('type_investissement', ['apport', 'remboursement']);

export const investissements = pgTable(
  'investissements',
  {
    id: serial('id').primaryKey(),
    bailleurId: integer('bailleur_id')
      .notNull()
      .references(() => bailleurs.id),
    type: typeInvestissement('type').notNull(),
    jour: date('jour').notNull(),
    montantFcfa: integer('montant_fcfa').notNull(),
    mode: modeReglement('mode').notNull().default('especes'),
    /** Projet financé (poulailler, étable, moto…), pour un apport. */
    projet: text('projet'),
    /**
     * L'argent passe par la caisse de la ferme (entrée pour un apport, sortie pour un remboursement).
     * Faux quand le bailleur paie directement un achat (ex. il paie lui-même le fournisseur du matériel).
     */
    dansCaisse: boolean('dans_caisse').notNull().default(true),
    reference: text('reference'),
    note: text('note'),
    enregistrePar: text('enregistre_par'),
    creeLe: timestamp('cree_le', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('investissements_bailleur_idx').on(t.bailleurId), index('investissements_jour_idx').on(t.jour)],
);
