ALTER TABLE "person" ADD COLUMN "begruessung_gesehen" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Ticket 41: Turnys Begrüssung beim ersten Login. Row-Level Security von person gilt, siehe 0001: turned_app ändert nur
-- die Zeile der eigenen Person.
GRANT UPDATE (begruessung_gesehen) ON person TO turned_app;
