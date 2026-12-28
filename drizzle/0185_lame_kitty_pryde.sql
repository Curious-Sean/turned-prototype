CREATE TABLE "planung" (
	"person_id" text PRIMARY KEY NOT NULL,
	"von" date,
	"bis" date,
	"gesperrt" jsonb NOT NULL,
	"max_stunden" real NOT NULL,
	"ausnahmen" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "planung_thema" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"thema_id" uuid NOT NULL,
	"stunden" real,
	"ziel_erkennbar" text DEFAULT '' NOT NULL,
	"ziel_wichtig" text DEFAULT '' NOT NULL,
	"ziel_nutzen" text DEFAULT '' NOT NULL,
	"ziel_problem" text DEFAULT '' NOT NULL,
	"hindernisse" text DEFAULT '' NOT NULL,
	"pruefer" text DEFAULT '' NOT NULL,
	"ausloeser" text DEFAULT '' NOT NULL,
	"vorankommen" text DEFAULT '' NOT NULL,
	"naechster_schritt" text DEFAULT '' NOT NULL,
	"termine_ab" date NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"geloescht_am" timestamp with time zone,
	CONSTRAINT "planung_thema_id_person_id_eindeutig" UNIQUE("id","person_id")
);
--> statement-breakpoint
ALTER TABLE "termin" ADD COLUMN "planung_thema_id" uuid;--> statement-breakpoint
ALTER TABLE "termin" ADD COLUMN "geloescht_mit" uuid;--> statement-breakpoint
ALTER TABLE "planung" ADD CONSTRAINT "planung_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planung_thema" ADD CONSTRAINT "planung_thema_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planung_thema" ADD CONSTRAINT "planung_thema_thema_fk" FOREIGN KEY ("thema_id","person_id") REFERENCES "public"."thema"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "planung_thema_je_thema_idx" ON "planung_thema" USING btree ("person_id","thema_id") WHERE "planung_thema"."geloescht_am" IS NULL;--> statement-breakpoint
ALTER TABLE "termin" ADD CONSTRAINT "termin_planung_fk" FOREIGN KEY ("planung_thema_id","person_id") REFERENCES "public"."planung_thema"("id","person_id") ON DELETE SET NULL ("planung_thema_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "termin" ADD CONSTRAINT "termin_geloescht_mit_fk" FOREIGN KEY ("geloescht_mit","person_id") REFERENCES "public"."planung_thema"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Ticket 583: Von Hand ergänzt. Der Fremdschlüssel termin_planung_fk oben leert nur planung_thema_id.
-- Nur die eigene Person liest und ändert ihre Planung. Der Teil zu einem Thema ist im Papierkorb verborgen, wie das
-- Tagebuch (Migration 0179), und verschwindet mit seinem Thema, wie Termine (Migration 0096).
ALTER TABLE planung ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE planung FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON planung TO turned_app;
--> statement-breakpoint
GRANT UPDATE (von, bis, gesperrt, max_stunden, ausnahmen) ON planung TO turned_app;
--> statement-breakpoint
CREATE POLICY planung_eigene ON planung TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint
ALTER TABLE planung_thema ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE planung_thema FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON planung_thema TO turned_app;
--> statement-breakpoint
GRANT UPDATE (stunden, ziel_erkennbar, ziel_wichtig, ziel_nutzen, ziel_problem, hindernisse, pruefer, ausloeser, vorankommen, naechster_schritt, termine_ab, geloescht_am) ON planung_thema TO turned_app;
--> statement-breakpoint
CREATE POLICY planung_thema_eigene ON planung_thema TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint
CREATE POLICY planung_thema_papierkorb ON planung_thema AS RESTRICTIVE FOR SELECT TO turned_app
  USING ((geloescht_am IS NULL OR papierkorb_sichtbar()) AND EXISTS (SELECT 1 FROM thema x WHERE x.id = planung_thema.thema_id));
--> statement-breakpoint
CREATE POLICY planung_thema_loeschen_nur_papierkorb ON planung_thema AS RESTRICTIVE FOR DELETE TO turned_app
  USING (geloescht_am IS NOT NULL);
--> statement-breakpoint
GRANT UPDATE (planung_thema_id, geloescht_mit) ON termin TO turned_app;
--> statement-breakpoint
-- Künftige Lerntermine gehen mit ihrem Teil der Planung in den Papierkorb.
DROP POLICY termin_papierkorb ON termin;
--> statement-breakpoint
CREATE POLICY termin_papierkorb ON termin AS RESTRICTIVE FOR SELECT TO turned_app
  USING ((termin.geloescht_mit IS NULL OR papierkorb_sichtbar())
    AND (termin.thema_id IS NULL OR EXISTS (SELECT 1 FROM thema x WHERE x.id = termin.thema_id)));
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
    UNION SELECT person_id FROM planung_thema WHERE geloescht_am < grenze
    UNION SELECT person_id FROM dokument WHERE geloescht_am < grenze
    UNION SELECT person_id FROM ordner WHERE geloescht_am < grenze
    UNION SELECT person_id FROM thema WHERE geloescht_am < grenze
    UNION SELECT person_id FROM session WHERE geloescht_am < grenze AND geleert_am IS NULL
    UNION SELECT person_id FROM notiz_bild WHERE entfernt_am < grenze
    UNION SELECT person_id FROM lernziel WHERE geloescht_am < grenze
  $$;
