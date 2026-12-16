ALTER TABLE "diagramm" ADD COLUMN "geloescht_am" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "karteikarte" ADD COLUMN "geloescht_am" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notiz" ADD COLUMN "geloescht_am" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notiz_bild" ADD COLUMN "entfernt_am" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "skizze" ADD COLUMN "geloescht_am" timestamp with time zone;--> statement-breakpoint

-- Ticket 99: Löschen legt in den Papierkorb. Der Server setzt geloescht_am, nach 30 Tagen löscht das Aufräumen die Zeile
-- endgültig (src/server/papierkorb.ts). Was im Papierkorb liegt, sieht turned_app nur, wenn die Transaktion
-- turned.papierkorb = 'an' setzt. So bleibt es für Turny, Suche und Inhalte unsichtbar, ohne dass jede Abfrage daran denkt.
CREATE FUNCTION papierkorb_sichtbar() RETURNS boolean
  LANGUAGE sql STABLE
  AS $$ SELECT coalesce(current_setting('turned.papierkorb', true), '') = 'an' $$;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION papierkorb_sichtbar() TO turned_app;
--> statement-breakpoint
GRANT UPDATE (geloescht_am) ON notiz, skizze, diagramm, karteikarte TO turned_app;
--> statement-breakpoint
CREATE POLICY notiz_papierkorb ON notiz AS RESTRICTIVE FOR SELECT TO turned_app
  USING (geloescht_am IS NULL OR papierkorb_sichtbar());
--> statement-breakpoint
CREATE POLICY skizze_papierkorb ON skizze AS RESTRICTIVE FOR SELECT TO turned_app
  USING (geloescht_am IS NULL OR papierkorb_sichtbar());
--> statement-breakpoint
CREATE POLICY diagramm_papierkorb ON diagramm AS RESTRICTIVE FOR SELECT TO turned_app
  USING (geloescht_am IS NULL OR papierkorb_sichtbar());
--> statement-breakpoint
CREATE POLICY karteikarte_papierkorb ON karteikarte AS RESTRICTIVE FOR SELECT TO turned_app
  USING (geloescht_am IS NULL OR papierkorb_sichtbar());
--> statement-breakpoint

-- Endgültig löscht turned_app nur, was im Papierkorb liegt. Das ersetzt die Regeln aus 0071: "Speichern" zurücknehmen
-- legt jetzt auch in den Papierkorb. Karteikarten löschte turned_app seit 0052 sofort.
DROP POLICY notiz_loeschen_nur_aus_antwort ON notiz;
--> statement-breakpoint
DROP POLICY diagramm_loeschen_nur_aus_antwort ON diagramm;
--> statement-breakpoint
DROP POLICY skizze_loeschen_nur_kopie ON skizze;
--> statement-breakpoint
CREATE POLICY notiz_loeschen_nur_papierkorb ON notiz AS RESTRICTIVE FOR DELETE TO turned_app
  USING (geloescht_am IS NOT NULL);
--> statement-breakpoint
CREATE POLICY skizze_loeschen_nur_papierkorb ON skizze AS RESTRICTIVE FOR DELETE TO turned_app
  USING (geloescht_am IS NOT NULL);
--> statement-breakpoint
CREATE POLICY diagramm_loeschen_nur_papierkorb ON diagramm AS RESTRICTIVE FOR DELETE TO turned_app
  USING (geloescht_am IS NOT NULL);
--> statement-breakpoint
CREATE POLICY karteikarte_loeschen_nur_papierkorb ON karteikarte AS RESTRICTIVE FOR DELETE TO turned_app
  USING (geloescht_am IS NOT NULL);
--> statement-breakpoint

-- Bilder, die der Inhalt einer Notiz nicht mehr zeigt (aus Ticket 112): Der Server merkt sich beim Speichern, seit wann,
-- und das Aufräumen löscht sie nach 30 Tagen. Löschen darf turned_app nur solche Bilder.
GRANT UPDATE (entfernt_am) ON notiz_bild TO turned_app;
--> statement-breakpoint
GRANT DELETE ON notiz_bild TO turned_app;
--> statement-breakpoint
CREATE POLICY notiz_bild_loeschen_nur_entfernt ON notiz_bild AS RESTRICTIVE FOR DELETE TO turned_app
  USING (entfernt_am IS NOT NULL);
--> statement-breakpoint

-- Das Aufräumen läuft für alle Personen, turned_app sieht aber nur eine. Diese Funktion nennt nur, welche Personen
-- etwas Fälliges haben, keine Inhalte.
CREATE FUNCTION papierkorb_faellige_personen(grenze timestamptz) RETURNS SETOF text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT person_id FROM notiz WHERE geloescht_am < grenze
    UNION SELECT person_id FROM skizze WHERE geloescht_am < grenze
    UNION SELECT person_id FROM diagramm WHERE geloescht_am < grenze
    UNION SELECT person_id FROM karteikarte WHERE geloescht_am < grenze
    UNION SELECT person_id FROM notiz_bild WHERE entfernt_am < grenze
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION papierkorb_faellige_personen(timestamptz) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION papierkorb_faellige_personen(timestamptz) TO turned_app;
