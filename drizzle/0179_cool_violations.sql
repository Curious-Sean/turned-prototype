CREATE TABLE "tagebuch" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"art" text NOT NULL,
	"datum" date NOT NULL,
	"stufe" integer,
	"satz" text DEFAULT '' NOT NULL,
	"prioritaeten" text DEFAULT '' NOT NULL,
	"fokus" text DEFAULT '' NOT NULL,
	"gelungen" text DEFAULT '' NOT NULL,
	"hindernis" text DEFAULT '' NOT NULL,
	"vorhaben" text DEFAULT '' NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"geloescht_am" timestamp with time zone,
	CONSTRAINT "tagebuch_stufe" CHECK ("tagebuch"."stufe" BETWEEN 1 AND 5),
	CONSTRAINT "tagebuch_woche_ab_montag" CHECK ("tagebuch"."art" <> 'woche' OR extract(isodow FROM "tagebuch"."datum") = 1)
);
--> statement-breakpoint
ALTER TABLE "tagebuch" ADD CONSTRAINT "tagebuch_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tagebuch_je_tag_idx" ON "tagebuch" USING btree ("person_id","art","datum") WHERE "tagebuch"."geloescht_am" IS NULL;--> statement-breakpoint
-- Ticket 582: Nur die eigene Person liest und ändert ihr Tagebuch, im Papierkorb ist es verborgen, wie `todo` (Migration 0092).
ALTER TABLE tagebuch ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE tagebuch FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON tagebuch TO turned_app;
--> statement-breakpoint
GRANT UPDATE (stufe, satz, prioritaeten, fokus, gelungen, hindernis, vorhaben, geloescht_am) ON tagebuch TO turned_app;
--> statement-breakpoint
CREATE POLICY tagebuch_eigene ON tagebuch TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint
CREATE POLICY tagebuch_papierkorb ON tagebuch AS RESTRICTIVE FOR SELECT TO turned_app
  USING (geloescht_am IS NULL OR papierkorb_sichtbar());
--> statement-breakpoint
CREATE POLICY tagebuch_loeschen_nur_papierkorb ON tagebuch AS RESTRICTIVE FOR DELETE TO turned_app
  USING (geloescht_am IS NOT NULL);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION papierkorb_faellige_personen(grenze timestamptz) RETURNS SETOF text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT person_id FROM notiz WHERE geloescht_am < grenze
    UNION SELECT person_id FROM skizze WHERE geloescht_am < grenze
    UNION SELECT person_id FROM diagramm WHERE geloescht_am < grenze
    UNION SELECT person_id FROM karteikarte WHERE geloescht_am < grenze
    UNION SELECT person_id FROM todo WHERE geloescht_am < grenze
    UNION SELECT person_id FROM tagebuch WHERE geloescht_am < grenze
    UNION SELECT person_id FROM dokument WHERE geloescht_am < grenze
    UNION SELECT person_id FROM ordner WHERE geloescht_am < grenze
    UNION SELECT person_id FROM thema WHERE geloescht_am < grenze
    UNION SELECT person_id FROM session WHERE geloescht_am < grenze AND geleert_am IS NULL
    UNION SELECT person_id FROM notiz_bild WHERE entfernt_am < grenze
    UNION SELECT person_id FROM lernziel WHERE geloescht_am < grenze
  $$;
