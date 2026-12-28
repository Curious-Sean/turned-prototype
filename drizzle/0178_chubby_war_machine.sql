ALTER TABLE "thema" ADD COLUMN "fachzeichen_vorschlag" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "thema" ADD COLUMN "fachzeichen" jsonb;--> statement-breakpoint
-- Ticket 555: Die Person ändert die Fachzeichen ihres Themas. Rechte zum Ändern vergibt diese Tabelle pro Spalte.
GRANT UPDATE (fachzeichen_vorschlag, fachzeichen) ON thema TO turned_app;
