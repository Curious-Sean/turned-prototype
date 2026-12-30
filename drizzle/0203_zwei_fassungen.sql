ALTER TABLE "leserwahl" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "leserwahl" CASCADE;--> statement-breakpoint
ALTER TABLE "person" ALTER COLUMN "mistral_ocr" SET DEFAULT false;--> statement-breakpoint
-- Ticket 693: Der Schalter heisst neu "Mistral liest Bildseiten" und schickt alle Bildseiten an Mistral, nicht nur die,
-- die ein Entscheidungsmodell auswählte. Darum beginnt er bei jeder Person aus.
UPDATE "person" SET "mistral_ocr" = false;
--> statement-breakpoint
-- Ticket 693: Es gibt keine Rolle Administrator mehr. Jedes Konto schaltet Claude Code für sich ein, der Server lässt es
-- nur zu, wenn Turned auf dem eigenen Computer läuft. Ersetzt die Regel aus 0201.
DROP POLICY claude_code_zugang_eigene ON claude_code_zugang;
--> statement-breakpoint
CREATE POLICY claude_code_zugang_eigene ON claude_code_zugang TO turned_app
  USING (person_id = aktuelle_person())
  WITH CHECK (person_id = aktuelle_person());
