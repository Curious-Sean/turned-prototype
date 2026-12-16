CREATE TABLE "dienstschluessel" (
	"person_id" text NOT NULL,
	"dienst" text NOT NULL,
	"schluessel" text NOT NULL,
	"geaendert_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dienstschluessel_pk" PRIMARY KEY("person_id","dienst")
);
--> statement-breakpoint
ALTER TABLE "dienstschluessel" ADD CONSTRAINT "dienstschluessel_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Row-Level Security wie bei eigener_schluessel (0076): Jede Person liest, schreibt, ändert und löscht nur ihre eigenen
-- Schlüssel (Ticket 202).
ALTER TABLE dienstschluessel ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE dienstschluessel FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON dienstschluessel TO turned_app;
--> statement-breakpoint
CREATE POLICY dienstschluessel_eigene ON dienstschluessel TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
