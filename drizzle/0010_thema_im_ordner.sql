-- Ticket 06: Thema in einem Ordner. Der Schlüssel enthält person_id, damit ein Thema nur in einem Ordner
-- derselben Person liegt: Postgres prüft Fremdschlüssel ohne Row-Level Security.
-- Die Eindeutigkeit kommt vor dem Fremdschlüssel, der sie braucht.
ALTER TABLE "ordner" ADD CONSTRAINT "ordner_id_person_id_eindeutig" UNIQUE("id","person_id");--> statement-breakpoint
ALTER TABLE "thema" ADD COLUMN "ordner_id" uuid;--> statement-breakpoint
ALTER TABLE "thema" ADD CONSTRAINT "thema_ordner_fk" FOREIGN KEY ("ordner_id","person_id") REFERENCES "public"."ordner"("id","person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
GRANT UPDATE (ordner_id) ON thema TO turned_app;
