-- Ticket 31, zweiter Durchgang: Terminarten Lerntermin und Übrige. Nur der Lerntermin hat eine Uhrzeit, in Ortszeit
-- der Person ohne Zeitzone. Bestehende Prüfungen und Abgaben haben keine Uhrzeit und erfüllen die Bedingung.
ALTER TABLE "termin" ADD COLUMN "uhrzeit" time;--> statement-breakpoint
ALTER TABLE "termin" ADD CONSTRAINT "termin_uhrzeit_nur_lerntermin" CHECK (("termin"."art" = 'lerntermin') = ("termin"."uhrzeit" IS NOT NULL));--> statement-breakpoint

-- Row-Level Security bleibt wie in 0016, die Regel termin_eigene gilt auch für die neue Spalte.
-- Termine ändert die App nicht mehr, ein offener Termin zeigt nur "Erledigt". Darum fällt das Recht zum Ändern weg.
REVOKE UPDATE (name, art, datum) ON termin FROM turned_app;
