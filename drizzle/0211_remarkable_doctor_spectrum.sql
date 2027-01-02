ALTER TABLE "mitschrift" DROP CONSTRAINT "mitschrift_eine_pro_session";--> statement-breakpoint
CREATE UNIQUE INDEX "mitschrift_eine_pro_session" ON "mitschrift" USING btree ("session_id") WHERE "mitschrift"."geloescht_am" IS NULL;--> statement-breakpoint
-- Ticket 793: Eine Mitschrift liegt auch allein im Papierkorb. Das Aufräumen fragt darum auch nach ihr.
CREATE OR REPLACE FUNCTION papierkorb_faellige_personen(grenze timestamptz) RETURNS SETOF text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT person_id FROM notiz WHERE geloescht_am < grenze
    UNION SELECT person_id FROM mitschrift WHERE geloescht_am < grenze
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
