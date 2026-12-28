ALTER TABLE "person" ADD COLUMN "mistral_ocr" boolean DEFAULT true NOT NULL;--> statement-breakpoint
-- Ticket 562: Die Rolle der App darf person nur Spalte für Spalte ändern, siehe drizzle/0001.
GRANT UPDATE ("mistral_ocr") ON "person" TO turned_app;
