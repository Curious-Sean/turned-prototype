ALTER TABLE "person" ADD COLUMN "zwischenfrage" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "zwischenfrage_sekunden" integer DEFAULT 5 NOT NULL;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "xp_anzeigen" boolean DEFAULT true NOT NULL;--> statement-breakpoint
-- Ticket 40: Einstellungen "Zwischenfrage beim Warten" mit "Erscheint nach" und "XP anzeigen", wie im Mockup.
-- Row-Level Security von person gilt, siehe 0001: turned_app ändert nur die Zeile der eigenen Person. Die Sprache darf
-- turned_app schon seit 0001 ändern.
GRANT UPDATE (zwischenfrage, zwischenfrage_sekunden, xp_anzeigen) ON person TO turned_app;
