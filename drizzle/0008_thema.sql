-- Ticket 06: Thema mit Rahmen. Materialtreue ohne Wahl strikt, siehe 03-lernablauf.md.
CREATE TABLE "thema" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"name" text NOT NULL,
	"startwahl" text NOT NULL,
	"hintergrund" text DEFAULT '' NOT NULL,
	"weglassen" text DEFAULT '' NOT NULL,
	"tiefenfilter" text DEFAULT '' NOT NULL,
	"exakt_werte" text DEFAULT '' NOT NULL,
	"materialtreue" text DEFAULT 'strikt' NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "thema" ADD CONSTRAINT "thema_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "thema_person_id_idx" ON "thema" USING btree ("person_id");--> statement-breakpoint

-- Row-Level Security, siehe 0001. turned_app liest und legt nur Themen der eigenen Person an.
ALTER TABLE thema ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE thema FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON thema TO turned_app;
--> statement-breakpoint
CREATE POLICY thema_eigene ON thema TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
