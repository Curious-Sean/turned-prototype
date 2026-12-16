ALTER TABLE "karteikarte" ADD COLUMN "fehler_versuch_id" uuid;--> statement-breakpoint
ALTER TABLE "versuch" ADD COLUMN "fehler_geuebt" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "versuch" ADD COLUMN "fehler_behoben" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "karteikarte" ADD CONSTRAINT "karteikarte_fehler_versuch_fk" FOREIGN KEY ("fehler_versuch_id","person_id") REFERENCES "public"."versuch"("id","person_id") ON DELETE set null ("fehler_versuch_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "karteikarte" ADD CONSTRAINT "karteikarte_fehler_versuch_eindeutig" UNIQUE("fehler_versuch_id");--> statement-breakpoint

-- Ticket 33, "Meine Fehler". turned_app zählt das Üben eines Fehlers mit seiner Karte und hält fest, ob er behoben ist.
-- Row-Level Security wie in 0031. Die Karte nennt ihren Fehler nur beim Anlegen, dafür reicht INSERT aus 0050.
GRANT UPDATE (fehler_geuebt, fehler_behoben) ON versuch TO turned_app;
