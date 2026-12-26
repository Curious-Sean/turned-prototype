ALTER TABLE "session" ADD COLUMN "exakt_werte" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "session" ADD COLUMN "exakt_vorschlaege" jsonb DEFAULT '[]'::jsonb NOT NULL;