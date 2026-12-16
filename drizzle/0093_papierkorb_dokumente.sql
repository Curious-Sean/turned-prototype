ALTER TABLE "dokument" ADD COLUMN "geloescht_am" timestamp with time zone;--> statement-breakpoint

-- Ticket 189: Dokumente kommen in den Papierkorb wie Notizen (Migration 0090). turned_app sieht ein Dokument im
-- Papierkorb nur, wenn die Transaktion turned.papierkorb = 'an' setzt (src/server/papierkorb.ts).
GRANT UPDATE (geloescht_am) ON dokument TO turned_app;
--> statement-breakpoint
CREATE POLICY dokument_papierkorb ON dokument AS RESTRICTIVE FOR SELECT TO turned_app
  USING (geloescht_am IS NULL OR papierkorb_sichtbar());
--> statement-breakpoint

-- Seiten, Bildbeschreibungen, Abschnitte, Markierungen und das Material von Sessions lesen manche Abfragen ohne
-- dokument, etwa Turnys Werkzeuge über die ID. Sie verschwinden mit ihrem Dokument: Die Abfrage in der Regel sieht
-- dokument unter dessen Regeln, also nicht im Papierkorb.
CREATE POLICY seite_papierkorb ON seite AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM dokument d WHERE d.id = seite.dokument_id));
--> statement-breakpoint
CREATE POLICY bildbeschreibung_papierkorb ON bildbeschreibung AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM dokument d WHERE d.id = bildbeschreibung.dokument_id));
--> statement-breakpoint
CREATE POLICY abschnitt_papierkorb ON abschnitt AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM dokument d WHERE d.id = abschnitt.dokument_id));
--> statement-breakpoint
CREATE POLICY markierung_papierkorb ON markierung AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM dokument d WHERE d.id = markierung.dokument_id));
--> statement-breakpoint
CREATE POLICY session_dokument_papierkorb ON session_dokument AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM dokument d WHERE d.id = session_dokument.dokument_id));
--> statement-breakpoint

-- Endgültig löscht turned_app ein Dokument nur aus dem Papierkorb, oder solange es eingelesen wird: Ein laufender Upload,
-- den die Person in "Neue Session" abbricht, geht sofort (02-datenmodell.md, "Papierkorb"). Seiten, Markierungen und
-- der Rest fallen über die Fremdschlüssel mit.
CREATE POLICY dokument_loeschen_nur_papierkorb ON dokument AS RESTRICTIVE FOR DELETE TO turned_app
  USING (geloescht_am IS NOT NULL OR status = 'wird_eingelesen');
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
    UNION SELECT person_id FROM notiz_bild WHERE entfernt_am < grenze
  $$;
