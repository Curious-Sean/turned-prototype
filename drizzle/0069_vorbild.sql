-- Ticket 38: Vorbilder, siehe 02-datenmodell.md, Tabelle vorbild. "echt" ist nur eine Markierung (00-ueberblick.md).
CREATE TABLE "vorbild" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"name" text NOT NULL,
	"echt" boolean NOT NULL,
	"thema_id" uuid,
	"text" text DEFAULT '' NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "vorbild" ADD CONSTRAINT "vorbild_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vorbild" ADD CONSTRAINT "vorbild_thema_fk" FOREIGN KEY ("thema_id","person_id") REFERENCES "public"."thema"("id","person_id") ON DELETE set null ("thema_id") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "vorbild_person_id_idx" ON "vorbild" USING btree ("person_id");
--> statement-breakpoint

-- Löscht die Person das Thema, setzt das nur thema_id leer, person_id bleibt, das Vorbild gilt dann für alle Themen.
-- Von Hand ergänzt, drizzle-kit kennt die Spaltenliste bei SET NULL nicht.

-- Row-Level Security, siehe 0001. turned_app liest, legt an und löscht nur Vorbilder der eigenen Person.
ALTER TABLE vorbild ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE vorbild FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON vorbild TO turned_app;
--> statement-breakpoint
CREATE POLICY vorbild_eigene ON vorbild TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
