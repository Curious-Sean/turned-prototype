ALTER TABLE "session" ADD COLUMN "abruf_antwort" jsonb;--> statement-breakpoint
-- Ticket 366: Vormerken und Leeren der Antwort aus dem Abruf während der Planerstellung.
GRANT UPDATE (abruf_antwort) ON session TO turned_app;
