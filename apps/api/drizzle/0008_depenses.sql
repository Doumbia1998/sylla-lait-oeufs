CREATE TABLE "depenses" (
	"id" serial PRIMARY KEY NOT NULL,
	"jour" date NOT NULL,
	"categorie" text NOT NULL,
	"montant_fcfa" integer NOT NULL,
	"mode" "mode_reglement" DEFAULT 'especes' NOT NULL,
	"beneficiaire" text,
	"description" text,
	"enregistre_par" text,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "depenses_jour_idx" ON "depenses" USING btree ("jour");