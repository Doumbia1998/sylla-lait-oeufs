CREATE TYPE "public"."role_utilisateur" AS ENUM('admin', 'employe');--> statement-breakpoint
CREATE TABLE "abonnements_push" (
	"id" serial PRIMARY KEY NOT NULL,
	"utilisateur_id" integer,
	"endpoint" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "abonnements_push_endpoint_unique" UNIQUE("endpoint")
);
--> statement-breakpoint
CREATE TABLE "parametres" (
	"cle" text PRIMARY KEY NOT NULL,
	"valeur" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "utilisateurs" (
	"id" serial PRIMARY KEY NOT NULL,
	"nom" text NOT NULL,
	"identifiant" text NOT NULL,
	"mot_de_passe_hash" text NOT NULL,
	"role" "role_utilisateur" DEFAULT 'employe' NOT NULL,
	"actif" boolean DEFAULT true NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "utilisateurs_identifiant_unique" UNIQUE("identifiant")
);
--> statement-breakpoint
ALTER TABLE "commandes" ADD COLUMN "modifiee_par" text;--> statement-breakpoint
ALTER TABLE "commandes" ADD COLUMN "modifiee_le" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "abonnements_push" ADD CONSTRAINT "abonnements_push_utilisateur_id_utilisateurs_id_fk" FOREIGN KEY ("utilisateur_id") REFERENCES "public"."utilisateurs"("id") ON DELETE cascade ON UPDATE no action;