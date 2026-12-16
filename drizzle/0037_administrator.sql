-- Ticket 50, ADR 0007: Die Rolle Administrator und ihre Wahl der Modelle, siehe 02-datenmodell.md, Tabelle modellwahl.
CREATE TABLE "modellwahl" (
	"art" text PRIMARY KEY NOT NULL,
	"anbieter" text NOT NULL,
	"modell" text NOT NULL,
	"geaendert_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- Keine Daten über Personen, darum ohne Row-Level Security, wie modellkatalog. turned_app liest die Wahl und ersetzt sie,
-- löscht sie nie. Dass nur der Administrator speichert, prüft der Webserver.
GRANT SELECT, INSERT, UPDATE ON modellwahl TO turned_app;
--> statement-breakpoint
-- turned_app darf die Spalte lesen (SELECT auf person aus 0001), aber nicht ändern. Setzen kann sie nur Better Auth
-- als turned_auth, über das Skript konto:anlegen.
ALTER TABLE "person" ADD COLUMN "administrator" boolean DEFAULT false NOT NULL;
