CREATE TABLE "eigener_schluessel" (
	"person_id" text PRIMARY KEY NOT NULL,
	"anbieter" text NOT NULL,
	"modell_gut" text NOT NULL,
	"modell_guenstig" text,
	"schluessel" text NOT NULL,
	"geaendert_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tokenverbrauch" ALTER COLUMN "kosten_dollar" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "tokenverbrauch" ADD COLUMN "modus" text DEFAULT 'turned' NOT NULL;--> statement-breakpoint
ALTER TABLE "eigener_schluessel" ADD CONSTRAINT "eigener_schluessel_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Ticket 51, ADR 0007: Ohne Preis im Katalog gibt es nur Aufrufe mit eigenem Schlüssel. Im Modus "turned" braucht das
-- Kostenlimit die Kosten jedes Aufrufs.
ALTER TABLE tokenverbrauch ADD CONSTRAINT tokenverbrauch_kosten_im_modus_turned
  CHECK (modus = 'eigenerSchluessel' OR kosten_dollar IS NOT NULL);
--> statement-breakpoint
-- Row-Level Security wie in 0001: Jede Person liest, schreibt, ändert und löscht nur ihren eigenen Schlüssel.
ALTER TABLE eigener_schluessel ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE eigener_schluessel FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON eigener_schluessel TO turned_app;
--> statement-breakpoint
CREATE POLICY eigener_schluessel_eigene ON eigener_schluessel TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
