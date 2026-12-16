CREATE TABLE "nebenfrage" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"session_id" uuid NOT NULL,
	"frage" text NOT NULL,
	"rueckfrage" text,
	"gedanke" text,
	"antwort" text,
	"zeitpunkt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "nebenfrage" ADD CONSTRAINT "nebenfrage_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nebenfrage" ADD CONSTRAINT "nebenfrage_session_fk" FOREIGN KEY ("session_id","person_id") REFERENCES "public"."session"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "nebenfrage_person_id_idx" ON "nebenfrage" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "nebenfrage_session_id_idx" ON "nebenfrage" USING btree ("session_id");--> statement-breakpoint

-- Ticket 120. Row-Level Security, siehe 0001. turned_app sieht und schreibt nur Nebenfragen der eigenen Person. Ändern
-- darf sie nur, was nach der Frage kommt: Rückfrage, Gedanke und Antwort.
ALTER TABLE nebenfrage ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE nebenfrage FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON nebenfrage TO turned_app;
--> statement-breakpoint
GRANT UPDATE (rueckfrage, gedanke, antwort) ON nebenfrage TO turned_app;
--> statement-breakpoint
CREATE POLICY nebenfrage_eigene ON nebenfrage TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
