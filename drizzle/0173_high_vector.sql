CREATE TABLE "e_learning_kopie" (
	"thema_id" uuid PRIMARY KEY NOT NULL,
	"person_id" text NOT NULL,
	"token_hash" text NOT NULL,
	"fassung_nr" integer NOT NULL,
	"inhalte" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "e_learning" ADD COLUMN "fassung_nr" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "e_learning" ADD COLUMN "auswahl" jsonb;--> statement-breakpoint
ALTER TABLE "e_learning_kopie" ADD CONSTRAINT "e_learning_kopie_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "e_learning_kopie" ADD CONSTRAINT "e_learning_kopie_thema_fk" FOREIGN KEY ("thema_id","person_id") REFERENCES "public"."thema"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "e_learning_kopie_person_id_idx" ON "e_learning_kopie" USING btree ("person_id");--> statement-breakpoint
-- Ticket 155: Die erstellende Person speichert eine neue Fassung unter demselben Link. Token, Passwort und Besitzer bleiben.
-- Ändern kann sie nur eigene Zeilen: Die Regel e_learning_mit_link gilt allein fürs Lesen.
GRANT UPDATE (titel, fassung, fassung_nr, auswahl, rechte_bestaetigt_am) ON e_learning TO turned_app;
--> statement-breakpoint
-- Herkunft einer Kopie, nur für die lernende Person sichtbar. Die erstellende Person erfährt nicht, wer geöffnet hat.
ALTER TABLE e_learning_kopie ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE e_learning_kopie FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON e_learning_kopie TO turned_app;
--> statement-breakpoint
CREATE POLICY e_learning_kopie_eigene ON e_learning_kopie TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
