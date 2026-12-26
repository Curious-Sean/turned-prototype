ALTER TABLE "session" ADD COLUMN "lernziel_pfeile" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- Ticket 377: Die Person setzt im Plan einer Session ohne Thema Pfeile zwischen den Lernzielen der Session.
GRANT UPDATE (lernziel_pfeile) ON session TO turned_app;
