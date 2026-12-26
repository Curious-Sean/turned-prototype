-- Ticket 342: Warum Schritt 1 der Pipeline zum Einlesen eine Seite meldet. Leer heisst nicht gemeldet.
ALTER TABLE "seite" ADD COLUMN "meldegruende" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
-- Seiten von vor Ticket 342 meldete nur das Skript.
UPDATE "seite" SET "meldegruende" = '["eigenes-bild"]'::jsonb WHERE "bildlastig";
