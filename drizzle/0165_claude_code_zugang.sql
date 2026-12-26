CREATE TABLE "claude_code_zugang" (
	"person_id" text PRIMARY KEY NOT NULL,
	"modell_gut" text NOT NULL,
	"modell_guenstig" text NOT NULL,
	"geaendert_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "claude_code_zugang" ADD CONSTRAINT "claude_code_zugang_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
-- Ticket 466, ADR 0012: Über Claude Code nennt niemand einen Preis, das Abo rechnet nicht nach Tokens ab.
ALTER TABLE tokenverbrauch DROP CONSTRAINT tokenverbrauch_kosten_im_modus_turned;
--> statement-breakpoint
ALTER TABLE tokenverbrauch ADD CONSTRAINT tokenverbrauch_kosten_im_modus_turned
  CHECK (modus <> 'turned' OR kosten_dollar IS NOT NULL);
--> statement-breakpoint
-- Row-Level Security wie bei eigener_schluessel (0076). Einschalten nur mit der Rolle Administrator: Der Zugang verbraucht
-- das Abo dessen, der turned betreibt. Lesen und Ausschalten geht auch ohne die Rolle.
ALTER TABLE claude_code_zugang ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE claude_code_zugang FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON claude_code_zugang TO turned_app;
--> statement-breakpoint
CREATE POLICY claude_code_zugang_eigene ON claude_code_zugang TO turned_app
  USING (person_id = aktuelle_person())
  WITH CHECK (person_id = aktuelle_person() AND EXISTS (SELECT 1 FROM person WHERE id = aktuelle_person() AND administrator));
