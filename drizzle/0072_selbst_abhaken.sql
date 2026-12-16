-- Ticket 35: Auf der Themenseite ändert die Person die Priorität eines Lernziels (Spalte "Wichtig", 02-datenmodell.md)
-- und hakt es selbst ab (03-lernablauf.md). `stand_vor_selbst` merkt sich den Stand vor dem Haken.
ALTER TABLE "lernziel" ADD COLUMN "stand_vor_selbst" text;
--> statement-breakpoint
GRANT UPDATE (prioritaet, stand_vor_selbst) ON lernziel TO turned_app;
