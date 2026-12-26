-- Ticket 385, entschieden am 22.12.2026 vom Gründer: Drehs am Glücksrad, und "Socken anzeigen" ist für neue Konten an.
CREATE TABLE "gluecksrad_dreh" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"zeitpunkt" timestamp with time zone DEFAULT now() NOT NULL,
	"ansicht" text NOT NULL,
	"ergebnis" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "person" ALTER COLUMN "socken_anzeigen" SET DEFAULT true;--> statement-breakpoint
ALTER TABLE "gluecksrad_dreh" ADD CONSTRAINT "gluecksrad_dreh_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

-- Ticket 385. Row-Level Security, siehe 0001. turned_app liest und legt nur Drehs der eigenen Person an.
ALTER TABLE gluecksrad_dreh ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE gluecksrad_dreh FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON gluecksrad_dreh TO turned_app;
--> statement-breakpoint
CREATE POLICY gluecksrad_dreh_eigene ON gluecksrad_dreh TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
