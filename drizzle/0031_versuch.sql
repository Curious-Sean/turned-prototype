CREATE TABLE "bewertungspunkt" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"versuch_id" uuid NOT NULL,
	"nr" integer NOT NULL,
	"wortlaut" text NOT NULL,
	"dokument_id" uuid,
	"seite" integer,
	"zeitmarke" text,
	"pruefergebnis" text NOT NULL,
	"urteil" text,
	CONSTRAINT "bewertungspunkt_nr_eindeutig" UNIQUE("versuch_id","nr")
);
--> statement-breakpoint
CREATE TABLE "versuch" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"session_id" uuid NOT NULL,
	"schritt_id" uuid NOT NULL,
	"art" text NOT NULL,
	"frage" text NOT NULL,
	"eigenschaften" text[] DEFAULT '{}'::text[] NOT NULL,
	"lernziel_id" uuid,
	"anlaeufe" integer DEFAULT 1 NOT NULL,
	"maengel" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"gestellt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"antwort" text,
	"sicherheit" integer,
	"beantwortet_am" timestamp with time zone,
	"antwortzeit_ms" integer,
	CONSTRAINT "versuch_id_person_id_eindeutig" UNIQUE("id","person_id")
);
--> statement-breakpoint
ALTER TABLE "bewertungspunkt" ADD CONSTRAINT "bewertungspunkt_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bewertungspunkt" ADD CONSTRAINT "bewertungspunkt_versuch_fk" FOREIGN KEY ("versuch_id","person_id") REFERENCES "public"."versuch"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bewertungspunkt" ADD CONSTRAINT "bewertungspunkt_dokument_fk" FOREIGN KEY ("dokument_id","person_id") REFERENCES "public"."dokument"("id","person_id") ON DELETE set null ("dokument_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "versuch" ADD CONSTRAINT "versuch_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "versuch" ADD CONSTRAINT "versuch_session_fk" FOREIGN KEY ("session_id","person_id") REFERENCES "public"."session"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "versuch" ADD CONSTRAINT "versuch_schritt_fk" FOREIGN KEY ("schritt_id","person_id") REFERENCES "public"."schritt"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "versuch" ADD CONSTRAINT "versuch_lernziel_fk" FOREIGN KEY ("lernziel_id","person_id") REFERENCES "public"."lernziel"("id","person_id") ON DELETE set null ("lernziel_id") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bewertungspunkt_person_id_idx" ON "bewertungspunkt" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "versuch_person_id_idx" ON "versuch" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "versuch_schritt_id_idx" ON "versuch" USING btree ("schritt_id","gestellt_am");
--> statement-breakpoint

-- Ticket 15. Bei den Fremdschlüsseln auf lernziel und dokument setzt das Löschen nur die eigene Spalte leer, person_id
-- bleibt. Von Hand ergänzt, drizzle-kit kennt die Spaltenliste bei SET NULL nicht.

-- Row-Level Security, siehe 0001. turned_app sieht und schreibt nur Versuche und Bewertungspunkte der eigenen Person.
-- Am Versuch ändert sie nur die Antwort. Bewertungspunkte stehen fest, bevor die Person antwortet, und bleiben so.
ALTER TABLE versuch ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE versuch FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON versuch TO turned_app;
--> statement-breakpoint
GRANT UPDATE (antwort, sicherheit, beantwortet_am, antwortzeit_ms) ON versuch TO turned_app;
--> statement-breakpoint
CREATE POLICY versuch_eigene ON versuch TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint
ALTER TABLE bewertungspunkt ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE bewertungspunkt FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON bewertungspunkt TO turned_app;
--> statement-breakpoint
CREATE POLICY bewertungspunkt_eigene ON bewertungspunkt TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
