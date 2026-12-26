CREATE TABLE "externer_kalender" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"link" text NOT NULL,
	"name" text NOT NULL,
	"abgerufen_am" timestamp with time zone DEFAULT now() NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "externer_kalender_id_person_id_eindeutig" UNIQUE("id","person_id")
);
--> statement-breakpoint
CREATE TABLE "externer_termin" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"kalender_id" uuid NOT NULL,
	"name" text NOT NULL,
	"datum" date NOT NULL,
	"uhrzeit" time,
	"ende_datum" date,
	"ende_uhrzeit" time
);
--> statement-breakpoint
ALTER TABLE "externer_kalender" ADD CONSTRAINT "externer_kalender_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "externer_termin" ADD CONSTRAINT "externer_termin_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "externer_termin" ADD CONSTRAINT "externer_termin_kalender_fk" FOREIGN KEY ("kalender_id","person_id") REFERENCES "public"."externer_kalender"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "externer_kalender_person_id_idx" ON "externer_kalender" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "externer_termin_person_id_idx" ON "externer_termin" USING btree ("person_id","datum");--> statement-breakpoint
-- Ticket 393. Row-Level Security, siehe 0001. turned_app liest, legt an und löscht nur externe Kalender und Termine der
-- eigenen Person. Den Link ändert niemand, nur Name und Zeitpunkt des Abrufs.
ALTER TABLE externer_kalender ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE externer_kalender FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON externer_kalender TO turned_app;
--> statement-breakpoint
GRANT UPDATE (name, abgerufen_am) ON externer_kalender TO turned_app;
--> statement-breakpoint
CREATE POLICY externer_kalender_eigene ON externer_kalender TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint
ALTER TABLE externer_termin ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE externer_termin FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON externer_termin TO turned_app;
--> statement-breakpoint
CREATE POLICY externer_termin_eigene ON externer_termin TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
