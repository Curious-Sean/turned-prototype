CREATE TABLE "anbieterschluessel" (
	"anbieter" text PRIMARY KEY NOT NULL,
	"schluessel" text NOT NULL,
	"geaendert_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- Ticket 70: Die Schlüssel von turned, eingetragen auf der Seite "Modelle". Wie modellwahl in 0038: turned_app liest
-- jede Zeile, denn das Gateway braucht den Schlüssel für jede Person und beim Start ohne Person. Einfügen, ändern und
-- löschen darf nur eine Person mit der Rolle Administrator. Die Werte sind verschlüsselt, das Geheimnis liegt nie hier.
ALTER TABLE anbieterschluessel ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE anbieterschluessel FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON anbieterschluessel TO turned_app;
--> statement-breakpoint
CREATE POLICY anbieterschluessel_lesen ON anbieterschluessel FOR SELECT TO turned_app USING (true);
--> statement-breakpoint
CREATE POLICY anbieterschluessel_einfuegen ON anbieterschluessel FOR INSERT TO turned_app
  WITH CHECK (EXISTS (SELECT 1 FROM person WHERE id = aktuelle_person() AND administrator));
--> statement-breakpoint
CREATE POLICY anbieterschluessel_aendern ON anbieterschluessel FOR UPDATE TO turned_app
  USING (EXISTS (SELECT 1 FROM person WHERE id = aktuelle_person() AND administrator))
  WITH CHECK (EXISTS (SELECT 1 FROM person WHERE id = aktuelle_person() AND administrator));
--> statement-breakpoint
CREATE POLICY anbieterschluessel_loeschen ON anbieterschluessel FOR DELETE TO turned_app
  USING (EXISTS (SELECT 1 FROM person WHERE id = aktuelle_person() AND administrator));
