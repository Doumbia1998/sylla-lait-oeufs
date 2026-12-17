CREATE TABLE "fournisseurs" (
	"id" serial PRIMARY KEY NOT NULL,
	"nom" text NOT NULL,
	"telephone" text NOT NULL,
	"localite" text,
	"actif" boolean DEFAULT true NOT NULL,
	"identifiant" text,
	"mot_de_passe_hash" text,
	"portail_actif" boolean DEFAULT false NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fournisseurs_telephone_unique" UNIQUE("telephone"),
	CONSTRAINT "fournisseurs_identifiant_unique" UNIQUE("identifiant")
);
--> statement-breakpoint
CREATE TABLE "paiements_fournisseurs" (
	"id" serial PRIMARY KEY NOT NULL,
	"fournisseur_id" integer NOT NULL,
	"montant_fcfa" integer NOT NULL,
	"mode" "mode_reglement" NOT NULL,
	"reference" text,
	"paye_le" date NOT NULL,
	"note" text,
	"enregistre_par" text,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "lots" ADD COLUMN "fournisseur_id" integer;--> statement-breakpoint
ALTER TABLE "lots" ADD COLUMN "prix_achat_fcfa" integer;--> statement-breakpoint
ALTER TABLE "paiements_fournisseurs" ADD CONSTRAINT "paiements_fournisseurs_fournisseur_id_fournisseurs_id_fk" FOREIGN KEY ("fournisseur_id") REFERENCES "public"."fournisseurs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "paiements_fournisseurs_idx" ON "paiements_fournisseurs" USING btree ("fournisseur_id");--> statement-breakpoint
ALTER TABLE "lots" ADD CONSTRAINT "lots_fournisseur_id_fournisseurs_id_fk" FOREIGN KEY ("fournisseur_id") REFERENCES "public"."fournisseurs"("id") ON DELETE no action ON UPDATE no action;