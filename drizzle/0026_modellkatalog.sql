-- Ticket 56: Die letzte gültige Fassung des Modellkatalogs von models.dev, siehe 02-datenmodell.md, Tabelle modellkatalog.
CREATE TABLE "modellkatalog" (
	"quelle" text PRIMARY KEY NOT NULL,
	"daten" jsonb NOT NULL,
	"geladen_am" timestamp with time zone NOT NULL
);
--> statement-breakpoint

-- Keine Daten über Personen, darum ohne Row-Level Security. turned_app liest den Katalog und ersetzt ihn, löscht ihn nie.
GRANT SELECT, INSERT, UPDATE ON modellkatalog TO turned_app;
