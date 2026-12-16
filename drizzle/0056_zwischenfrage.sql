CREATE TABLE "befinden" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"session_id" uuid NOT NULL,
	"energie" integer,
	"zeit" integer,
	"zeitpunkt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fragekarte_antwort" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"versuch_id" uuid NOT NULL,
	"fragekarte" text NOT NULL,
	"wert" integer NOT NULL,
	"zeitpunkt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fragekarte_antwort_einmal" UNIQUE("versuch_id","fragekarte")
);
--> statement-breakpoint
ALTER TABLE "versuch" ADD COLUMN "kopie_von" uuid;--> statement-breakpoint
ALTER TABLE "versuch" ADD COLUMN "karteikarte_id" uuid;--> statement-breakpoint
ALTER TABLE "befinden" ADD CONSTRAINT "befinden_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "befinden" ADD CONSTRAINT "befinden_session_fk" FOREIGN KEY ("session_id","person_id") REFERENCES "public"."session"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fragekarte_antwort" ADD CONSTRAINT "fragekarte_antwort_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fragekarte_antwort" ADD CONSTRAINT "fragekarte_antwort_versuch_fk" FOREIGN KEY ("versuch_id","person_id") REFERENCES "public"."versuch"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "befinden_person_id_idx" ON "befinden" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "befinden_session_id_idx" ON "befinden" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "fragekarte_antwort_person_id_idx" ON "fragekarte_antwort" USING btree ("person_id");--> statement-breakpoint
ALTER TABLE "versuch" ADD CONSTRAINT "versuch_kopie_fk" FOREIGN KEY ("kopie_von","person_id") REFERENCES "public"."versuch"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

-- Ticket 26. Row-Level Security, siehe 0001. turned_app sieht und schreibt nur das Befinden der eigenen Person.
ALTER TABLE befinden ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE befinden FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON befinden TO turned_app;
--> statement-breakpoint
CREATE POLICY befinden_eigenes ON befinden TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint

-- Die Antworten auf Fragekarten der Zwischenfrage. Einmal gegeben, ändert sie niemand mehr.
ALTER TABLE fragekarte_antwort ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE fragekarte_antwort FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON fragekarte_antwort TO turned_app;
--> statement-breakpoint
CREATE POLICY fragekarte_antwort_eigene ON fragekarte_antwort TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
