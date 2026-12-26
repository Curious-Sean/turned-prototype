ALTER TABLE "session" ADD COLUMN "ordner_id" uuid;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_ordner_fk" FOREIGN KEY ("ordner_id","person_id") REFERENCES "public"."ordner"("id","person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "session_ordner_id_idx" ON "session" USING btree ("ordner_id");--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_thema_oder_ordner" CHECK ("session"."thema_id" IS NULL OR "session"."ordner_id" IS NULL);--> statement-breakpoint
-- Ticket 340: Die App setzt den Ordner einer Session ohne Thema.
GRANT UPDATE (ordner_id) ON session TO turned_app;
