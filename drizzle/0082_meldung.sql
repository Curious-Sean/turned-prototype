CREATE TABLE "meldung" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ort" text NOT NULL,
	"kategorien" text[] DEFAULT '{}'::text[] NOT NULL,
	"freitext" text DEFAULT '' NOT NULL,
	"kontext" jsonb,
	"haekchen_fassung" text NOT NULL,
	"tag" date DEFAULT current_date NOT NULL
);
--> statement-breakpoint
-- Ticket 72: Row-Level Security wie bei modellwahl (0038). Jede angemeldete Person schreibt eine Meldung, keine liest,
-- ändert oder löscht eine, ausser dem Administrator beim Lesen. Ohne Person schreibt niemand.
ALTER TABLE meldung ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE meldung FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON meldung TO turned_app;
--> statement-breakpoint
CREATE POLICY meldung_schreiben ON meldung FOR INSERT TO turned_app WITH CHECK (aktuelle_person() IS NOT NULL);
--> statement-breakpoint
CREATE POLICY meldung_lesen ON meldung FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM person WHERE id = aktuelle_person() AND administrator));
