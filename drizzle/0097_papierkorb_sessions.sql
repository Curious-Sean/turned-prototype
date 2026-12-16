ALTER TABLE "versuch" DROP CONSTRAINT "versuch_schritt_fk";
--> statement-breakpoint
ALTER TABLE "versuch" ALTER COLUMN "schritt_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "mitschrift" ADD COLUMN "geloescht_am" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "mitschrift" ADD COLUMN "geloescht_mit" uuid;--> statement-breakpoint
ALTER TABLE "session" ADD COLUMN "geleert_am" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "versuch" ADD COLUMN "geloescht_am" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "versuch" ADD COLUMN "geloescht_mit" uuid;--> statement-breakpoint
ALTER TABLE "versuch" ADD COLUMN "antwort_im_gespraech" boolean;--> statement-breakpoint
-- Ticket 198: NOT VALID, weil die bestehenden Zeilen schon unter demselben Schlüssel geprüft sind; Postgres prüft die Tabelle so nicht neu.
ALTER TABLE "versuch" ADD CONSTRAINT "versuch_schritt_fk" FOREIGN KEY ("schritt_id","person_id") REFERENCES "public"."schritt"("id","person_id") ON DELETE SET NULL ("schritt_id") ON UPDATE no action NOT VALID;
--> statement-breakpoint
-- Ticket 198: Sessions kommen einzeln in den Papierkorb. Behält die Person dabei Mitschrift oder "Meine Fehler", bleiben
-- sie sichtbar, obwohl die Session verborgen ist. Darum blenden Versuche und Mitschrift sich über eine eigene Spalte aus,
-- nicht mehr über die Session (0096). Was mit einer Session, einem Thema oder Ordner geht, setzt src/server/papierkorb.ts.
GRANT UPDATE (geloescht_am, geloescht_mit, antwort_im_gespraech) ON versuch TO turned_app;
--> statement-breakpoint
GRANT UPDATE (geloescht_am, geloescht_mit) ON mitschrift TO turned_app;
--> statement-breakpoint
GRANT UPDATE (geleert_am) ON session TO turned_app;
--> statement-breakpoint
DROP POLICY versuch_papierkorb ON versuch;
--> statement-breakpoint
CREATE POLICY versuch_papierkorb ON versuch AS RESTRICTIVE FOR SELECT TO turned_app
  USING (geloescht_am IS NULL OR papierkorb_sichtbar());
--> statement-breakpoint
DROP POLICY mitschrift_papierkorb ON mitschrift;
--> statement-breakpoint
CREATE POLICY mitschrift_papierkorb ON mitschrift AS RESTRICTIVE FOR SELECT TO turned_app
  USING (geloescht_am IS NULL OR papierkorb_sichtbar());
--> statement-breakpoint
-- Was schon mit einem Thema oder Ordner im Papierkorb liegt, nimmt seine Versuche und Mitschrift mit.
UPDATE versuch v SET geloescht_am = s.geloescht_am, geloescht_mit = coalesce(s.geloescht_mit, s.id)
  FROM session s WHERE s.id = v.session_id AND s.geloescht_am IS NOT NULL;
--> statement-breakpoint
UPDATE mitschrift m SET geloescht_am = s.geloescht_am, geloescht_mit = coalesce(s.geloescht_mit, s.id)
  FROM session s WHERE s.id = m.session_id AND s.geloescht_am IS NOT NULL;
--> statement-breakpoint
-- Behielt die Person Mitschrift oder Versuche, löscht das Aufräumen die Session bis auf ihre Zeile: Gespräch, Plan und
-- was sonst an ihr hängt, einzeln. Gelöscht wird nur, was an einer Session im Papierkorb hängt, oder selbst dort liegt.
GRANT DELETE ON nachricht, versuch, mitschrift, nebenfrage, nacherzaehlung, befinden, reibung, lernhandlung, ueberspringen, session_lernziel TO turned_app;
--> statement-breakpoint
CREATE POLICY versuch_loeschen_nur_papierkorb ON versuch AS RESTRICTIVE FOR DELETE TO turned_app
  USING (geloescht_am IS NOT NULL);
--> statement-breakpoint
CREATE POLICY mitschrift_loeschen_nur_papierkorb ON mitschrift AS RESTRICTIVE FOR DELETE TO turned_app
  USING (geloescht_am IS NOT NULL);
--> statement-breakpoint
CREATE POLICY nachricht_loeschen_nur_papierkorb ON nachricht AS RESTRICTIVE FOR DELETE TO turned_app
  USING (EXISTS (SELECT 1 FROM session x WHERE x.id = nachricht.session_id AND x.geloescht_am IS NOT NULL));
--> statement-breakpoint
CREATE POLICY nebenfrage_loeschen_nur_papierkorb ON nebenfrage AS RESTRICTIVE FOR DELETE TO turned_app
  USING (EXISTS (SELECT 1 FROM session x WHERE x.id = nebenfrage.session_id AND x.geloescht_am IS NOT NULL));
--> statement-breakpoint
CREATE POLICY nacherzaehlung_loeschen_nur_papierkorb ON nacherzaehlung AS RESTRICTIVE FOR DELETE TO turned_app
  USING (EXISTS (SELECT 1 FROM session x WHERE x.id = nacherzaehlung.session_id AND x.geloescht_am IS NOT NULL));
--> statement-breakpoint
CREATE POLICY befinden_loeschen_nur_papierkorb ON befinden AS RESTRICTIVE FOR DELETE TO turned_app
  USING (EXISTS (SELECT 1 FROM session x WHERE x.id = befinden.session_id AND x.geloescht_am IS NOT NULL));
--> statement-breakpoint
CREATE POLICY reibung_loeschen_nur_papierkorb ON reibung AS RESTRICTIVE FOR DELETE TO turned_app
  USING (EXISTS (SELECT 1 FROM session x WHERE x.id = reibung.session_id AND x.geloescht_am IS NOT NULL));
--> statement-breakpoint
CREATE POLICY lernhandlung_loeschen_nur_papierkorb ON lernhandlung AS RESTRICTIVE FOR DELETE TO turned_app
  USING (EXISTS (SELECT 1 FROM session x WHERE x.id = lernhandlung.session_id AND x.geloescht_am IS NOT NULL));
--> statement-breakpoint
CREATE POLICY ueberspringen_loeschen_nur_papierkorb ON ueberspringen AS RESTRICTIVE FOR DELETE TO turned_app
  USING (EXISTS (SELECT 1 FROM session x WHERE x.id = ueberspringen.session_id AND x.geloescht_am IS NOT NULL));
--> statement-breakpoint
CREATE POLICY session_lernziel_loeschen_nur_papierkorb ON session_lernziel AS RESTRICTIVE FOR DELETE TO turned_app
  USING (EXISTS (SELECT 1 FROM session x WHERE x.id = session_lernziel.session_id AND x.geloescht_am IS NOT NULL));
--> statement-breakpoint
-- Das Aufräumen fragt, wer etwas Fälliges hat (0096). Eine Session, die es schon geleert hat, ist nicht mehr fällig.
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
  $$;
