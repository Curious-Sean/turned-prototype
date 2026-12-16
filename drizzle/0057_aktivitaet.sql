-- Ticket 37: aktive Minuten, siehe 02-datenmodell.md, Tabelle aktivitaet. Höchstens eine Zeile pro Person und Minute.
CREATE TABLE "aktivitaet" (
	"person_id" text NOT NULL,
	"minute" timestamp with time zone NOT NULL,
	CONSTRAINT "aktivitaet_pk" PRIMARY KEY("person_id","minute")
);
--> statement-breakpoint
ALTER TABLE "aktivitaet" ADD CONSTRAINT "aktivitaet_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

-- Ticket 37. Row-Level Security, siehe 0001. turned_app liest und legt nur aktive Minuten der eigenen Person an.
ALTER TABLE aktivitaet ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE aktivitaet FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON aktivitaet TO turned_app;
--> statement-breakpoint
CREATE POLICY aktivitaet_eigene ON aktivitaet TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
