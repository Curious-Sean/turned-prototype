-- Ticket 85: "Aufgabe" meint nur noch die Übung zu einem Lernziel (GLOSSARY.md). Wofür ein Modellaufruf war, heisst
-- "Zweck des Modellaufrufs". Umbenennen statt neu anlegen, so bleibt der Verbrauch bisheriger Aufrufe erhalten.
ALTER TABLE "tokenverbrauch" RENAME COLUMN "aufgabe" TO "zweck";--> statement-breakpoint
-- Ticket 85: Pro Lernziel schaltet die Person in der Lernzielliste "Aufgabe" an oder aus, Standard aus
-- (03-lernablauf.md, "Ablauf pro Schritt", Punkt 6).
ALTER TABLE "lernziel" ADD COLUMN "aufgabe" boolean DEFAULT false NOT NULL;--> statement-breakpoint
GRANT UPDATE (aufgabe) ON lernziel TO turned_app;--> statement-breakpoint
-- Ticket 85: Jede Etappe einer Aufgabe ist ein Versuch der Art "aufgabe". Die Etappen samt Musterantworten stehen an
-- Etappe 1. Neue Spalten nur beim Anlegen, dafür reicht das bestehende GRANT INSERT auf versuch.
ALTER TABLE "versuch" ADD COLUMN "aufgabe_id" uuid;--> statement-breakpoint
ALTER TABLE "versuch" ADD COLUMN "etappe" integer;--> statement-breakpoint
ALTER TABLE "versuch" ADD COLUMN "etappen" jsonb;
