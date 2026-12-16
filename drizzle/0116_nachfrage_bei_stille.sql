ALTER TABLE "person" ADD COLUMN "nachfrage_bei_stille" boolean DEFAULT true NOT NULL;--> statement-breakpoint
-- Ticket 172: Die Person schaltet "Nachfrage bei Stille" in den Einstellungen.
GRANT UPDATE (nachfrage_bei_stille) ON person TO turned_app;
