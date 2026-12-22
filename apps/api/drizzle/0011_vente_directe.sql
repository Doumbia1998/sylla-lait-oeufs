ALTER TABLE "commandes" ADD COLUMN "vente_directe" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "commandes" ADD COLUMN "acheteur_nom" text;--> statement-breakpoint
ALTER TABLE "commandes" ADD COLUMN "paye_le" date;