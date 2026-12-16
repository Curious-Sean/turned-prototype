-- Ticket 140: Die früher falsch beantwortete Frage kommt nicht mehr als Zwischenfrage (03-lernablauf.md), ihr Verweis entfällt.
ALTER TABLE "versuch" DROP CONSTRAINT "versuch_kopie_fk";
--> statement-breakpoint
ALTER TABLE "versuch" DROP COLUMN "kopie_von";