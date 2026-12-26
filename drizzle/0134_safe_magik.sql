ALTER TABLE "person" ADD COLUMN "uebersicht_ausgeblendet" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
-- Ticket 290: Die Person blendet Kästen der Übersicht selbst aus und ein.
GRANT UPDATE (uebersicht_ausgeblendet) ON person TO turned_app;