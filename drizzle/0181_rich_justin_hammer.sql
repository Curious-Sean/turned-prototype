CREATE TABLE "planaenderung" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"session_id" uuid NOT NULL,
	"nachricht_id" uuid NOT NULL,
	"vorher" jsonb NOT NULL,
	"nachher" jsonb NOT NULL,
	"einschaetzungen" jsonb NOT NULL,
	"neue_lernziele" uuid[] NOT NULL,
	"zeitpunkt" timestamp with time zone DEFAULT now() NOT NULL,
	"rueckgaengig_am" timestamp with time zone,
	CONSTRAINT "planaenderung_nachricht_eindeutig" UNIQUE("nachricht_id")
);
--> statement-breakpoint
ALTER TABLE "planaenderung" ADD CONSTRAINT "planaenderung_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planaenderung" ADD CONSTRAINT "planaenderung_session_fk" FOREIGN KEY ("session_id","person_id") REFERENCES "public"."session"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planaenderung" ADD CONSTRAINT "planaenderung_nachricht_fk" FOREIGN KEY ("nachricht_id","person_id") REFERENCES "public"."nachricht"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "planaenderung_person_id_idx" ON "planaenderung" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "planaenderung_session_id_idx" ON "planaenderung" USING btree ("session_id");--> statement-breakpoint
-- Ticket 554. Row-Level Security, siehe 0001. turned_app liest, legt an und löscht nur Änderungen der eigenen Person. Was
-- festgehalten ist, bleibt, nur "Rückgängig" trägt seinen Zeitpunkt ein.
ALTER TABLE planaenderung ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE planaenderung FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON planaenderung TO turned_app;
--> statement-breakpoint
GRANT UPDATE (rueckgaengig_am) ON planaenderung TO turned_app;
--> statement-breakpoint
CREATE POLICY planaenderung_eigene ON planaenderung TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint
CREATE POLICY planaenderung_papierkorb ON planaenderung AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM session x WHERE x.id = planaenderung.session_id));
