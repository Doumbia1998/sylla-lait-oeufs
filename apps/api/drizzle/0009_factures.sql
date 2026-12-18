CREATE TABLE "factures" (
	"id" serial PRIMARY KEY NOT NULL,
	"numero" text NOT NULL,
	"client_id" integer NOT NULL,
	"du" date NOT NULL,
	"au" date NOT NULL,
	"total_fcfa" integer NOT NULL,
	"reste_fcfa" integer NOT NULL,
	"contenu" jsonb NOT NULL,
	"cree_par" text,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "factures_numero_unique" UNIQUE("numero")
);
--> statement-breakpoint
ALTER TABLE "factures" ADD CONSTRAINT "factures_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "factures_client_idx" ON "factures" USING btree ("client_id");