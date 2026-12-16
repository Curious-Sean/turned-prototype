-- Ticket 49: Klicks auf Attrappen, höchstens einer pro Person und Attrappe, siehe 02-datenmodell.md, Tabelle attrappe_klick.
CREATE TABLE "attrappe_klick" (
	"person_id" text NOT NULL,
	"attrappe" text NOT NULL,
	CONSTRAINT "attrappe_klick_pk" PRIMARY KEY("person_id","attrappe")
);
--> statement-breakpoint
ALTER TABLE "attrappe_klick" ADD CONSTRAINT "attrappe_klick_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

-- Row-Level Security, siehe 0001. turned_app liest und legt nur Klicks der eigenen Person an.
ALTER TABLE attrappe_klick ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE attrappe_klick FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON attrappe_klick TO turned_app;
--> statement-breakpoint
CREATE POLICY attrappe_klick_eigene ON attrappe_klick TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
