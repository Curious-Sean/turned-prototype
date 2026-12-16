-- Ticket 59: Beim eigenen Zeitstempelformat wählt die Person, ob der Stempel am Zeilenanfang oder irgendwo in der
-- Zeile steht. Text und Transkripte haben Seiten wie Word auf A4. Das Skript textseiten:erneuern gibt früher
-- eingelesenen die neuen Seiten und braucht dazu die Seitenzahl.
ALTER TABLE "dokument" ADD COLUMN "zeitstempel_position" text;--> statement-breakpoint
-- Frühere Transkripte im eigenen Format lasen den Stempel nur am Zeilenanfang.
UPDATE "dokument" SET "zeitstempel_position" = 'zeilenanfang' WHERE "zeitstempelformat" = 'eigen';--> statement-breakpoint
GRANT UPDATE (seitenzahl) ON dokument TO turned_app;
