-- Rahmenfeld Setting wie im Mockup: wo und wie die Person das Gelernte braucht.
ALTER TABLE "thema" ADD COLUMN "setting" text DEFAULT '' NOT NULL;
--> statement-breakpoint
-- Row-Level Security gilt für die ganze Zeile, siehe 0008. turned_app darf die neue Spalte ändern wie die übrigen des Rahmens.
GRANT UPDATE (setting) ON thema TO turned_app;
