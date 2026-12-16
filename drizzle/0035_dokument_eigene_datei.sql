DROP INDEX "dokument_person_id_idx";--> statement-breakpoint
CREATE INDEX "dokument_person_id_idx" ON "dokument" USING btree ("person_id");--> statement-breakpoint
ALTER TABLE "dokument" DROP COLUMN "fingerabdruck";
-- Ticket 75: Jeder Upload hat seine eigene Datei in der Ablage, unter Person und Dokument, und wird für sich eingelesen
-- (02-datenmodell.md, "Dokumente in einer Session"). Den Fingerabdruck braucht danach niemand mehr. Die Dateien unter
-- dem Fingerabdruck zieht ablageUmziehen beim Start vor dieser Migration zu ihren Dokumenten um.
