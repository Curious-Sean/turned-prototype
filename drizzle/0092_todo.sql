CREATE TABLE "todo" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"titel" text NOT NULL,
	"zustand" text DEFAULT 'offen' NOT NULL,
	"todo_prioritaet" text DEFAULT 'normal' NOT NULL,
	"faellig" date,
	"uhrzeit" time,
	"thema_id" uuid,
	"ordner_id" uuid,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"geloescht_am" timestamp with time zone,
	CONSTRAINT "todo_ein_ort" CHECK ("todo"."thema_id" IS NULL OR "todo"."ordner_id" IS NULL),
	CONSTRAINT "todo_uhrzeit_nur_mit_datum" CHECK ("todo"."uhrzeit" IS NULL OR "todo"."faellig" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "todo" ADD CONSTRAINT "todo_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "todo" ADD CONSTRAINT "todo_ordner_fk" FOREIGN KEY ("ordner_id","person_id") REFERENCES "public"."ordner"("id","person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "todo" ADD CONSTRAINT "todo_thema_fk" FOREIGN KEY ("thema_id","person_id") REFERENCES "public"."thema"("id","person_id") ON DELETE set null ("thema_id") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "todo_person_id_idx" ON "todo" USING btree ("person_id","angelegt_am");--> statement-breakpoint

-- Ticket 108: Todos. Row-Level Security, siehe 0001. turned_app liest, legt an und ändert nur Todos der eigenen Person.
-- Löschen legt in den Papierkorb wie bei Notizen (0090): endgültig löscht turned_app nur, was dort liegt.
-- Der Schlüssel zu Thema und Ordner enthält person_id, siehe 0016: Postgres prüft Fremdschlüssel ohne Row-Level Security.
ALTER TABLE todo ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE todo FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON todo TO turned_app;
--> statement-breakpoint
GRANT UPDATE (titel, zustand, todo_prioritaet, faellig, uhrzeit, thema_id, ordner_id, geloescht_am) ON todo TO turned_app;
--> statement-breakpoint
CREATE POLICY todo_eigene ON todo TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint
CREATE POLICY todo_papierkorb ON todo AS RESTRICTIVE FOR SELECT TO turned_app
  USING (geloescht_am IS NULL OR papierkorb_sichtbar());
--> statement-breakpoint
CREATE POLICY todo_loeschen_nur_papierkorb ON todo AS RESTRICTIVE FOR DELETE TO turned_app
  USING (geloescht_am IS NOT NULL);
--> statement-breakpoint

-- Das Aufräumen des Papierkorbs findet auch Personen mit fälligen Todos.
CREATE OR REPLACE FUNCTION papierkorb_faellige_personen(grenze timestamptz) RETURNS SETOF text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT person_id FROM notiz WHERE geloescht_am < grenze
    UNION SELECT person_id FROM skizze WHERE geloescht_am < grenze
    UNION SELECT person_id FROM diagramm WHERE geloescht_am < grenze
    UNION SELECT person_id FROM karteikarte WHERE geloescht_am < grenze
    UNION SELECT person_id FROM todo WHERE geloescht_am < grenze
    UNION SELECT person_id FROM notiz_bild WHERE entfernt_am < grenze
  $$;
