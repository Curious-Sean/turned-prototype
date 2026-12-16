-- Ticket 08: Bildbeschreibung bildlastiger Seiten beim Upload, siehe ADR 0004, Ergänzung vom 09.12.2026.
-- Eigene Tabelle neben seite: Der Text stammt vom günstigen Modell, nicht aus dem PDF, und hat keine Fundstelle im
-- Wortlaut. Mit der Seite verschwindet ihre Beschreibung, etwa wenn der Worker ein Dokument neu einliest.
CREATE TABLE "bildbeschreibung" (
	"person_id" text NOT NULL,
	"dokument_id" uuid NOT NULL,
	"nr" integer NOT NULL,
	"text" text NOT NULL,
	"erstellt_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bildbeschreibung_pk" PRIMARY KEY("dokument_id","nr")
);
--> statement-breakpoint
ALTER TABLE "bildbeschreibung" ADD CONSTRAINT "bildbeschreibung_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bildbeschreibung" ADD CONSTRAINT "bildbeschreibung_seite_fk" FOREIGN KEY ("dokument_id","nr") REFERENCES "public"."seite"("dokument_id","nr") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bildbeschreibung" ADD CONSTRAINT "bildbeschreibung_dokument_fk" FOREIGN KEY ("dokument_id","person_id") REFERENCES "public"."dokument"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bildbeschreibung_person_id_idx" ON "bildbeschreibung" USING btree ("person_id");
--> statement-breakpoint

-- Row-Level Security, siehe 0001. turned_app liest und schreibt nur Beschreibungen der eigenen Person.
-- Ändern und Löschen sind nicht freigegeben: Gelöscht wird nur mit der Seite.
ALTER TABLE bildbeschreibung ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE bildbeschreibung FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON bildbeschreibung TO turned_app;
--> statement-breakpoint
CREATE POLICY bildbeschreibung_eigene ON bildbeschreibung TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
