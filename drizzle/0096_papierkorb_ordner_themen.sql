ALTER TABLE "dokument" ADD COLUMN "geloescht_mit" uuid;--> statement-breakpoint
ALTER TABLE "notiz" ADD COLUMN "geloescht_mit" uuid;--> statement-breakpoint
ALTER TABLE "ordner" ADD COLUMN "geloescht_am" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ordner" ADD COLUMN "geloescht_mit" uuid;--> statement-breakpoint
ALTER TABLE "session" ADD COLUMN "geloescht_am" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "session" ADD COLUMN "geloescht_mit" uuid;--> statement-breakpoint
ALTER TABLE "thema" ADD COLUMN "geloescht_am" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "thema" ADD COLUMN "geloescht_mit" uuid;--> statement-breakpoint
ALTER TABLE "todo" ADD COLUMN "geloescht_mit" uuid;--> statement-breakpoint

-- Ticket 190: Ordner, Themen und Sessions kommen in den Papierkorb wie Notizen (Migration 0090). Ein Ordner nimmt seinen
-- Inhalt mit, ein Thema das, was die Person wählt: Der Server setzt geloescht_am auch dort und merkt sich in
-- geloescht_mit, mit welchem Ordner oder Thema die Zeile ging (src/server/papierkorb.ts).
GRANT UPDATE (geloescht_am, geloescht_mit) ON ordner, thema, session TO turned_app;
--> statement-breakpoint
GRANT UPDATE (geloescht_mit) ON notiz, todo, dokument TO turned_app;
--> statement-breakpoint
GRANT DELETE ON ordner, thema, session TO turned_app;
--> statement-breakpoint
CREATE POLICY ordner_papierkorb ON ordner AS RESTRICTIVE FOR SELECT TO turned_app
  USING (geloescht_am IS NULL OR papierkorb_sichtbar());
--> statement-breakpoint
CREATE POLICY ordner_loeschen_nur_papierkorb ON ordner AS RESTRICTIVE FOR DELETE TO turned_app
  USING (geloescht_am IS NOT NULL);
--> statement-breakpoint
CREATE POLICY thema_papierkorb ON thema AS RESTRICTIVE FOR SELECT TO turned_app
  USING (geloescht_am IS NULL OR papierkorb_sichtbar());
--> statement-breakpoint
CREATE POLICY thema_loeschen_nur_papierkorb ON thema AS RESTRICTIVE FOR DELETE TO turned_app
  USING (geloescht_am IS NOT NULL);
--> statement-breakpoint
CREATE POLICY session_papierkorb ON session AS RESTRICTIVE FOR SELECT TO turned_app
  USING (geloescht_am IS NULL OR papierkorb_sichtbar());
--> statement-breakpoint
CREATE POLICY session_loeschen_nur_papierkorb ON session AS RESTRICTIVE FOR DELETE TO turned_app
  USING (geloescht_am IS NOT NULL);
--> statement-breakpoint
-- Was an einem Thema, einer Session, einem Lernziel, Versuch, Schritt oder einer Mitschrift hängt, trägt keine eigene
-- Spalte. Es verschwindet mit ihnen: Die Abfrage in der Regel sieht die Zeile darüber unter deren Regeln, also nicht im
-- Papierkorb. Wie die Seiten eines Dokuments in 0093. Die Kosten in tokenverbrauch bleiben sichtbar.
--> statement-breakpoint
CREATE POLICY lernziel_papierkorb ON lernziel AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM thema x WHERE x.id = lernziel.thema_id));
--> statement-breakpoint
CREATE POLICY termin_papierkorb ON termin AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM thema x WHERE x.id = termin.thema_id));
--> statement-breakpoint
CREATE POLICY lernziel_grundlage_papierkorb ON lernziel_grundlage AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM lernziel x WHERE x.id = lernziel_grundlage.lernziel_id) AND EXISTS (SELECT 1 FROM lernziel x WHERE x.id = lernziel_grundlage.grundlage_id));
--> statement-breakpoint
CREATE POLICY karteikarte_thema_papierkorb ON karteikarte AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM lernziel x WHERE x.id = karteikarte.lernziel_id));
--> statement-breakpoint
CREATE POLICY konzept_papierkorb ON konzept AS RESTRICTIVE FOR SELECT TO turned_app
  USING ((konzept.thema_id IS NULL OR EXISTS (SELECT 1 FROM thema x WHERE x.id = konzept.thema_id)) AND (konzept.session_id IS NULL OR EXISTS (SELECT 1 FROM session x WHERE x.id = konzept.session_id)));
--> statement-breakpoint
CREATE POLICY nachricht_papierkorb ON nachricht AS RESTRICTIVE FOR SELECT TO turned_app
  USING ((nachricht.session_id IS NULL OR EXISTS (SELECT 1 FROM session x WHERE x.id = nachricht.session_id)));
--> statement-breakpoint
CREATE POLICY session_lernziel_papierkorb ON session_lernziel AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM session x WHERE x.id = session_lernziel.session_id) AND EXISTS (SELECT 1 FROM lernziel x WHERE x.id = session_lernziel.lernziel_id));
--> statement-breakpoint
CREATE POLICY session_notiz_papierkorb ON session_notiz AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM session x WHERE x.id = session_notiz.session_id));
--> statement-breakpoint
CREATE POLICY schritt_papierkorb ON schritt AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM session x WHERE x.id = schritt.session_id));
--> statement-breakpoint
CREATE POLICY schritt_lernziel_papierkorb ON schritt_lernziel AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM schritt x WHERE x.id = schritt_lernziel.schritt_id) AND EXISTS (SELECT 1 FROM lernziel x WHERE x.id = schritt_lernziel.lernziel_id));
--> statement-breakpoint
CREATE POLICY versuch_papierkorb ON versuch AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM session x WHERE x.id = versuch.session_id));
--> statement-breakpoint
CREATE POLICY bewertungspunkt_papierkorb ON bewertungspunkt AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM versuch x WHERE x.id = bewertungspunkt.versuch_id));
--> statement-breakpoint
CREATE POLICY hinweis_papierkorb ON hinweis AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM versuch x WHERE x.id = hinweis.versuch_id));
--> statement-breakpoint
CREATE POLICY fragekarte_antwort_papierkorb ON fragekarte_antwort AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM versuch x WHERE x.id = fragekarte_antwort.versuch_id));
--> statement-breakpoint
CREATE POLICY ueberspringen_papierkorb ON ueberspringen AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM session x WHERE x.id = ueberspringen.session_id));
--> statement-breakpoint
CREATE POLICY lernhandlung_papierkorb ON lernhandlung AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM session x WHERE x.id = lernhandlung.session_id));
--> statement-breakpoint
CREATE POLICY nebenfrage_papierkorb ON nebenfrage AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM session x WHERE x.id = nebenfrage.session_id));
--> statement-breakpoint
CREATE POLICY befinden_papierkorb ON befinden AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM session x WHERE x.id = befinden.session_id));
--> statement-breakpoint
CREATE POLICY reibung_papierkorb ON reibung AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM session x WHERE x.id = reibung.session_id));
--> statement-breakpoint
CREATE POLICY nacherzaehlung_papierkorb ON nacherzaehlung AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM session x WHERE x.id = nacherzaehlung.session_id));
--> statement-breakpoint
CREATE POLICY mitschrift_papierkorb ON mitschrift AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM session x WHERE x.id = mitschrift.session_id));
--> statement-breakpoint
CREATE POLICY mitschrift_block_papierkorb ON mitschrift_block AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM mitschrift x WHERE x.id = mitschrift_block.mitschrift_id));
--> statement-breakpoint
CREATE POLICY aenderung_papierkorb ON aenderung AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM mitschrift x WHERE x.id = aenderung.mitschrift_id));
--> statement-breakpoint
-- Das Aufräumen fragt, wer etwas Fälliges hat (0090). Dazu kommen Ordner, Themen und Sessions.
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
    UNION SELECT person_id FROM session WHERE geloescht_am < grenze
    UNION SELECT person_id FROM notiz_bild WHERE entfernt_am < grenze
  $$;
