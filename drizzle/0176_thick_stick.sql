CREATE TABLE "anweisung" (
	"person_id" text NOT NULL,
	"schluessel" text NOT NULL,
	"text" text NOT NULL,
	"aktiv" boolean DEFAULT true NOT NULL,
	"original_fassung" text NOT NULL,
	"geaendert_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "anweisung_person_id_schluessel_pk" PRIMARY KEY("person_id","schluessel")
);
--> statement-breakpoint
ALTER TABLE "session" ADD COLUMN "anweisungen" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "anweisung" ADD CONSTRAINT "anweisung_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Ticket 531. Row-Level Security, siehe 0001. turned_app liest, legt an, ändert und löscht nur Texte der eigenen Person.
-- `session.anweisungen` bekommt kein UPDATE: Eine laufende Session behält die Texte von ihrem Start.
ALTER TABLE anweisung ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE anweisung FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON anweisung TO turned_app;
--> statement-breakpoint
GRANT UPDATE (text, aktiv, original_fassung, geaendert_am) ON anweisung TO turned_app;
--> statement-breakpoint
CREATE POLICY anweisung_eigene ON anweisung TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
