CREATE TYPE "public"."type_livreur" AS ENUM('ferme', 'externe');--> statement-breakpoint
ALTER TYPE "public"."role_utilisateur" ADD VALUE 'livreur';--> statement-breakpoint
CREATE TABLE "livreurs" (
	"id" serial PRIMARY KEY NOT NULL,
	"nom" text NOT NULL,
	"telephone" text NOT NULL,
	"type" "type_livreur" DEFAULT 'ferme' NOT NULL,
	"utilisateur_id" integer,
	"actif" boolean DEFAULT true NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "livreurs_telephone_unique" UNIQUE("telephone"),
	CONSTRAINT "livreurs_utilisateur_id_unique" UNIQUE("utilisateur_id")
);
--> statement-breakpoint
CREATE TABLE "versements_livreurs" (
	"id" serial PRIMARY KEY NOT NULL,
	"livreur_id" integer NOT NULL,
	"jour" date NOT NULL,
	"montant_fcfa" integer NOT NULL,
	"recu_par" text,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "zones" (
	"id" serial PRIMARY KEY NOT NULL,
	"nom" text NOT NULL,
	"frais_fcfa" integer DEFAULT 0 NOT NULL,
	"actif" boolean DEFAULT true NOT NULL,
	CONSTRAINT "zones_nom_unique" UNIQUE("nom")
);
--> statement-breakpoint
ALTER TABLE "commandes" ADD COLUMN "zone_id" integer;--> statement-breakpoint
ALTER TABLE "commandes" ADD COLUMN "frais_livraison_fcfa" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "commandes" ADD COLUMN "livreur_id" integer;--> statement-breakpoint
ALTER TABLE "commandes" ADD COLUMN "encaisse_fcfa" integer;--> statement-breakpoint
ALTER TABLE "commandes" ADD COLUMN "livree_le" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "livreurs" ADD CONSTRAINT "livreurs_utilisateur_id_utilisateurs_id_fk" FOREIGN KEY ("utilisateur_id") REFERENCES "public"."utilisateurs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "versements_livreurs" ADD CONSTRAINT "versements_livreurs_livreur_id_livreurs_id_fk" FOREIGN KEY ("livreur_id") REFERENCES "public"."livreurs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commandes" ADD CONSTRAINT "commandes_zone_id_zones_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."zones"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commandes" ADD CONSTRAINT "commandes_livreur_id_livreurs_id_fk" FOREIGN KEY ("livreur_id") REFERENCES "public"."livreurs"("id") ON DELETE no action ON UPDATE no action;