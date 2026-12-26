ALTER TABLE "person" ADD COLUMN "tag_endet_um" time DEFAULT '00:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "todo" ADD COLUMN "tag" date;--> statement-breakpoint
ALTER TABLE "todo" ADD COLUMN "zurueckholungen" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "todo" ADD COLUMN "angeboten_am" date;--> statement-breakpoint
ALTER TABLE "todo" ADD CONSTRAINT "todo_tages_todo_ohne_datum" CHECK ("todo"."tag" IS NULL OR "todo"."faellig" IS NULL);--> statement-breakpoint
-- Ticket 359: Rechte auf person und todo gelten je Spalte, siehe 0001 und 0092.
GRANT UPDATE (tag_endet_um) ON person TO turned_app;
--> statement-breakpoint
GRANT UPDATE (tag, zurueckholungen, angeboten_am) ON todo TO turned_app;
