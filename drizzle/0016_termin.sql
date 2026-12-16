-- Ticket 31: Termine, Prüfung oder Abgabe pro Thema, ganztägig. Der Schlüssel zum Thema enthält person_id,
-- damit ein Termin nur an einem Thema derselben Person hängt: Postgres prüft Fremdschlüssel ohne Row-Level Security.
-- Die Eindeutigkeit kommt vor dem Fremdschlüssel, der sie braucht.
ALTER TABLE "thema" ADD CONSTRAINT "thema_id_person_id_eindeutig" UNIQUE("id","person_id");--> statement-breakpoint
CREATE TABLE "termin" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"thema_id" uuid NOT NULL,
	"name" text NOT NULL,
	"art" text NOT NULL,
	"datum" date NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "termin" ADD CONSTRAINT "termin_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "termin" ADD CONSTRAINT "termin_thema_fk" FOREIGN KEY ("thema_id","person_id") REFERENCES "public"."thema"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "termin_person_id_idx" ON "termin" USING btree ("person_id","datum");--> statement-breakpoint

-- Row-Level Security, siehe 0001. turned_app liest, legt an, ändert und löscht nur Termine der eigenen Person.
ALTER TABLE termin ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE termin FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON termin TO turned_app;
--> statement-breakpoint
GRANT UPDATE (name, art, datum) ON termin TO turned_app;
--> statement-breakpoint
CREATE POLICY termin_eigene ON termin TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
