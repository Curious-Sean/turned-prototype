ALTER TABLE "skizze" ADD COLUMN "dokument_id" uuid;--> statement-breakpoint
ALTER TABLE "skizze" ADD COLUMN "seite" integer;--> statement-breakpoint
ALTER TABLE "skizze" ADD CONSTRAINT "skizze_dokument_id_dokument_id_fk" FOREIGN KEY ("dokument_id") REFERENCES "public"."dokument"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "skizze_dokument_id_idx" ON "skizze" USING btree ("dokument_id");--> statement-breakpoint
ALTER TABLE "skizze" ADD CONSTRAINT "skizze_seite_mit_dokument" CHECK (("skizze"."dokument_id" IS NULL OR "skizze"."seite" >= 1));