CREATE TABLE "e_learning" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"titel" text NOT NULL,
	"token_hash" text NOT NULL,
	"passwort_hash" text,
	"mit_turny" boolean NOT NULL,
	"rechte_bestaetigt_am" timestamp with time zone,
	"fassung" jsonb NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "e_learning_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "thema" ADD COLUMN "e_learning" jsonb;--> statement-breakpoint
ALTER TABLE "e_learning" ADD CONSTRAINT "e_learning_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "e_learning_person_id_idx" ON "e_learning" USING btree ("person_id");--> statement-breakpoint
-- Ticket 42: Row-Level Security für e_learning. Die erstellende Person liest, legt an und löscht ihre Zeilen, ändern kann
-- niemand: Eine Fassung bleibt eingefroren. Wer den Link kennt, liest die eine Zeile, deren Token-Hash der Server in der
-- Transaktion als turned.e_learning setzt, und kopiert sie in sein Konto. Ohne angemeldete Person sieht niemand etwas.
ALTER TABLE e_learning ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE e_learning FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON e_learning TO turned_app;
--> statement-breakpoint
CREATE POLICY e_learning_eigene ON e_learning TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint
CREATE POLICY e_learning_mit_link ON e_learning FOR SELECT TO turned_app
  USING (aktuelle_person() IS NOT NULL AND token_hash = nullif(current_setting('turned.e_learning', true), ''));
