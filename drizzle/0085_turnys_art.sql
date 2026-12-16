ALTER TABLE "person" ADD COLUMN "turny_begeistert" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "turny_ermutigend" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "turny_eigener_text" text DEFAULT '' NOT NULL;--> statement-breakpoint
-- Ticket 90: Einstellung "Turnys Art". Row-Level Security von person gilt, siehe 0001: turned_app ändert nur die Zeile
-- der eigenen Person.
GRANT UPDATE (turny_begeistert, turny_ermutigend, turny_eigener_text) ON person TO turned_app;
