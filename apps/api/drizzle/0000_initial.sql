CREATE TYPE "public"."categorie_produit" AS ENUM('lait', 'fene', 'oeufs');--> statement-breakpoint
CREATE TYPE "public"."mode_paiement" AS ENUM('orange_money', 'moov_money', 'wave', 'especes');--> statement-breakpoint
CREATE TYPE "public"."raison_perte" AS ENUM('casse', 'perime', 'tourne', 'autre');--> statement-breakpoint
CREATE TYPE "public"."statut_commande" AS ENUM('a_preparer', 'en_route', 'livree', 'annulee');--> statement-breakpoint
CREATE TYPE "public"."statut_paiement" AS ENUM('en_attente', 'paye');--> statement-breakpoint
CREATE TABLE "clients" (
	"id" serial PRIMARY KEY NOT NULL,
	"nom" text NOT NULL,
	"telephone" text NOT NULL,
	"quartier" text,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "clients_telephone_unique" UNIQUE("telephone")
);
--> statement-breakpoint
CREATE TABLE "commandes" (
	"id" serial PRIMARY KEY NOT NULL,
	"client_id" integer NOT NULL,
	"statut" "statut_commande" DEFAULT 'a_preparer' NOT NULL,
	"mode_paiement" "mode_paiement" NOT NULL,
	"statut_paiement" "statut_paiement" DEFAULT 'en_attente' NOT NULL,
	"total_fcfa" integer NOT NULL,
	"date_livraison" date NOT NULL,
	"adresse" text,
	"note" text,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lignes_commande" (
	"id" serial PRIMARY KEY NOT NULL,
	"commande_id" integer NOT NULL,
	"produit_id" integer NOT NULL,
	"quantite" integer NOT NULL,
	"prix_unitaire_fcfa" integer NOT NULL,
	"cout_unitaire_fcfa" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lots" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"produit_id" integer NOT NULL,
	"quantite_initiale" integer NOT NULL,
	"quantite_restante" integer NOT NULL,
	"collecte_le" timestamp with time zone DEFAULT now() NOT NULL,
	"expire_le" timestamp with time zone NOT NULL,
	"fournisseur" text,
	CONSTRAINT "lots_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "pertes" (
	"id" serial PRIMARY KEY NOT NULL,
	"produit_id" integer NOT NULL,
	"lot_id" integer,
	"quantite" integer NOT NULL,
	"raison" "raison_perte" NOT NULL,
	"cout_fcfa" integer NOT NULL,
	"note" text,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "produits" (
	"id" serial PRIMARY KEY NOT NULL,
	"categorie" "categorie_produit" NOT NULL,
	"nom" text NOT NULL,
	"format" text NOT NULL,
	"prix_fcfa" integer,
	"cout_fcfa" integer DEFAULT 0 NOT NULL,
	"conservation_heures" integer DEFAULT 24 NOT NULL,
	"seuil_alerte" integer DEFAULT 0 NOT NULL,
	"pieces_par_unite" integer DEFAULT 1 NOT NULL,
	"actif" boolean DEFAULT true NOT NULL,
	"ordre" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "commandes" ADD CONSTRAINT "commandes_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lignes_commande" ADD CONSTRAINT "lignes_commande_commande_id_commandes_id_fk" FOREIGN KEY ("commande_id") REFERENCES "public"."commandes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lignes_commande" ADD CONSTRAINT "lignes_commande_produit_id_produits_id_fk" FOREIGN KEY ("produit_id") REFERENCES "public"."produits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lots" ADD CONSTRAINT "lots_produit_id_produits_id_fk" FOREIGN KEY ("produit_id") REFERENCES "public"."produits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pertes" ADD CONSTRAINT "pertes_produit_id_produits_id_fk" FOREIGN KEY ("produit_id") REFERENCES "public"."produits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pertes" ADD CONSTRAINT "pertes_lot_id_lots_id_fk" FOREIGN KEY ("lot_id") REFERENCES "public"."lots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "commandes_date_idx" ON "commandes" USING btree ("date_livraison");--> statement-breakpoint
CREATE INDEX "lots_expire_idx" ON "lots" USING btree ("expire_le");