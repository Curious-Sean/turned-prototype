ALTER TABLE "lernhandlung" ADD COLUMN "feinfrage" text;--> statement-breakpoint
ALTER TABLE "lernhandlung" ADD COLUMN "abweichung_stand" text;-- Ticket 110: Der Code hält Turnys Feinfrage und den Stand der Abweichung an der Grobfrage fest. Wie bei `grobfrage`
-- ändert die App nur diese Spalten, die Einordnung des Entscheiders bleibt, wie sie war.
GRANT UPDATE (feinfrage, abweichung_stand) ON lernhandlung TO turned_app;
--> statement-breakpoint
-- Ticket 110: Eine leichtere Frage ersetzt die offene Frage (03-lernablauf.md, "Abweichung"). Der Code schreibt dafür den
-- offenen, unbeantworteten Versuch um und tauscht seine Bewertungspunkte, statt einen zweiten Versuch anzulegen: So
-- zählt die ersetzte Frage nie als Versuch. Der alte Wortlaut bleibt in Turnys Nachricht im Gespräch.
GRANT UPDATE (frage, denkstufe, eigenschaften, maengel, format, optionen, richtige_option) ON versuch TO turned_app;
--> statement-breakpoint
GRANT DELETE ON bewertungspunkt TO turned_app;
--> statement-breakpoint
-- Löschen darf die App nur Punkte einer Frage, die noch niemand beantwortet hat. Bewertete Punkte bleiben unlöschbar.
CREATE POLICY bewertungspunkt_loeschen_nur_unbeantwortet ON bewertungspunkt AS RESTRICTIVE FOR DELETE TO turned_app
  USING (EXISTS (SELECT 1 FROM versuch v WHERE v.id = bewertungspunkt.versuch_id AND v.beantwortet_am IS NULL));
