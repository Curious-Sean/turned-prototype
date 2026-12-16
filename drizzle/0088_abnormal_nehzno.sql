ALTER TABLE "dokument" ADD COLUMN "ordner_id" uuid;--> statement-breakpoint
ALTER TABLE "notiz" ADD COLUMN "ordner_id" uuid;--> statement-breakpoint
ALTER TABLE "ordner" ADD COLUMN "oberordner_id" uuid;--> statement-breakpoint
ALTER TABLE "dokument" ADD CONSTRAINT "dokument_ordner_fk" FOREIGN KEY ("ordner_id","person_id") REFERENCES "public"."ordner"("id","person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notiz" ADD CONSTRAINT "notiz_ordner_fk" FOREIGN KEY ("ordner_id","person_id") REFERENCES "public"."ordner"("id","person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ordner" ADD CONSTRAINT "ordner_oberordner_fk" FOREIGN KEY ("oberordner_id","person_id") REFERENCES "public"."ordner"("id","person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dokument" ADD CONSTRAINT "dokument_ordner_ohne_besitzer" CHECK ("dokument"."ordner_id" IS NULL OR ("dokument"."thema_id" IS NULL AND "dokument"."session_id" IS NULL));--> statement-breakpoint
ALTER TABLE "notiz" ADD CONSTRAINT "notiz_ein_ort" CHECK ("notiz"."thema_id" IS NULL OR "notiz"."ordner_id" IS NULL);--> statement-breakpoint
ALTER TABLE "ordner" ADD CONSTRAINT "ordner_nicht_in_sich" CHECK ("ordner"."oberordner_id" IS DISTINCT FROM "ordner"."id");--> statement-breakpoint
-- Ticket 98: Ordner liegen in Ordnern, Notizen und Dokumente in Ordnern. Row-Level Security gilt für die ganze Zeile,
-- siehe 0009, 0017 und 0043; die Fremdschlüssel mit person_id lassen nur einen Ort derselben Person zu.
GRANT UPDATE (oberordner_id) ON ordner TO turned_app;--> statement-breakpoint
GRANT UPDATE (thema_id, ordner_id) ON notiz TO turned_app;--> statement-breakpoint
GRANT UPDATE (ordner_id) ON dokument TO turned_app;
