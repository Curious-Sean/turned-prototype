ALTER TABLE "nachricht" DROP CONSTRAINT "nachricht_schritt_fk";
--> statement-breakpoint
ALTER TABLE "session" ADD COLUMN "als_naechstes" uuid;--> statement-breakpoint
ALTER TABLE "nachricht" ADD CONSTRAINT "nachricht_schritt_fk" FOREIGN KEY ("schritt_id","person_id") REFERENCES "public"."schritt"("id","person_id") ON DELETE SET NULL ("schritt_id") ON UPDATE no action;--> statement-breakpoint
-- Ticket 553: Die App setzt und leert die Wahl aus "Als Nächstes lernen".
GRANT UPDATE (als_naechstes) ON session TO turned_app;
