-- Ticket 43: mehrere Modellanbieter. Leere Tokenwerte heissen "vom Anbieter nicht gemeldet", nicht 0.
ALTER TABLE "tokenverbrauch" ALTER COLUMN "eingabe_tokens" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "tokenverbrauch" ALTER COLUMN "cache_gelesen_tokens" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "tokenverbrauch" ALTER COLUMN "cache_geschrieben_tokens" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "tokenverbrauch" ALTER COLUMN "ausgabe_tokens" DROP NOT NULL;--> statement-breakpoint
-- Bisherige Zeilen stammen alle von Anthropic. Der Vorgabewert füllt sie und fällt danach weg.
ALTER TABLE "tokenverbrauch" ADD COLUMN "anbieter" text DEFAULT 'anthropic' NOT NULL;--> statement-breakpoint
ALTER TABLE "tokenverbrauch" ALTER COLUMN "anbieter" DROP DEFAULT;
