-- Ticket 127. Jede neue Karteikarte ist gesperrt, die Person entsperrt sie selbst. Bestehende Karten bleiben, wie sie sind.
ALTER TABLE "karteikarte" ALTER COLUMN "gesperrt" SET DEFAULT true;
--> statement-breakpoint

-- Ticket 127. Die Person löscht eigene Karteikarten. Welche Zeilen turned_app löschen darf, regelt die Regel
-- karteikarte_eigene aus 0050: Sie gilt für alle Befehle, also auch DELETE, und nur für Zeilen der eigenen Person.
GRANT DELETE ON karteikarte TO turned_app;
