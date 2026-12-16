CREATE TABLE "tokenverbrauch" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"modell" text NOT NULL,
	"aufgabe" text NOT NULL,
	"eingabe_tokens" integer NOT NULL,
	"cache_gelesen_tokens" integer NOT NULL,
	"cache_geschrieben_tokens" integer NOT NULL,
	"ausgabe_tokens" integer NOT NULL,
	"zeitpunkt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tokenverbrauch" ADD CONSTRAINT "tokenverbrauch_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tokenverbrauch_person_id_idx" ON "tokenverbrauch" USING btree ("person_id","zeitpunkt");--> statement-breakpoint

-- Row-Level Security, siehe 0001. Das Gateway schreibt als turned_app im Namen der Person.
-- Ändern und Löschen sind nicht freigegeben: Der Verbrauch ist ein Protokoll und Grundlage des Kostenlimits.
ALTER TABLE tokenverbrauch ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE tokenverbrauch FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON tokenverbrauch TO turned_app;
--> statement-breakpoint
CREATE POLICY tokenverbrauch_eigene ON tokenverbrauch TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
