CREATE TABLE "uebersicht_vorlage" (
	"person_id" text NOT NULL,
	"id" text DEFAULT gen_random_uuid()::text NOT NULL,
	"name" text,
	"fokus" text,
	"tiefe" text NOT NULL,
	"zeit" integer NOT NULL,
	"eintraege" integer,
	"folge" text NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uebersicht_vorlage_person_id_id_pk" PRIMARY KEY("person_id","id")
);
--> statement-breakpoint
ALTER TABLE "uebersicht_vorlage" ADD CONSTRAINT "uebersicht_vorlage_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Ticket 484. Row-Level Security, siehe 0001. turned_app liest, legt an, ändert und löscht nur Vorlagen der eigenen Person.
ALTER TABLE uebersicht_vorlage ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE uebersicht_vorlage FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON uebersicht_vorlage TO turned_app;
--> statement-breakpoint
GRANT UPDATE (name, fokus, tiefe, zeit, eintraege, folge) ON uebersicht_vorlage TO turned_app;
--> statement-breakpoint
CREATE POLICY uebersicht_vorlage_eigene ON uebersicht_vorlage TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
