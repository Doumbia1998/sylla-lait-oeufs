CREATE TABLE "alertes_stock" (
	"id" serial PRIMARY KEY NOT NULL,
	"produit_id" integer NOT NULL,
	"endpoint" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "alertes_stock_produit_endpoint" UNIQUE("produit_id","endpoint")
);
--> statement-breakpoint
ALTER TABLE "alertes_stock" ADD CONSTRAINT "alertes_stock_produit_id_produits_id_fk" FOREIGN KEY ("produit_id") REFERENCES "public"."produits"("id") ON DELETE cascade ON UPDATE no action;