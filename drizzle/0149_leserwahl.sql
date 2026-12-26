CREATE TABLE "leserwahl" (
	"person_id" text NOT NULL,
	"dokument_id" uuid NOT NULL,
	"nr" integer NOT NULL,
	"leser" text NOT NULL,
	"wahrscheinlichkeiten" jsonb,
	"erstellt_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "leserwahl_pk" PRIMARY KEY("dokument_id","nr")
);
--> statement-breakpoint
ALTER TABLE "leserwahl" ADD CONSTRAINT "leserwahl_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leserwahl" ADD CONSTRAINT "leserwahl_seite_fk" FOREIGN KEY ("dokument_id","nr") REFERENCES "public"."seite"("dokument_id","nr") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leserwahl" ADD CONSTRAINT "leserwahl_dokument_fk" FOREIGN KEY ("dokument_id","person_id") REFERENCES "public"."dokument"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "leserwahl_person_id_idx" ON "leserwahl" USING btree ("person_id");--> statement-breakpoint
-- Row-Level Security, siehe 0001. turned_app liest und schreibt nur Leserwahlen der eigenen Person (Ticket 343).
-- Ändern und Löschen sind nicht freigegeben: Gelöscht wird nur mit der Seite.
ALTER TABLE leserwahl ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE leserwahl FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON leserwahl TO turned_app;
--> statement-breakpoint
CREATE POLICY leserwahl_eigene ON leserwahl TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
