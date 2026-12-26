CREATE TABLE "meldung_anhang" (
	"meldung_id" uuid PRIMARY KEY NOT NULL,
	"art" text NOT NULL,
	"groesse" integer NOT NULL,
	"daten" "bytea" NOT NULL
);
--> statement-breakpoint
ALTER TABLE "meldung_anhang" ADD CONSTRAINT "meldung_anhang_meldung_id_meldung_id_fk" FOREIGN KEY ("meldung_id") REFERENCES "public"."meldung"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Ticket 357: Row-Level Security wie bei meldung (0082). Jede angemeldete Person hängt eine Datei an, nur der
-- Administrator liest sie, niemand ändert oder löscht sie. Gelöscht wird sie mit der Meldung.
ALTER TABLE meldung_anhang ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE meldung_anhang FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON meldung_anhang TO turned_app;
--> statement-breakpoint
CREATE POLICY meldung_anhang_schreiben ON meldung_anhang FOR INSERT TO turned_app WITH CHECK (aktuelle_person() IS NOT NULL);
--> statement-breakpoint
CREATE POLICY meldung_anhang_lesen ON meldung_anhang FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM person WHERE id = aktuelle_person() AND administrator));
