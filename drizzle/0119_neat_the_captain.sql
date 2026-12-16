ALTER TABLE "person" ADD COLUMN "stricken" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "strickstuecke" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Ticket 227: Die Person schaltet "Turny strickt" in den Einstellungen. Fertige Strickstücke zählt POST /api/strickstueck.
GRANT UPDATE (stricken, strickstuecke) ON person TO turned_app;
