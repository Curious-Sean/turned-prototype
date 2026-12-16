CREATE TABLE "nachricht" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nr" bigint GENERATED ALWAYS AS IDENTITY (sequence name "nachricht_nr_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"person_id" text NOT NULL,
	"rolle" text NOT NULL,
	"text" text NOT NULL,
	"zeitpunkt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "nachricht" ADD CONSTRAINT "nachricht_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "nachricht_person_id_idx" ON "nachricht" USING btree ("person_id","nr");--> statement-breakpoint

-- Row-Level Security, siehe 0001. turned_app liest und schreibt nur Nachrichten der eigenen Person.
-- Ändern und Löschen sind nicht freigegeben: Das Gespräch ist ein Protokoll.
ALTER TABLE nachricht ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE nachricht FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON nachricht TO turned_app;
--> statement-breakpoint
CREATE POLICY nachricht_eigene ON nachricht TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
