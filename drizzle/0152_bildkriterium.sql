ALTER TABLE "person" ADD COLUMN "bildkriterium" text DEFAULT '' NOT NULL;--> statement-breakpoint
-- Ticket 345: Die Person hinterlegt in den Einstellungen einen Satz, welche Bilder für sie Lerninhalt sind.
GRANT UPDATE (bildkriterium) ON person TO turned_app;
