ALTER TABLE "planung" ALTER COLUMN "max_stunden" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "externer_kalender" ADD COLUMN "veraltet" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Ticket 594: Von Hand ergänzt. turned_app darf nur einzelne Spalten ändern.
GRANT UPDATE (veraltet) ON externer_kalender TO turned_app;
