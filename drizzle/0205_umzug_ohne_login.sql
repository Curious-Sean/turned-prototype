ALTER TABLE "person" ADD COLUMN "umzug" text;
--> statement-breakpoint
-- Ticket 696: Jede Person, die es vor dem Update gab, bekommt ihre Schlüssel aus der Verwaltung und einmal den Hinweis.
UPDATE person SET umzug = 'offen';
--> statement-breakpoint
GRANT UPDATE (umzug) ON person TO turned_app;
