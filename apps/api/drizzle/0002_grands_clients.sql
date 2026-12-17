CREATE TYPE "public"."echeance_credit" AS ENUM('jour', 'semaine', 'mois');--> statement-breakpoint
CREATE TYPE "public"."mode_reglement" AS ENUM('especes', 'virement', 'cheque', 'orange_money', 'moov_money', 'wave');--> statement-breakpoint
ALTER TYPE "public"."mode_paiement" ADD VALUE 'credit';--> statement-breakpoint
CREATE TABLE "reglements" (
	"id" serial PRIMARY KEY NOT NULL,
	"client_id" integer NOT NULL,
	"montant_fcfa" integer NOT NULL,
	"mode" "mode_reglement" NOT NULL,
	"reference" text,
	"recu_le" date NOT NULL,
	"note" text,
	"enregistre_par" text,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "grand_client" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "echeance" "echeance_credit";--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "plafond_fcfa" integer;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "identifiant" text;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "mot_de_passe_hash" text;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "portail_actif" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "reglements" ADD CONSTRAINT "reglements_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reglements_client_idx" ON "reglements" USING btree ("client_id");--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_identifiant_unique" UNIQUE("identifiant");