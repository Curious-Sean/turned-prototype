CREATE TABLE "session_mitschrift" (
	"person_id" text NOT NULL,
	"session_id" uuid NOT NULL,
	"mitschrift_id" uuid NOT NULL,
	"an" boolean DEFAULT true NOT NULL,
	"aufgenommen_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_mitschrift_pk" PRIMARY KEY("session_id","mitschrift_id")
);
--> statement-breakpoint
ALTER TABLE "session_mitschrift" ADD CONSTRAINT "session_mitschrift_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_mitschrift" ADD CONSTRAINT "session_mitschrift_session_fk" FOREIGN KEY ("session_id","person_id") REFERENCES "public"."session"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_mitschrift" ADD CONSTRAINT "session_mitschrift_mitschrift_fk" FOREIGN KEY ("mitschrift_id","person_id") REFERENCES "public"."mitschrift"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "session_mitschrift_person_id_idx" ON "session_mitschrift" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "session_mitschrift_mitschrift_id_idx" ON "session_mitschrift" USING btree ("mitschrift_id");--> statement-breakpoint
-- Ticket 200: Row-Level Security wie bei session_notiz (0080). Liegt die Session, die liest, im Papierkorb, ist die Zeile
-- verborgen wie bei session_notiz (0096). Liegt die Mitschrift dort, verbirgt sie mitschrift_papierkorb (0097).
ALTER TABLE session_mitschrift ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE session_mitschrift FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON session_mitschrift TO turned_app;
--> statement-breakpoint
GRANT UPDATE (an) ON session_mitschrift TO turned_app;
--> statement-breakpoint
CREATE POLICY session_mitschrift_eigene ON session_mitschrift TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint
CREATE POLICY session_mitschrift_papierkorb ON session_mitschrift AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM session x WHERE x.id = session_mitschrift.session_id));
