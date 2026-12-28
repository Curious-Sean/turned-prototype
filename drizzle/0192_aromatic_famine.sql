CREATE TABLE "schachpartie" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"partie" jsonb NOT NULL,
	"begonnen_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "schachpartie_person_id_unique" UNIQUE("person_id")
);
--> statement-breakpoint
ALTER TABLE "schachpartie" ADD CONSTRAINT "schachpartie_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

-- Ticket 626. Row-Level Security, siehe 0001. Jede Person sieht und ändert nur ihre Partie.
ALTER TABLE schachpartie ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE schachpartie FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON schachpartie TO turned_app;
--> statement-breakpoint
CREATE POLICY schachpartie_eigene ON schachpartie TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
