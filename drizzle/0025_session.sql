CREATE TABLE "schritt" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"session_id" uuid NOT NULL,
	"nr" integer NOT NULL,
	"name" text NOT NULL,
	"voraussetzungen" integer[] DEFAULT '{}'::integer[] NOT NULL,
	"status" text DEFAULT 'offen' NOT NULL,
	CONSTRAINT "schritt_nr_eindeutig" UNIQUE("session_id","nr"),
	CONSTRAINT "schritt_id_person_id_eindeutig" UNIQUE("id","person_id")
);
--> statement-breakpoint
CREATE TABLE "schritt_lernziel" (
	"person_id" text NOT NULL,
	"schritt_id" uuid NOT NULL,
	"lernziel_id" uuid NOT NULL,
	CONSTRAINT "schritt_lernziel_pk" PRIMARY KEY("schritt_id","lernziel_id")
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"thema_id" uuid,
	"name" text NOT NULL,
	"schwerpunkt" text DEFAULT '' NOT NULL,
	"vorwissen" text NOT NULL,
	"fokus" text NOT NULL,
	"tiefe" text NOT NULL,
	"abfrage_abstand" text NOT NULL,
	"weglassen" text DEFAULT '' NOT NULL,
	"tiefenfilter" text DEFAULT '' NOT NULL,
	"materialtreue" text NOT NULL,
	"regler" jsonb NOT NULL,
	"status" text DEFAULT 'laeuft' NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_id_person_id_eindeutig" UNIQUE("id","person_id")
);
--> statement-breakpoint
CREATE TABLE "session_dokument" (
	"person_id" text NOT NULL,
	"session_id" uuid NOT NULL,
	"dokument_id" uuid NOT NULL,
	CONSTRAINT "session_dokument_pk" PRIMARY KEY("session_id","dokument_id")
);
--> statement-breakpoint
CREATE TABLE "session_lernziel" (
	"person_id" text NOT NULL,
	"session_id" uuid NOT NULL,
	"lernziel_id" uuid NOT NULL,
	CONSTRAINT "session_lernziel_pk" PRIMARY KEY("session_id","lernziel_id")
);
--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "ablenkungs_hinweis" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "schritt" ADD CONSTRAINT "schritt_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "schritt" ADD CONSTRAINT "schritt_session_fk" FOREIGN KEY ("session_id","person_id") REFERENCES "public"."session"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "schritt_lernziel" ADD CONSTRAINT "schritt_lernziel_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "schritt_lernziel" ADD CONSTRAINT "schritt_lernziel_schritt_fk" FOREIGN KEY ("schritt_id","person_id") REFERENCES "public"."schritt"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "schritt_lernziel" ADD CONSTRAINT "schritt_lernziel_lernziel_fk" FOREIGN KEY ("lernziel_id","person_id") REFERENCES "public"."lernziel"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_thema_fk" FOREIGN KEY ("thema_id","person_id") REFERENCES "public"."thema"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_dokument" ADD CONSTRAINT "session_dokument_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_dokument" ADD CONSTRAINT "session_dokument_session_fk" FOREIGN KEY ("session_id","person_id") REFERENCES "public"."session"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_dokument" ADD CONSTRAINT "session_dokument_dokument_fk" FOREIGN KEY ("dokument_id","person_id") REFERENCES "public"."dokument"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_lernziel" ADD CONSTRAINT "session_lernziel_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_lernziel" ADD CONSTRAINT "session_lernziel_session_fk" FOREIGN KEY ("session_id","person_id") REFERENCES "public"."session"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_lernziel" ADD CONSTRAINT "session_lernziel_lernziel_fk" FOREIGN KEY ("lernziel_id","person_id") REFERENCES "public"."lernziel"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "schritt_person_id_idx" ON "schritt" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "schritt_lernziel_person_id_idx" ON "schritt_lernziel" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "schritt_lernziel_lernziel_id_idx" ON "schritt_lernziel" USING btree ("lernziel_id");--> statement-breakpoint
CREATE INDEX "session_person_id_idx" ON "session" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "session_thema_id_idx" ON "session" USING btree ("thema_id");--> statement-breakpoint
CREATE INDEX "session_dokument_person_id_idx" ON "session_dokument" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "session_dokument_dokument_id_idx" ON "session_dokument" USING btree ("dokument_id");--> statement-breakpoint
CREATE INDEX "session_lernziel_person_id_idx" ON "session_lernziel" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "session_lernziel_lernziel_id_idx" ON "session_lernziel" USING btree ("lernziel_id");--> statement-breakpoint
-- Row-Level Security von person gilt, siehe 0001: turned_app ändert nur die Zeile der eigenen Person.
GRANT UPDATE (ablenkungs_hinweis) ON person TO turned_app;
--> statement-breakpoint
-- Row-Level Security, siehe 0001. turned_app sieht und schreibt nur Sessions, Pläne und Schritte der eigenen Person.
-- Ändern und Löschen braucht Ticket 12 noch nicht.
ALTER TABLE session ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE session FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON session TO turned_app;
--> statement-breakpoint
CREATE POLICY session_eigene ON session TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint
ALTER TABLE session_lernziel ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE session_lernziel FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON session_lernziel TO turned_app;
--> statement-breakpoint
CREATE POLICY session_lernziel_eigene ON session_lernziel TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint
ALTER TABLE session_dokument ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE session_dokument FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON session_dokument TO turned_app;
--> statement-breakpoint
CREATE POLICY session_dokument_eigene ON session_dokument TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint
-- Row-Level Security, siehe 0001. turned_app sieht und schreibt nur Schritte der eigenen Person.
-- Den Status ändert erst der Ablauf der Session, Ticket 12 braucht kein UPDATE.
ALTER TABLE schritt ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE schritt FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON schritt TO turned_app;
--> statement-breakpoint
CREATE POLICY schritt_eigene ON schritt TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint
ALTER TABLE schritt_lernziel ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE schritt_lernziel FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON schritt_lernziel TO turned_app;
--> statement-breakpoint
CREATE POLICY schritt_lernziel_eigene ON schritt_lernziel TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
