-- Ticket 50, ADR 0007: Nur der Administrator ändert die Modellwahl, auch wenn der Webserver einen Fehler hat. 0037 liess
-- turned_app ohne Row-Level Security schreiben, dort sperrte allein der Webserver. Jetzt prüft die Datenbank selbst.
ALTER TABLE modellwahl ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE modellwahl FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Das Gateway liest die Wahl bei jedem Aufruf, für jede Person und beim Start ohne Person.
CREATE POLICY modellwahl_lesen ON modellwahl FOR SELECT TO turned_app USING (true);
--> statement-breakpoint
-- Schreiben darf nur, wer in person die Rolle Administrator hat. Die Abfrage auf person läuft selbst unter der Regel
-- person_eigene aus 0001 und sieht nur die Zeile der aktuellen Person. Ohne Person findet sie nichts.
CREATE POLICY modellwahl_einfuegen ON modellwahl FOR INSERT TO turned_app
  WITH CHECK (EXISTS (SELECT 1 FROM person WHERE id = aktuelle_person() AND administrator));
--> statement-breakpoint
CREATE POLICY modellwahl_aendern ON modellwahl FOR UPDATE TO turned_app
  USING (EXISTS (SELECT 1 FROM person WHERE id = aktuelle_person() AND administrator))
  WITH CHECK (EXISTS (SELECT 1 FROM person WHERE id = aktuelle_person() AND administrator));
