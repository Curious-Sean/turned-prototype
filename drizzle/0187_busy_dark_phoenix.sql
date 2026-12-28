ALTER TABLE "planung_thema" ADD COLUMN "erledigt_am" date;--> statement-breakpoint
-- Ticket 595: Von Hand ergänzt. turned_app darf nur einzelne Spalten ändern.
GRANT UPDATE (erledigt_am) ON planung_thema TO turned_app;
