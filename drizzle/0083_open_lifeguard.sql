ALTER TABLE "session" ADD COLUMN "planmodus" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
-- Ticket 83: Den Planmodus schaltet die Person, im Planmodus ändert der Code Schritte und ihre Lernziele.
GRANT UPDATE (planmodus) ON session TO turned_app;
--> statement-breakpoint
GRANT UPDATE (nr, name, voraussetzungen) ON schritt TO turned_app;
--> statement-breakpoint
GRANT DELETE ON schritt TO turned_app;
--> statement-breakpoint
GRANT DELETE ON schritt_lernziel TO turned_app;
