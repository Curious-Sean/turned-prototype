-- Ticket 684: In der Desktop-App darf jedes Konto Claude Code einschalten. Die Datenbank weiss nicht, ob sie zur
-- Desktop-App gehört. Darum setzt der Server dort beim Einschalten 'turned.claude_code_jedes_konto' für die eine
-- Transaktion. Ohne diese Einstellung gilt weiter: Einschalten nur mit der Rolle Administrator (0165).
DROP POLICY claude_code_zugang_eigene ON claude_code_zugang;
--> statement-breakpoint
CREATE POLICY claude_code_zugang_eigene ON claude_code_zugang TO turned_app
  USING (person_id = aktuelle_person())
  WITH CHECK (person_id = aktuelle_person() AND (
    current_setting('turned.claude_code_jedes_konto', true) = 'ja'
    OR EXISTS (SELECT 1 FROM person WHERE id = aktuelle_person() AND administrator)
  ));
