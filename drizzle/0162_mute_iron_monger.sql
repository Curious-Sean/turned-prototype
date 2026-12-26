ALTER TABLE "thema" ADD COLUMN "exakt_vorschlaege" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- Ticket 420: Die Person streicht vorgeschlagene Exakt-Werte, Turny ergänzt sie.
GRANT UPDATE (exakt_vorschlaege) ON thema TO turned_app;
