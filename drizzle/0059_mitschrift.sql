-- Ticket 28: Mitschrift pro Session mit Blöcken und den Änderungen des Systems, Schalter "Automatisch" der Person.
CREATE TABLE "aenderung" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"mitschrift_id" uuid NOT NULL,
	"block_id" uuid,
	"vorher" text,
	"nachher" text NOT NULL,
	"nachricht_id" uuid,
	"zeitpunkt" timestamp with time zone DEFAULT now() NOT NULL,
	"rueckgaengig" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mitschrift" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"session_id" uuid NOT NULL,
	"kurzbeschreibung" text DEFAULT '' NOT NULL,
	"gesperrt" boolean DEFAULT false NOT NULL,
	CONSTRAINT "mitschrift_eine_pro_session" UNIQUE("session_id"),
	CONSTRAINT "mitschrift_id_person_id_eindeutig" UNIQUE("id","person_id")
);
--> statement-breakpoint
CREATE TABLE "mitschrift_block" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"mitschrift_id" uuid NOT NULL,
	"abschnitt" text NOT NULL,
	"inhalt" text NOT NULL,
	"reihenfolge" integer NOT NULL,
	"angehaengt" boolean DEFAULT false NOT NULL,
	CONSTRAINT "mitschrift_block_id_person_id_eindeutig" UNIQUE("id","person_id")
);
--> statement-breakpoint
ALTER TABLE "nachricht" ADD CONSTRAINT "nachricht_id_person_id_eindeutig" UNIQUE("id","person_id");--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "mitschrift_automatisch" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "aenderung" ADD CONSTRAINT "aenderung_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aenderung" ADD CONSTRAINT "aenderung_mitschrift_fk" FOREIGN KEY ("mitschrift_id","person_id") REFERENCES "public"."mitschrift"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aenderung" ADD CONSTRAINT "aenderung_block_fk" FOREIGN KEY ("block_id","person_id") REFERENCES "public"."mitschrift_block"("id","person_id") ON DELETE set null ("block_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aenderung" ADD CONSTRAINT "aenderung_nachricht_fk" FOREIGN KEY ("nachricht_id","person_id") REFERENCES "public"."nachricht"("id","person_id") ON DELETE set null ("nachricht_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mitschrift" ADD CONSTRAINT "mitschrift_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mitschrift" ADD CONSTRAINT "mitschrift_session_fk" FOREIGN KEY ("session_id","person_id") REFERENCES "public"."session"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mitschrift_block" ADD CONSTRAINT "mitschrift_block_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mitschrift_block" ADD CONSTRAINT "mitschrift_block_mitschrift_fk" FOREIGN KEY ("mitschrift_id","person_id") REFERENCES "public"."mitschrift"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "aenderung_person_id_idx" ON "aenderung" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "aenderung_mitschrift_id_idx" ON "aenderung" USING btree ("mitschrift_id");--> statement-breakpoint
CREATE INDEX "mitschrift_person_id_idx" ON "mitschrift" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "mitschrift_block_person_id_idx" ON "mitschrift_block" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "mitschrift_block_mitschrift_id_idx" ON "mitschrift_block" USING btree ("mitschrift_id","abschnitt","reihenfolge");--> statement-breakpoint
--> statement-breakpoint

-- Row-Level Security, siehe 0001. turned_app sieht und schreibt nur die Mitschriften der eigenen Person.
ALTER TABLE mitschrift ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE mitschrift FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON mitschrift TO turned_app;
--> statement-breakpoint
GRANT UPDATE (gesperrt) ON mitschrift TO turned_app;
--> statement-breakpoint
CREATE POLICY mitschrift_eigene ON mitschrift TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint

-- Blöcke ändern System und Person; die Person löscht sie beim Bearbeiten, Rückgängig löscht einen neu angelegten.
ALTER TABLE mitschrift_block ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE mitschrift_block FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON mitschrift_block TO turned_app;
--> statement-breakpoint
GRANT UPDATE (inhalt, reihenfolge) ON mitschrift_block TO turned_app;
--> statement-breakpoint
CREATE POLICY mitschrift_block_eigene ON mitschrift_block TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint

-- Eine Änderung bleibt; Rückgängig setzt nur die Marke. Den Block leert der Fremdschlüssel, wenn er gelöscht wird.
ALTER TABLE aenderung ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE aenderung FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON aenderung TO turned_app;
--> statement-breakpoint
GRANT UPDATE (rueckgaengig) ON aenderung TO turned_app;
--> statement-breakpoint
CREATE POLICY aenderung_eigene ON aenderung TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint

-- Row-Level Security von person gilt, siehe 0001: turned_app ändert nur die Zeile der eigenen Person.
GRANT UPDATE (mitschrift_automatisch) ON person TO turned_app;
