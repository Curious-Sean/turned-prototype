CREATE TABLE "ueberspringen" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"session_id" uuid NOT NULL,
	"versuch_id" uuid,
	"nachricht_id" uuid NOT NULL,
	"art" text NOT NULL,
	"gruende" text[] DEFAULT '{}'::text[] NOT NULL,
	"anderer" text DEFAULT '' NOT NULL,
	"zeitpunkt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "versuch" ADD COLUMN "format" text DEFAULT 'free_recall' NOT NULL;--> statement-breakpoint
ALTER TABLE "versuch" ADD COLUMN "optionen" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "versuch" ADD COLUMN "richtige_option" integer;--> statement-breakpoint
ALTER TABLE "versuch" ADD COLUMN "option" integer;--> statement-breakpoint
ALTER TABLE "ueberspringen" ADD CONSTRAINT "ueberspringen_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ueberspringen" ADD CONSTRAINT "ueberspringen_session_fk" FOREIGN KEY ("session_id","person_id") REFERENCES "public"."session"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ueberspringen" ADD CONSTRAINT "ueberspringen_versuch_fk" FOREIGN KEY ("versuch_id","person_id") REFERENCES "public"."versuch"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ueberspringen_person_id_idx" ON "ueberspringen" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "ueberspringen_session_id_idx" ON "ueberspringen" USING btree ("session_id");--> statement-breakpoint

-- Ticket 23. Row-Level Security, siehe 0001. turned_app sieht und schreibt nur übersprungene Fragen der eigenen Person.
-- Ein Überspringen bleibt, wie die Person es abschickte.
ALTER TABLE ueberspringen ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE ueberspringen FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON ueberspringen TO turned_app;
--> statement-breakpoint
CREATE POLICY ueberspringen_eigene ON ueberspringen TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint
-- Die gewählte Option einer Multiple-Choice-Frage hält die App mit der Antwort fest.
GRANT UPDATE (option) ON versuch TO turned_app;
