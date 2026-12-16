-- Ticket 112: Bilder in eigenen Notizen. Die Datei liegt in der Ablage unter Person und id, wie bei den Dokumenten.
-- Zuerst der Schlüssel auf notiz, auf den der Fremdschlüssel mit person_id zeigt.
ALTER TABLE "notiz" ADD CONSTRAINT "notiz_id_person_id_eindeutig" UNIQUE("id","person_id");--> statement-breakpoint
CREATE TABLE "notiz_bild" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"notiz_id" uuid NOT NULL,
	"art" text NOT NULL,
	"groesse" integer NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "notiz_bild" ADD CONSTRAINT "notiz_bild_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notiz_bild" ADD CONSTRAINT "notiz_bild_notiz_fk" FOREIGN KEY ("notiz_id","person_id") REFERENCES "public"."notiz"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notiz_bild_notiz_id_idx" ON "notiz_bild" USING btree ("notiz_id");--> statement-breakpoint
CREATE INDEX "notiz_bild_person_id_idx" ON "notiz_bild" USING btree ("person_id");--> statement-breakpoint
--> statement-breakpoint

-- Row-Level Security, siehe 0001. turned_app liest und legt nur Bilder der eigenen Person an.
-- Ändern gibt es nicht, Löschen kommt mit dem Papierkorb (Ticket 99).
ALTER TABLE notiz_bild ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE notiz_bild FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON notiz_bild TO turned_app;
--> statement-breakpoint
CREATE POLICY notiz_bild_eigene ON notiz_bild TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
