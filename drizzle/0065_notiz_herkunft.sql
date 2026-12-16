-- Ticket 104: "Speichern" unter einer Antwort von Turny legt eine eigene Notiz im Thema der Session ab und merkt sich die
-- Antwort. Höchstens eine Notiz pro Antwort.
ALTER TABLE "notiz" ADD COLUMN "thema_id" uuid;--> statement-breakpoint
ALTER TABLE "notiz" ADD COLUMN "herkunft_nachricht_id" uuid;--> statement-breakpoint
ALTER TABLE "notiz" ADD CONSTRAINT "notiz_thema_fk" FOREIGN KEY ("thema_id","person_id") REFERENCES "public"."thema"("id","person_id") ON DELETE set null ("thema_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notiz" ADD CONSTRAINT "notiz_herkunft_fk" FOREIGN KEY ("herkunft_nachricht_id","person_id") REFERENCES "public"."nachricht"("id","person_id") ON DELETE set null ("herkunft_nachricht_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notiz" ADD CONSTRAINT "notiz_herkunft_eindeutig" UNIQUE("herkunft_nachricht_id");

-- Beim Fremdschlüssel setzt das Löschen nur die eine Spalte leer, person_id bleibt. Von Hand ergänzt wie in 0051.
-- Rechte: turned_app legt Notizen schon an (0043), Thema und Herkunft setzt sie beim Anlegen. Ändern lässt sich beides nicht.
