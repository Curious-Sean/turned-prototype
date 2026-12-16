ALTER TABLE "dokument" ADD COLUMN "erste_seite" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "dokument" ADD COLUMN "bildseiten" jsonb;