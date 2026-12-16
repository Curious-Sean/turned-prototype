-- Ticket 24: Skizze als Antwort. Die Skizze liegt für sich, Nachricht und Versuch verweisen auf sie.
CREATE TABLE "skizze" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"titel" text DEFAULT '' NOT NULL,
	"szene" jsonb NOT NULL,
	"vorschau" bytea NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "skizze_id_person_id_eindeutig" UNIQUE("id","person_id")
);
--> statement-breakpoint
ALTER TABLE "nachricht" ADD COLUMN "skizze_id" uuid;--> statement-breakpoint
ALTER TABLE "versuch" ADD COLUMN "skizze_id" uuid;--> statement-breakpoint
ALTER TABLE "skizze" ADD CONSTRAINT "skizze_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "skizze_person_id_idx" ON "skizze" USING btree ("person_id","angelegt_am");--> statement-breakpoint
ALTER TABLE "nachricht" ADD CONSTRAINT "nachricht_skizze_fk" FOREIGN KEY ("skizze_id","person_id") REFERENCES "public"."skizze"("id","person_id") ON DELETE set null ("skizze_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "versuch" ADD CONSTRAINT "versuch_skizze_fk" FOREIGN KEY ("skizze_id","person_id") REFERENCES "public"."skizze"("id","person_id") ON DELETE set null ("skizze_id") ON UPDATE no action;
--> statement-breakpoint

-- Bei den Fremdschlüsseln auf skizze setzt das Löschen nur skizze_id leer, person_id bleibt. Von Hand ergänzt wie in
-- 0031, drizzle-kit kennt die Spaltenliste bei SET NULL nicht.

-- Row-Level Security, siehe 0001. turned_app liest und legt nur Skizzen der eigenen Person an. Ändern gibt es nicht:
-- Eine bearbeitete Skizze ist eine neue. Löschen kommt mit dem Papierkorb (Ticket 99).
ALTER TABLE skizze ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE skizze FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON skizze TO turned_app;
--> statement-breakpoint
CREATE POLICY skizze_eigene ON skizze TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint
-- Die Skizze einer Antwort hält die App am Versuch fest, wenn die Person antwortet.
GRANT UPDATE (skizze_id) ON versuch TO turned_app;
