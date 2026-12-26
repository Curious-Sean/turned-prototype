-- Ticket 236: Die Person ändert einen Termin auf der Themenseite oder im Kalender, dazu Name und Zweck eines Themas.
-- 0018 nahm das Recht zum Ändern weg, weil Termine damals nur "Erledigt" kannten.
GRANT UPDATE (name, art, datum, uhrzeit) ON termin TO turned_app;
--> statement-breakpoint
GRANT UPDATE (name, zweck) ON thema TO turned_app;
