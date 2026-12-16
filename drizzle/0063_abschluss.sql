CREATE TABLE "nacherzaehlung" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"session_id" uuid NOT NULL,
	"text" text,
	"skizze_id" uuid,
	"bewertung" jsonb,
	"zeitpunkt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reibung" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"session_id" uuid NOT NULL,
	"punkte" text[] DEFAULT '{}'::text[] NOT NULL,
	"text" text DEFAULT '' NOT NULL,
	"uebersprungen" boolean DEFAULT false NOT NULL,
	"zeitpunkt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "session" ADD COLUMN "abschliessen_am" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "nacherzaehlung" ADD CONSTRAINT "nacherzaehlung_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nacherzaehlung" ADD CONSTRAINT "nacherzaehlung_session_fk" FOREIGN KEY ("session_id","person_id") REFERENCES "public"."session"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nacherzaehlung" ADD CONSTRAINT "nacherzaehlung_skizze_fk" FOREIGN KEY ("skizze_id","person_id") REFERENCES "public"."skizze"("id","person_id") ON DELETE set null ("skizze_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reibung" ADD CONSTRAINT "reibung_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reibung" ADD CONSTRAINT "reibung_session_fk" FOREIGN KEY ("session_id","person_id") REFERENCES "public"."session"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "nacherzaehlung_person_id_idx" ON "nacherzaehlung" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "nacherzaehlung_session_id_idx" ON "nacherzaehlung" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "reibung_person_id_idx" ON "reibung" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "reibung_session_id_idx" ON "reibung" USING btree ("session_id");--> statement-breakpoint

-- Ticket 27. Row-Level Security, siehe 0001. turned_app sieht und schreibt nur Nacherzählungen und Reibungsantworten der
-- eigenen Person und ändert keine davon. Status und abschliessen_am der Session setzt sie bei Unterbrechen, Weitermachen, Abschliessen und nach der Reibungsfrage.
ALTER TABLE nacherzaehlung ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE nacherzaehlung FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON nacherzaehlung TO turned_app;
--> statement-breakpoint
CREATE POLICY nacherzaehlung_eigene ON nacherzaehlung TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint
ALTER TABLE reibung ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE reibung FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON reibung TO turned_app;
--> statement-breakpoint
CREATE POLICY reibung_eigene ON reibung TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint
GRANT UPDATE (status, abschliessen_am) ON session TO turned_app;
