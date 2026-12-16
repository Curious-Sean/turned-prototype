ALTER TABLE "dokument" DROP CONSTRAINT "dokument_fingerabdruck_eindeutig";--> statement-breakpoint
ALTER TABLE "dokument" DROP CONSTRAINT "dokument_fingerabdruck_session_eindeutig";--> statement-breakpoint
DROP INDEX "dokument_fingerabdruck_wartend_eindeutig";--> statement-breakpoint

-- Ticket 74: Dieselbe Datei darf mehrmals hochgeladen werden, jede wird ein eigenes Dokument (02-datenmodell.md,
-- "Dokumente in einer Session"). Zuordnen einer Session zu einem Thema legt keine Dokumente mehr zusammen. Die Rechte,
-- die nur das Zusammenlegen aus 0032 brauchte, fallen weg.
REVOKE DELETE ON dokument FROM turned_app;
--> statement-breakpoint
REVOKE UPDATE (dokument_id) ON session_dokument FROM turned_app;
--> statement-breakpoint
REVOKE UPDATE (dokument_id) ON markierung FROM turned_app;
--> statement-breakpoint
REVOKE UPDATE (dokument_id) ON bewertungspunkt FROM turned_app;
