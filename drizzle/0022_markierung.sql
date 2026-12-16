-- Ticket 10: Markierungen und Notizen im PDF, siehe 02-datenmodell.md, Tabelle markierung.
CREATE TABLE "markierung" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"dokument_id" uuid NOT NULL,
	"seite" integer NOT NULL,
	"rechtecke" jsonb NOT NULL,
	"text" text NOT NULL,
	"notiz" text DEFAULT '' NOT NULL,
	"farbe" text NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "markierung" ADD CONSTRAINT "markierung_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "markierung" ADD CONSTRAINT "markierung_dokument_fk" FOREIGN KEY ("dokument_id","person_id") REFERENCES "public"."dokument"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "markierung_dokument_id_idx" ON "markierung" USING btree ("dokument_id","seite");--> statement-breakpoint
CREATE INDEX "markierung_person_id_idx" ON "markierung" USING btree ("person_id");
--> statement-breakpoint

-- Row-Level Security, siehe 0001. turned_app sieht, schreibt und löscht nur Markierungen der eigenen Person.
-- Ändern darf sie nur die Notiz, die Stelle bleibt.
ALTER TABLE markierung ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE markierung FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON markierung TO turned_app;
--> statement-breakpoint
GRANT UPDATE (notiz) ON markierung TO turned_app;
--> statement-breakpoint
CREATE POLICY markierung_eigene ON markierung TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
