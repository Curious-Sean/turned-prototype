ALTER TABLE "nebenfrage" ADD COLUMN "skizze_id" uuid;--> statement-breakpoint
ALTER TABLE "nebenfrage" ADD COLUMN "gedanke_skizze_id" uuid;--> statement-breakpoint
ALTER TABLE "nebenfrage" ADD CONSTRAINT "nebenfrage_skizze_fk" FOREIGN KEY ("skizze_id","person_id") REFERENCES "public"."skizze"("id","person_id") ON DELETE set null ("skizze_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nebenfrage" ADD CONSTRAINT "nebenfrage_gedanke_skizze_fk" FOREIGN KEY ("gedanke_skizze_id","person_id") REFERENCES "public"."skizze"("id","person_id") ON DELETE set null ("gedanke_skizze_id") ON UPDATE no action;--> statement-breakpoint
-- Ticket 264: Der Gedanke auf Turnys Rückfrage kommt mit seinem Bild, beides setzt derselbe UPDATE.
GRANT UPDATE (gedanke_skizze_id) ON nebenfrage TO turned_app;
