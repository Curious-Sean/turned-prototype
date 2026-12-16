-- Ticket 07: Upload und Einlesen, siehe 02-datenmodell.md, Tabellen dokument und seite.
-- Mit person_id im Schlüssel liegt ein Dokument nur in einem Thema derselben Person, eine Seite nur in einem Dokument
-- derselben Person: Postgres prüft Fremdschlüssel ohne Row-Level Security. Die Eindeutigkeit auf thema kommt aus 0016.
CREATE TABLE "dokument" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"thema_id" uuid NOT NULL,
	"art" text NOT NULL,
	"dateiname" text NOT NULL,
	"fingerabdruck" text NOT NULL,
	"seitenzahl" integer NOT NULL,
	"woerter" integer,
	"nicht_vertraulich_am" timestamp with time zone NOT NULL,
	"nicht_vertraulich_fassung" text NOT NULL,
	"status" text DEFAULT 'wird_eingelesen' NOT NULL,
	"inhaltsverzeichnis" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"hochgeladen_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dokument_fingerabdruck_eindeutig" UNIQUE("thema_id","fingerabdruck"),
	CONSTRAINT "dokument_id_person_id_eindeutig" UNIQUE("id","person_id")
);
--> statement-breakpoint
CREATE TABLE "seite" (
	"person_id" text NOT NULL,
	"dokument_id" uuid NOT NULL,
	"nr" integer NOT NULL,
	"zeitmarke" text,
	"text" text NOT NULL,
	"zeichen" integer NOT NULL,
	"bilder" integer NOT NULL,
	"bildlastig" boolean NOT NULL,
	CONSTRAINT "seite_pk" PRIMARY KEY("dokument_id","nr")
);
--> statement-breakpoint
ALTER TABLE "dokument" ADD CONSTRAINT "dokument_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dokument" ADD CONSTRAINT "dokument_thema_fk" FOREIGN KEY ("thema_id","person_id") REFERENCES "public"."thema"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seite" ADD CONSTRAINT "seite_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seite" ADD CONSTRAINT "seite_dokument_fk" FOREIGN KEY ("dokument_id","person_id") REFERENCES "public"."dokument"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dokument_person_id_idx" ON "dokument" USING btree ("person_id","fingerabdruck");--> statement-breakpoint
CREATE INDEX "seite_person_id_idx" ON "seite" USING btree ("person_id");
--> statement-breakpoint

-- Row-Level Security, siehe 0001. turned_app sieht und schreibt nur Dokumente und Seiten der eigenen Person.
-- Ändern darf sie am Dokument nur, was das Einlesen setzt. Seiten löscht der Worker, bevor er ein Dokument
-- nach einem Abbruch neu einliest.
ALTER TABLE dokument ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE dokument FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON dokument TO turned_app;
--> statement-breakpoint
GRANT UPDATE (status, inhaltsverzeichnis) ON dokument TO turned_app;
--> statement-breakpoint
CREATE POLICY dokument_eigene ON dokument TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint
ALTER TABLE seite ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE seite FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON seite TO turned_app;
--> statement-breakpoint
CREATE POLICY seite_eigene ON seite TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint

-- Warteschlange pg-boss, siehe 01-architektur.md. Sie legt ihre Tabellen beim ersten Start selbst an, als turned_app,
-- in diesem eigenen Schema. Dort stehen nur Aufträge mit Dokument und Person, kein Inhalt. Die Prüfung der
-- Row-Level Security betrifft nur das Schema public.
CREATE SCHEMA IF NOT EXISTS pgboss AUTHORIZATION turned_app;
