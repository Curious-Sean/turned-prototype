ALTER TABLE "termin" DROP CONSTRAINT "termin_uhrzeit_nur_lerntermin";--> statement-breakpoint
ALTER TABLE "termin" ALTER COLUMN "thema_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "termin" ADD COLUMN "prioritaet" text DEFAULT 'normal' NOT NULL;--> statement-breakpoint
ALTER TABLE "termin" ADD COLUMN "ende_datum" date;--> statement-breakpoint
ALTER TABLE "termin" ADD COLUMN "ende_uhrzeit" time;--> statement-breakpoint
ALTER TABLE "todo" ADD COLUMN "anfang" date;--> statement-breakpoint
ALTER TABLE "todo" ADD COLUMN "anfang_uhrzeit" time;--> statement-breakpoint
ALTER TABLE "termin" ADD CONSTRAINT "termin_endzeit_nur_mit_enddatum" CHECK ("termin"."ende_uhrzeit" IS NULL OR "termin"."ende_datum" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "termin" ADD CONSTRAINT "termin_ende_nach_anfang" CHECK ("termin"."ende_datum" IS NULL OR "termin"."ende_datum" >= "termin"."datum");--> statement-breakpoint
ALTER TABLE "todo" ADD CONSTRAINT "todo_anfang_nur_mit_datum" CHECK ("todo"."anfang" IS NULL OR ("todo"."faellig" IS NOT NULL AND "todo"."anfang" <= "todo"."faellig"));--> statement-breakpoint
ALTER TABLE "todo" ADD CONSTRAINT "todo_anfangszeit_nur_mit_anfang" CHECK ("todo"."anfang_uhrzeit" IS NULL OR "todo"."anfang" IS NOT NULL);--> statement-breakpoint
-- Ticket 389: Die Person ändert beim Termin auch Thema, Priorität und Ende, beim Todo den Anfang.
GRANT UPDATE (thema_id, prioritaet, ende_datum, ende_uhrzeit) ON termin TO turned_app;
--> statement-breakpoint
GRANT UPDATE (anfang, anfang_uhrzeit) ON todo TO turned_app;
--> statement-breakpoint
-- Ticket 389: Ein Termin ohne Thema bleibt sichtbar. Einer mit Thema verschwindet weiter mit dem Thema im Papierkorb.
DROP POLICY termin_papierkorb ON termin;
--> statement-breakpoint
CREATE POLICY termin_papierkorb ON termin AS RESTRICTIVE FOR SELECT TO turned_app
  USING (termin.thema_id IS NULL OR EXISTS (SELECT 1 FROM thema x WHERE x.id = termin.thema_id));
