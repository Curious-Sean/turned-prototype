CREATE TABLE "hinweis" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"versuch_id" uuid NOT NULL,
	"nachricht_id" uuid NOT NULL,
	"kategorie" text NOT NULL,
	"wortlaut" text NOT NULL,
	"nr" integer NOT NULL,
	"angefordert" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "konzept" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"thema_id" uuid,
	"session_id" uuid,
	"name" text NOT NULL,
	"stand" text DEFAULT 'open' NOT NULL,
	"fehlvorstellung_wortlaut" text,
	"fehlvorstellung_ursache" text,
	"fehlvorstellung_sicherheit" integer,
	"fehlvorstellung_versuch_id" uuid,
	CONSTRAINT "konzept_id_person_id_eindeutig" UNIQUE("id","person_id"),
	CONSTRAINT "konzept_thema_oder_session" CHECK (("konzept"."thema_id" IS NULL) <> ("konzept"."session_id" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "bewertungspunkt" ADD COLUMN "konzept_id" uuid;--> statement-breakpoint
ALTER TABLE "versuch" ADD COLUMN "ursprung_id" uuid;--> statement-breakpoint
ALTER TABLE "versuch" ADD COLUMN "abgeschlossen" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "hinweis" ADD CONSTRAINT "hinweis_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hinweis" ADD CONSTRAINT "hinweis_versuch_fk" FOREIGN KEY ("versuch_id","person_id") REFERENCES "public"."versuch"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "konzept" ADD CONSTRAINT "konzept_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "konzept" ADD CONSTRAINT "konzept_thema_fk" FOREIGN KEY ("thema_id","person_id") REFERENCES "public"."thema"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "konzept" ADD CONSTRAINT "konzept_session_fk" FOREIGN KEY ("session_id","person_id") REFERENCES "public"."session"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "konzept" ADD CONSTRAINT "konzept_fehlvorstellung_versuch_fk" FOREIGN KEY ("fehlvorstellung_versuch_id","person_id") REFERENCES "public"."versuch"("id","person_id") ON DELETE set null ("fehlvorstellung_versuch_id") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hinweis_person_id_idx" ON "hinweis" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "hinweis_versuch_id_idx" ON "hinweis" USING btree ("versuch_id");--> statement-breakpoint
CREATE INDEX "konzept_person_id_idx" ON "konzept" USING btree ("person_id");--> statement-breakpoint
CREATE UNIQUE INDEX "konzept_name_im_thema" ON "konzept" USING btree ("thema_id","name") WHERE "konzept"."thema_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "konzept_name_in_session" ON "konzept" USING btree ("session_id","name") WHERE "konzept"."thema_id" IS NULL;--> statement-breakpoint
ALTER TABLE "bewertungspunkt" ADD CONSTRAINT "bewertungspunkt_konzept_fk" FOREIGN KEY ("konzept_id","person_id") REFERENCES "public"."konzept"("id","person_id") ON DELETE set null ("konzept_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "versuch" ADD CONSTRAINT "versuch_ursprung_fk" FOREIGN KEY ("ursprung_id","person_id") REFERENCES "public"."versuch"("id","person_id") ON DELETE cascade ON UPDATE no action;;--> statement-breakpoint

-- Ticket 17. Bei den Fremdschlüsseln mit SET NULL setzt das Löschen nur die eigene Spalte leer, person_id bleibt. Von
-- Hand ergänzt wie in 0031.

-- Row-Level Security, siehe 0001. turned_app sieht und schreibt nur Konzepte und Hinweise der eigenen Person.
-- Ein Hinweis bleibt, wie Turny ihn gab. Am Konzept ändert die App nur Stand und Fehlvorstellung.
ALTER TABLE konzept ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE konzept FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON konzept TO turned_app;
--> statement-breakpoint
GRANT UPDATE (stand, fehlvorstellung_wortlaut, fehlvorstellung_ursache, fehlvorstellung_sicherheit, fehlvorstellung_versuch_id) ON konzept TO turned_app;
--> statement-breakpoint
CREATE POLICY konzept_eigene ON konzept TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint
ALTER TABLE hinweis ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE hinweis FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON hinweis TO turned_app;
--> statement-breakpoint
CREATE POLICY hinweis_eigene ON hinweis TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint
-- Das Ende einer Kette aus Lernzielfrage und Schleifen hält die App am Versuch fest.
GRANT UPDATE (abgeschlossen) ON versuch TO turned_app;
