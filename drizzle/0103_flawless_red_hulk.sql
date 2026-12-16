ALTER TABLE "karteikarte" ADD COLUMN "session_id" uuid;--> statement-breakpoint
ALTER TABLE "karteikarte" ADD CONSTRAINT "karteikarte_session_fk" FOREIGN KEY ("session_id","person_id") REFERENCES "public"."session"("id","person_id") ON DELETE set null ("session_id") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "karteikarte_session_id_idx" ON "karteikarte" USING btree ("session_id");

-- Ticket 142, Sets beim Wiederholen: die Session, in der eine Karte entstand. Bestehende Karten bleiben leer
-- (Entscheid des Gründers vom 16.12.2026). Beim Löschen der Session wird nur session_id leer, person_id bleibt, darum
-- die Spaltenliste bei "set null" wie in 0067. turned_app schreibt die Spalte nur beim Anlegen, dafür reicht INSERT aus
-- 0050; ein UPDATE-Recht bekommt sie nicht. Die Session gehört über den Fremdschlüssel mit person_id derselben Person.
