CREATE TABLE "lernhandlung" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"session_id" uuid NOT NULL,
	"nachricht_id" uuid NOT NULL,
	"versuch_id" uuid,
	"weiterleitung" text NOT NULL,
	"abweichung" text NOT NULL,
	"lernhandlung" text NOT NULL,
	"art" text NOT NULL,
	"eingeordnet_von" text NOT NULL,
	"konfidenz" real,
	"grobfrage" text[],
	"zeitpunkt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "lernhandlung" ADD CONSTRAINT "lernhandlung_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lernhandlung" ADD CONSTRAINT "lernhandlung_nachricht_id_nachricht_id_fk" FOREIGN KEY ("nachricht_id") REFERENCES "public"."nachricht"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lernhandlung" ADD CONSTRAINT "lernhandlung_session_fk" FOREIGN KEY ("session_id","person_id") REFERENCES "public"."session"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lernhandlung" ADD CONSTRAINT "lernhandlung_versuch_fk" FOREIGN KEY ("versuch_id","person_id") REFERENCES "public"."versuch"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lernhandlung_person_id_idx" ON "lernhandlung" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "lernhandlung_session_id_idx" ON "lernhandlung" USING btree ("session_id");--> statement-breakpoint
CREATE UNIQUE INDEX "lernhandlung_nachricht_eindeutig" ON "lernhandlung" USING btree ("nachricht_id");
--> statement-breakpoint

-- Ticket 19. Row-Level Security, siehe 0001. turned_app sieht und schreibt nur Einordnungen der eigenen Person. Ändern
-- darf sie nur die Gruppen der Grobfrage. Die Einordnung selbst bleibt, wie der Entscheider sie traf.
ALTER TABLE lernhandlung ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE lernhandlung FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON lernhandlung TO turned_app;
--> statement-breakpoint
GRANT UPDATE (grobfrage) ON lernhandlung TO turned_app;
--> statement-breakpoint
CREATE POLICY lernhandlung_eigene ON lernhandlung TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
