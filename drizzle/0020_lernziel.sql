-- Ticket 11: Lernziele mit Grundlagen und Kurzbeschreibung des Themas, siehe 02-datenmodell.md, "Lernziel".
-- Mit person_id in den Schlüsseln: Ein Lernziel hängt nur an einem Thema derselben Person, eine Grundlage verbindet nur
-- Lernziele derselben Person. Postgres prüft Fremdschlüssel ohne Row-Level Security.
CREATE TABLE "lernziel" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"thema_id" uuid NOT NULL,
	"nr" integer NOT NULL,
	"wortlaut" text NOT NULL,
	"denkstufe" text NOT NULL,
	"erkennbar_an" text DEFAULT '' NOT NULL,
	"prioritaet_pruefung" integer NOT NULL,
	"prioritaet_praxis" integer NOT NULL,
	"stand" text DEFAULT 'open' NOT NULL,
	"aus_kontext_entfernt" boolean DEFAULT false NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lernziel_nr_eindeutig" UNIQUE("thema_id","nr"),
	CONSTRAINT "lernziel_id_person_id_eindeutig" UNIQUE("id","person_id"),
	CONSTRAINT "lernziel_prioritaet_pruefung" CHECK ("lernziel"."prioritaet_pruefung" BETWEEN 1 AND 5),
	CONSTRAINT "lernziel_prioritaet_praxis" CHECK ("lernziel"."prioritaet_praxis" BETWEEN 1 AND 5)
);
--> statement-breakpoint
CREATE TABLE "lernziel_grundlage" (
	"person_id" text NOT NULL,
	"lernziel_id" uuid NOT NULL,
	"grundlage_id" uuid NOT NULL,
	CONSTRAINT "lernziel_grundlage_pk" PRIMARY KEY("lernziel_id","grundlage_id"),
	CONSTRAINT "lernziel_grundlage_nicht_selbst" CHECK ("lernziel_grundlage"."lernziel_id" <> "lernziel_grundlage"."grundlage_id")
);
--> statement-breakpoint
ALTER TABLE "thema" ADD COLUMN "kurzbeschreibung" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "lernziel" ADD CONSTRAINT "lernziel_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lernziel" ADD CONSTRAINT "lernziel_thema_fk" FOREIGN KEY ("thema_id","person_id") REFERENCES "public"."thema"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lernziel_grundlage" ADD CONSTRAINT "lernziel_grundlage_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lernziel_grundlage" ADD CONSTRAINT "lernziel_grundlage_lernziel_fk" FOREIGN KEY ("lernziel_id","person_id") REFERENCES "public"."lernziel"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lernziel_grundlage" ADD CONSTRAINT "lernziel_grundlage_grundlage_fk" FOREIGN KEY ("grundlage_id","person_id") REFERENCES "public"."lernziel"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lernziel_person_id_idx" ON "lernziel" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "lernziel_grundlage_person_id_idx" ON "lernziel_grundlage" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "lernziel_grundlage_grundlage_id_idx" ON "lernziel_grundlage" USING btree ("grundlage_id");
--> statement-breakpoint

-- Row-Level Security, siehe 0001. turned_app liest und legt nur Lernziele und Grundlagen der eigenen Person an.
-- Ändern darf sie am Thema zusätzlich die Kurzbeschreibung. Prioritäten, Stand und Kontext ändern spätere Tickets.
ALTER TABLE lernziel ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE lernziel FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON lernziel TO turned_app;
--> statement-breakpoint
CREATE POLICY lernziel_eigene ON lernziel TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint
ALTER TABLE lernziel_grundlage ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE lernziel_grundlage FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON lernziel_grundlage TO turned_app;
--> statement-breakpoint
CREATE POLICY lernziel_grundlage_eigene ON lernziel_grundlage TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint
GRANT UPDATE (kurzbeschreibung) ON thema TO turned_app;
