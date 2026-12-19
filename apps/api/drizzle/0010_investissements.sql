CREATE TYPE "public"."type_investissement" AS ENUM('apport', 'remboursement');--> statement-breakpoint
CREATE TABLE "bailleurs" (
	"id" serial PRIMARY KEY NOT NULL,
	"nom" text NOT NULL,
	"telephone" text,
	"note" text,
	"actif" boolean DEFAULT true NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "investissements" (
	"id" serial PRIMARY KEY NOT NULL,
	"bailleur_id" integer NOT NULL,
	"type" "type_investissement" NOT NULL,
	"jour" date NOT NULL,
	"montant_fcfa" integer NOT NULL,
	"mode" "mode_reglement" DEFAULT 'especes' NOT NULL,
	"projet" text,
	"dans_caisse" boolean DEFAULT true NOT NULL,
	"reference" text,
	"note" text,
	"enregistre_par" text,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "investissements" ADD CONSTRAINT "investissements_bailleur_id_bailleurs_id_fk" FOREIGN KEY ("bailleur_id") REFERENCES "public"."bailleurs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "investissements_bailleur_idx" ON "investissements" USING btree ("bailleur_id");--> statement-breakpoint
CREATE INDEX "investissements_jour_idx" ON "investissements" USING btree ("jour");