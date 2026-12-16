ALTER TABLE "thema" ALTER COLUMN "materialtreue" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "thema" ALTER COLUMN "materialtreue" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "session" ADD COLUMN "fuer_thema" jsonb DEFAULT '{"weglassen":true,"tiefenfilter":true,"materialtreue":true}'::jsonb NOT NULL;--> statement-breakpoint
-- Ticket 87. Weglassen, Tiefenfilter und Materialtreue stellt die Person in "Neue Session" und "Anpassen" ein, mit
-- Häkchen "Für alle Sessions dieses Themas" (02-datenmodell.md, "Regeln"). Die Materialtreue eines Themas ist leer, bis
-- eine Session sie mit Häkchen setzt; so füllt eine später zugeordnete Session nur leere Felder. Bestehende Themen
-- behalten ihren Wert. Die Regeln der Row-Level Security aus 0025 gelten weiter.
GRANT UPDATE (weglassen, tiefenfilter, fuer_thema) ON session TO turned_app;
