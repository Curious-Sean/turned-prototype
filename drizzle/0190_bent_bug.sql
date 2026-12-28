ALTER TABLE "planung" ADD COLUMN "reserve" boolean DEFAULT true NOT NULL;--> statement-breakpoint
-- Ticket 598: Von Hand ergänzt. turned_app darf nur einzelne Spalten ändern.
GRANT UPDATE (reserve) ON planung TO turned_app;
