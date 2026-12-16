-- Ticket 102: Skizzen in eigenen Notizen. Eine Skizze aus einer Notiz steht unter Inhalte, Skizzen. Eine bearbeitete
-- Skizze bleibt eine neue Zeile wie in Ticket 24 und verweist auf ihre Vorgängerin.
ALTER TABLE "skizze" ADD COLUMN "unter_skizzen" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "skizze" ADD COLUMN "vorgaenger_id" uuid;--> statement-breakpoint
ALTER TABLE "skizze" ADD CONSTRAINT "skizze_vorgaenger_fk" FOREIGN KEY ("vorgaenger_id","person_id") REFERENCES "public"."skizze"("id","person_id") ON DELETE set null ("vorgaenger_id") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "skizze_vorgaenger_id_idx" ON "skizze" USING btree ("vorgaenger_id");

-- Beim Fremdschlüssel setzt das Löschen nur vorgaenger_id leer, person_id bleibt. Von Hand ergänzt wie in 0051.
-- Rechte und Row-Level Security wie in 0051: turned_app liest und legt an, ändert nicht.
