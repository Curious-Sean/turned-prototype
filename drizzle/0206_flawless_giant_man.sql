ALTER TABLE "lernziel" ADD COLUMN "dokument_id" uuid;--> statement-breakpoint
ALTER TABLE "lernziel" ADD COLUMN "fundstelle" text;--> statement-breakpoint
ALTER TABLE "lernziel" ADD CONSTRAINT "lernziel_dokument_id_dokument_id_fk" FOREIGN KEY ("dokument_id") REFERENCES "public"."dokument"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lernziel_dokument_id_idx" ON "lernziel" USING btree ("dokument_id");