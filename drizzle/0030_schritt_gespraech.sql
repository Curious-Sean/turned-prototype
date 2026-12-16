ALTER TABLE "nachricht" ADD COLUMN "session_id" uuid;--> statement-breakpoint
ALTER TABLE "nachricht" ADD COLUMN "schritt_id" uuid;--> statement-breakpoint
ALTER TABLE "nachricht" ADD COLUMN "art" text;--> statement-breakpoint
ALTER TABLE "nachricht" ADD COLUMN "sicherheit" integer;--> statement-breakpoint
ALTER TABLE "schritt" ADD COLUMN "einschaetzung" text;--> statement-breakpoint
ALTER TABLE "tokenverbrauch" ADD COLUMN "session_id" uuid;--> statement-breakpoint
ALTER TABLE "nachricht" ADD CONSTRAINT "nachricht_session_fk" FOREIGN KEY ("session_id","person_id") REFERENCES "public"."session"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nachricht" ADD CONSTRAINT "nachricht_schritt_fk" FOREIGN KEY ("schritt_id","person_id") REFERENCES "public"."schritt"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "nachricht_session_id_idx" ON "nachricht" USING btree ("session_id","nr");--> statement-breakpoint

-- Ticket 13. Die Einschätzung schreibt der Ablauf des Schritts nach der ersten Antwort der Person.
-- Nachrichten bleiben ein Protokoll ohne Ändern und Löschen, siehe 0004. Die Policies aus 0004 und 0025 gelten weiter.
GRANT UPDATE (einschaetzung) ON schritt TO turned_app;
