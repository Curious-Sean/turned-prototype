-- Ticket 96: Eigene Notizen. inhalt ist BlockNote-JSON, markdown schreibt der Server bei jedem Speichern aus inhalt.
CREATE TABLE "notiz" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"titel" text DEFAULT '' NOT NULL,
	"inhalt" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"markdown" text DEFAULT '' NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"geaendert_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "notiz" ADD CONSTRAINT "notiz_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notiz_person_id_idx" ON "notiz" USING btree ("person_id","angelegt_am");--> statement-breakpoint

-- Row-Level Security, siehe 0001. turned_app liest, legt an und ändert nur Notizen der eigenen Person.
-- Löschen kommt mit dem Papierkorb (Ticket 99).
ALTER TABLE notiz ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE notiz FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON notiz TO turned_app;
--> statement-breakpoint
GRANT UPDATE (titel, inhalt, markdown, geaendert_am) ON notiz TO turned_app;
--> statement-breakpoint
CREATE POLICY notiz_eigene ON notiz TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
