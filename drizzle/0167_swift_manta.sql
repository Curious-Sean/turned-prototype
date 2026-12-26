ALTER TABLE "todo" DROP CONSTRAINT "todo_anfang_nur_mit_datum";--> statement-breakpoint
ALTER TABLE "todo" DROP CONSTRAINT "todo_tages_todo_ohne_datum";--> statement-breakpoint
ALTER TABLE "todo" ADD COLUMN "ende" date;--> statement-breakpoint
ALTER TABLE "todo" ADD COLUMN "ende_uhrzeit" time;--> statement-breakpoint
ALTER TABLE "todo" ADD CONSTRAINT "todo_eingeplant_bis_faellig" CHECK ("todo"."faellig" IS NULL OR coalesce("todo"."ende", "todo"."anfang", "todo"."faellig") <= "todo"."faellig");--> statement-breakpoint
ALTER TABLE "todo" ADD CONSTRAINT "todo_ende_nach_anfang" CHECK ("todo"."ende" IS NULL OR ("todo"."anfang" IS NOT NULL AND "todo"."anfang" <= "todo"."ende"));--> statement-breakpoint
ALTER TABLE "todo" ADD CONSTRAINT "todo_endzeit_nur_mit_ende" CHECK ("todo"."ende_uhrzeit" IS NULL OR "todo"."ende" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "todo" ADD CONSTRAINT "todo_tages_todo_ohne_datum" CHECK ("todo"."tag" IS NULL OR ("todo"."faellig" IS NULL AND "todo"."anfang" IS NULL));--> statement-breakpoint
-- Ticket 461: Die App setzt auch das Ende der eingeplanten Zeit.
GRANT UPDATE (ende, ende_uhrzeit) ON todo TO turned_app;
