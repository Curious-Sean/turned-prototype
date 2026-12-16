-- Ticket 57: eine Priorität pro Lernziel, niedrig, normal oder hoch, siehe 02-datenmodell.md, "Lernziel". Ersetzt die
-- zwei Skalen von 1 bis 5 für Prüfung und Praxis aus 0020. Bestehende Lernziele bekommen über den Standard normal.
-- Ändern darf turned_app die Priorität erst mit Ticket 35.
ALTER TABLE "lernziel" DROP CONSTRAINT "lernziel_prioritaet_pruefung";--> statement-breakpoint
ALTER TABLE "lernziel" DROP CONSTRAINT "lernziel_prioritaet_praxis";--> statement-breakpoint
ALTER TABLE "lernziel" ADD COLUMN "prioritaet" text DEFAULT 'normal' NOT NULL;--> statement-breakpoint
ALTER TABLE "lernziel" DROP COLUMN "prioritaet_pruefung";--> statement-breakpoint
ALTER TABLE "lernziel" DROP COLUMN "prioritaet_praxis";--> statement-breakpoint
ALTER TABLE "lernziel" ADD CONSTRAINT "lernziel_prioritaet" CHECK ("lernziel"."prioritaet" IN ('niedrig', 'normal', 'hoch'));