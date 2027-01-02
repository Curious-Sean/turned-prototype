ALTER TABLE "lernziel" DROP CONSTRAINT "lernziel_nr_eindeutig";--> statement-breakpoint
ALTER TABLE "lernziel" DROP CONSTRAINT "lernziel_nr_in_session_eindeutig";--> statement-breakpoint
CREATE UNIQUE INDEX "lernziel_nr_eindeutig" ON "lernziel" USING btree ("thema_id","nr") WHERE "lernziel"."geloescht_am" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "lernziel_nr_in_session_eindeutig" ON "lernziel" USING btree ("session_id","nr") WHERE "lernziel"."geloescht_am" IS NULL;