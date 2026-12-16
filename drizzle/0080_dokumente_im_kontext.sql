-- Ticket 174: Schalter beim Inhalt statt Kontext-Bereich (03-lernablauf.md, "Kontext abwählen").
CREATE TABLE "session_notiz" (
	"person_id" text NOT NULL,
	"session_id" uuid NOT NULL,
	"notiz_id" uuid NOT NULL,
	"an" boolean DEFAULT true NOT NULL,
	"aufgenommen_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_notiz_pk" PRIMARY KEY("session_id","notiz_id")
);
--> statement-breakpoint
ALTER TABLE "session" ADD COLUMN "mitschrift_an" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "session_dokument" ADD COLUMN "zustand" text DEFAULT 'an' NOT NULL;--> statement-breakpoint
ALTER TABLE "session_dokument" ADD COLUMN "hinzugefuegt" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "session_dokument" ADD COLUMN "aufgenommen_am" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "thema" ADD COLUMN "rahmen_an" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "session_notiz" ADD CONSTRAINT "session_notiz_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_notiz" ADD CONSTRAINT "session_notiz_session_fk" FOREIGN KEY ("session_id","person_id") REFERENCES "public"."session"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_notiz" ADD CONSTRAINT "session_notiz_notiz_fk" FOREIGN KEY ("notiz_id","person_id") REFERENCES "public"."notiz"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "session_notiz_person_id_idx" ON "session_notiz" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "session_notiz_notiz_id_idx" ON "session_notiz" USING btree ("notiz_id");--> statement-breakpoint

-- Die Kürzel D1, D2 folgten bisher dem Hochladen. Für bestehende Sessions bleibt das so.
UPDATE session_dokument sd SET aufgenommen_am = d.hochgeladen_am FROM dokument d WHERE d.id = sd.dokument_id;
--> statement-breakpoint
-- War "material" abgewählt, starten alle Dokumente der Session ausgeschaltet. "thema" und "gespraech" entfallen.
UPDATE session_dokument sd SET zustand = 'aus' FROM session s WHERE s.id = sd.session_id AND s.kontext_aus @> ARRAY['material'];
--> statement-breakpoint

-- Row-Level Security wie bei session_dokument, siehe 0025.
ALTER TABLE session_notiz ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE session_notiz FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON session_notiz TO turned_app;
--> statement-breakpoint
GRANT UPDATE (an) ON session_notiz TO turned_app;
--> statement-breakpoint
CREATE POLICY session_notiz_eigene ON session_notiz TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint
GRANT UPDATE (zustand, hinzugefuegt) ON session_dokument TO turned_app;
--> statement-breakpoint
GRANT UPDATE (mitschrift_an) ON session TO turned_app;
--> statement-breakpoint
GRANT UPDATE (rahmen_an) ON thema TO turned_app;
