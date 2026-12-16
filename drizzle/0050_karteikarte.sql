CREATE TABLE "karteikarte" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"lernziel_id" uuid NOT NULL,
	"frage" text NOT NULL,
	"antwort" text NOT NULL,
	"unklar" boolean DEFAULT false NOT NULL,
	"gesperrt" boolean DEFAULT false NOT NULL,
	"booster" boolean DEFAULT false NOT NULL,
	"faellig" timestamp with time zone NOT NULL,
	"fsrs" jsonb NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "karteikarte" ADD CONSTRAINT "karteikarte_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "karteikarte" ADD CONSTRAINT "karteikarte_lernziel_fk" FOREIGN KEY ("lernziel_id","person_id") REFERENCES "public"."lernziel"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "karteikarte_person_id_idx" ON "karteikarte" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "karteikarte_lernziel_id_idx" ON "karteikarte" USING btree ("lernziel_id");--> statement-breakpoint

-- Ticket 25. Row-Level Security, siehe 0001. turned_app sieht und schreibt nur Karteikarten der eigenen Person. Ändern
-- darf sie Frage, Antwort, Markierung, Sperre, Booster und den Zustand nach FSRS, nicht Person und Lernziel.
ALTER TABLE karteikarte ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE karteikarte FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON karteikarte TO turned_app;
--> statement-breakpoint
GRANT UPDATE (frage, antwort, unklar, gesperrt, booster, faellig, fsrs) ON karteikarte TO turned_app;
--> statement-breakpoint
CREATE POLICY karteikarte_eigene ON karteikarte TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
