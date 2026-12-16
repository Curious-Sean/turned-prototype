-- "Dein Hintergrund": gilt für alle Themen der Person, siehe 02-datenmodell.md, Tabelle person.
ALTER TABLE "person" ADD COLUMN "hintergrund" text DEFAULT '' NOT NULL;
--> statement-breakpoint
-- Row-Level Security von person gilt, siehe 0001: turned_app ändert nur die Zeile der eigenen Person.
GRANT UPDATE (hintergrund) ON person TO turned_app;
