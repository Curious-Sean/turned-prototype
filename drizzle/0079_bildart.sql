ALTER TABLE "bildbeschreibung" ALTER COLUMN "text" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "bildbeschreibung" ADD COLUMN "art" text DEFAULT 'beschreibung' NOT NULL;--> statement-breakpoint
ALTER TABLE "bildbeschreibung" ADD CONSTRAINT "bildbeschreibung_text_nach_art" CHECK (("bildbeschreibung"."art" = 'nichts_noetig') = ("bildbeschreibung"."text" IS NULL));