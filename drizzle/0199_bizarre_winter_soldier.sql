ALTER TABLE "planung_thema" ADD COLUMN "verteilung" text DEFAULT 'anfang' NOT NULL;--> statement-breakpoint
-- Ticket 670: Von Hand ergänzt.
GRANT UPDATE (verteilung) ON planung_thema TO turned_app;
