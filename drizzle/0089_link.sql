CREATE TABLE "link" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"notiz_id" uuid NOT NULL,
	"ziel_art" text NOT NULL,
	"ziel_id" uuid NOT NULL,
	"anker" text DEFAULT '' NOT NULL,
	CONSTRAINT "link_eindeutig" UNIQUE("notiz_id","ziel_art","ziel_id","anker")
);
--> statement-breakpoint
ALTER TABLE "link" ADD CONSTRAINT "link_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "link" ADD CONSTRAINT "link_notiz_fk" FOREIGN KEY ("notiz_id","person_id") REFERENCES "public"."notiz"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "link_notiz_id_idx" ON "link" USING btree ("notiz_id");--> statement-breakpoint
CREATE INDEX "link_ziel_idx" ON "link" USING btree ("ziel_art","ziel_id");--> statement-breakpoint

-- Row-Level Security, siehe 0001. turned_app liest, legt an und löscht nur Links der eigenen Person. Ändern gibt es
-- nicht: Beim Speichern einer Notiz ersetzt der Server ihre Links (Ticket 100).
ALTER TABLE link ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE link FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON link TO turned_app;
--> statement-breakpoint
CREATE POLICY link_eigene ON link TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
