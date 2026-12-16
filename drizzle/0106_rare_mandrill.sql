CREATE TABLE "lernzielplan" (
	"person_id" text NOT NULL,
	"thema_id" uuid PRIMARY KEY NOT NULL,
	"schritte" jsonb NOT NULL,
	"pfeile" jsonb NOT NULL,
	"geaendert_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "lernzielplan" ADD CONSTRAINT "lernzielplan_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lernzielplan" ADD CONSTRAINT "lernzielplan_thema_fk" FOREIGN KEY ("thema_id","person_id") REFERENCES "public"."thema"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lernzielplan_person_id_idx" ON "lernzielplan" USING btree ("person_id");--> statement-breakpoint
-- Ticket 168: Row-Level Security wie bei session_mitschrift (0102). Liegt das Thema im Papierkorb, ist die Zeile
-- verborgen wie bei lernziel (0096).
ALTER TABLE lernzielplan ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE lernzielplan FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON lernzielplan TO turned_app;
--> statement-breakpoint
GRANT UPDATE (schritte, pfeile, geaendert_am) ON lernzielplan TO turned_app;
--> statement-breakpoint
CREATE POLICY lernzielplan_eigene ON lernzielplan TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint
CREATE POLICY lernzielplan_papierkorb ON lernzielplan AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM thema x WHERE x.id = lernzielplan.thema_id));
