-- Reihenfolge der Ordner, siehe 02-datenmodell.md ("ordner | Name, Reihenfolge").
-- Bestehende Ordner bekommen pro Person die Reihenfolge, in der sie angelegt wurden.
ALTER TABLE "ordner" ADD COLUMN "reihenfolge" integer;
--> statement-breakpoint
UPDATE "ordner" o SET "reihenfolge" = n.nr
FROM (SELECT id, row_number() OVER (PARTITION BY person_id ORDER BY angelegt_am, id) AS nr FROM "ordner") n
WHERE o.id = n.id;
--> statement-breakpoint
ALTER TABLE "ordner" ALTER COLUMN "reihenfolge" SET NOT NULL;
