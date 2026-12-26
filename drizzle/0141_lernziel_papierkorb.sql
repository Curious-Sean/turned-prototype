ALTER TABLE "lernziel" ADD COLUMN "geloescht_am" timestamp with time zone;--> statement-breakpoint
-- Ticket 304: "Ganz löschen" legt ein Lernziel in den Papierkorb wie ein Thema (Migration 0096). Was daran hängt, trägt
-- keine eigene Spalte und verschwindet mit ihm: Karteikarten, Plätze in Sessions und Stücken, Grundlagen
-- (karteikarte_thema_papierkorb, session_lernziel_papierkorb, schritt_lernziel_papierkorb, lernziel_grundlage_papierkorb).
GRANT UPDATE (geloescht_am) ON lernziel TO turned_app;
--> statement-breakpoint
GRANT DELETE ON lernziel TO turned_app;
--> statement-breakpoint
DROP POLICY lernziel_papierkorb ON lernziel;
--> statement-breakpoint
CREATE POLICY lernziel_papierkorb ON lernziel AS RESTRICTIVE FOR SELECT TO turned_app
  USING (
    (lernziel.geloescht_am IS NULL OR papierkorb_sichtbar())
    AND (lernziel.thema_id IS NULL OR EXISTS (SELECT 1 FROM thema x WHERE x.id = lernziel.thema_id))
    AND (lernziel.session_id IS NULL OR EXISTS (SELECT 1 FROM session x WHERE x.id = lernziel.session_id))
  );
--> statement-breakpoint
CREATE POLICY lernziel_loeschen_nur_papierkorb ON lernziel AS RESTRICTIVE FOR DELETE TO turned_app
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
    UNION SELECT person_id FROM dokument WHERE geloescht_am < grenze
    UNION SELECT person_id FROM ordner WHERE geloescht_am < grenze
    UNION SELECT person_id FROM thema WHERE geloescht_am < grenze
    UNION SELECT person_id FROM session WHERE geloescht_am < grenze AND geleert_am IS NULL
    UNION SELECT person_id FROM notiz_bild WHERE entfernt_am < grenze
    UNION SELECT person_id FROM lernziel WHERE geloescht_am < grenze
  $$;
