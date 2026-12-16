ALTER TABLE "fragekarte_antwort" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "fragekarte_antwort" CASCADE;--> statement-breakpoint
ALTER TABLE "karteikarte" ADD COLUMN "abfrage_versuch_id" uuid;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "karteikarten_alle_themen" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "karteikarte" ADD CONSTRAINT "karteikarte_abfrage_versuch_fk" FOREIGN KEY ("abfrage_versuch_id","person_id") REFERENCES "public"."versuch"("id","person_id") ON DELETE set null ("abfrage_versuch_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "karteikarte" ADD CONSTRAINT "karteikarte_abfrage_versuch_eindeutig" UNIQUE("abfrage_versuch_id");--> statement-breakpoint
-- Ticket 154: Häkchen "Karteikarten aus allen Themen". Row-Level Security von person gilt, siehe 0001.
GRANT UPDATE (karteikarten_alle_themen) ON person TO turned_app;--> statement-breakpoint
-- Ticket 154: Die Abfrage im Gespräch übernimmt die vorausgeschriebene Abfragefrage als ihren Versuch.
GRANT UPDATE (art, schritt_id, anlaeufe) ON versuch TO turned_app;
