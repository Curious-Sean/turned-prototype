CREATE TABLE "dokument_thema" (
	"person_id" text NOT NULL,
	"dokument_id" uuid NOT NULL,
	"thema_id" uuid NOT NULL,
	CONSTRAINT "dokument_thema_pk" PRIMARY KEY("dokument_id","thema_id")
);
--> statement-breakpoint
ALTER TABLE "dokument_thema" ADD CONSTRAINT "dokument_thema_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dokument_thema" ADD CONSTRAINT "dokument_thema_weiteres_dokument_fk" FOREIGN KEY ("dokument_id","person_id") REFERENCES "public"."dokument"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dokument_thema" ADD CONSTRAINT "dokument_thema_weiteres_thema_fk" FOREIGN KEY ("thema_id","person_id") REFERENCES "public"."thema"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dokument_thema_person_id_idx" ON "dokument_thema" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "dokument_thema_thema_id_idx" ON "dokument_thema" USING btree ("thema_id");--> statement-breakpoint

-- Ticket 759, ADR 0018: die weiteren Themen eines Dokuments. Row-Level Security wie bei session_dokument (Migration 0025).
ALTER TABLE dokument_thema ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE dokument_thema FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON dokument_thema TO turned_app;
--> statement-breakpoint
CREATE POLICY dokument_thema_eigene ON dokument_thema TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint
-- Verschwindet mit dem Dokument und mit dem Thema im Papierkorb (Migrationen 0093 und 0096).
CREATE POLICY dokument_thema_papierkorb ON dokument_thema AS RESTRICTIVE FOR SELECT TO turned_app
  USING (EXISTS (SELECT 1 FROM dokument d WHERE d.id = dokument_thema.dokument_id)
    AND EXISTS (SELECT 1 FROM thema t WHERE t.id = dokument_thema.thema_id));
