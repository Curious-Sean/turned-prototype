-- Ticket 37: Pausenlänge des Pomodoro und Countdown pro Frage in den Einstellungen der Person, "Zeit abgelaufen" am Versuch.
ALTER TABLE "person" ADD COLUMN "pomodoro_pause" integer DEFAULT 5 NOT NULL;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "countdown" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "countdown_sekunden" integer DEFAULT 90 NOT NULL;--> statement-breakpoint
ALTER TABLE "versuch" ADD COLUMN "zeit_abgelaufen" boolean DEFAULT false NOT NULL;--> statement-breakpoint

-- Row-Level Security von person gilt, siehe 0001: turned_app ändert nur die Zeile der eigenen Person.
GRANT UPDATE (pomodoro_pause, countdown, countdown_sekunden) ON person TO turned_app;
--> statement-breakpoint
-- Der Code vermerkt "Zeit abgelaufen", sobald die Person antwortet, siehe 0031.
GRANT UPDATE (zeit_abgelaufen) ON versuch TO turned_app;
