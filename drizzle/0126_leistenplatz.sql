CREATE TABLE "leistenplatz" (
	"person_id" text NOT NULL,
	"eintrag_id" uuid NOT NULL,
	"platz" integer NOT NULL,
	CONSTRAINT "leistenplatz_pk" PRIMARY KEY("person_id","eintrag_id")
);
--> statement-breakpoint
ALTER TABLE "leistenplatz" ADD CONSTRAINT "leistenplatz_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Ticket 251: Row-Level Security wie bei lernzielplan (0106), ohne Regel für den Papierkorb: Ein Platz verrät nichts.
ALTER TABLE leistenplatz ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE leistenplatz FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON leistenplatz TO turned_app;
--> statement-breakpoint
GRANT UPDATE (platz) ON leistenplatz TO turned_app;
--> statement-breakpoint
CREATE POLICY leistenplatz_eigene ON leistenplatz TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
