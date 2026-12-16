-- Ticket 36: "Speichern" an einer Skizze aus einer Antwort legt eine Kopie unter Skizzen ab. kopie_von nennt die Skizze
-- der Antwort, höchstens eine Kopie pro Antwort-Skizze.
ALTER TABLE "skizze" ADD COLUMN "kopie_von" uuid;--> statement-breakpoint
ALTER TABLE "skizze" ADD CONSTRAINT "skizze_kopie_von_fk" FOREIGN KEY ("kopie_von","person_id") REFERENCES "public"."skizze"("id","person_id") ON DELETE set null ("kopie_von") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skizze" ADD CONSTRAINT "skizze_kopie_von_eindeutig" UNIQUE("kopie_von");

-- Beim Fremdschlüssel setzt das Löschen nur kopie_von leer, person_id bleibt. Von Hand ergänzt wie in 0051.
-- Rechte: turned_app legt Skizzen schon an (0051), kopie_von setzt sie beim Anlegen. Ändern lässt sich die Spalte nicht.
