-- Ticket 05: Kostenlimit pro Woche. Leeres Limit heisst: Startwert aus der Konfiguration.
ALTER TABLE "person" ADD COLUMN "kostenlimit_dollar" numeric;--> statement-breakpoint
-- Bisherige Aufrufe haben keine gerechneten Kosten. Der Vorgabewert setzt sie auf 0 und fällt danach weg.
ALTER TABLE "tokenverbrauch" ADD COLUMN "kosten_dollar" numeric DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "tokenverbrauch" ALTER COLUMN "kosten_dollar" DROP DEFAULT;
