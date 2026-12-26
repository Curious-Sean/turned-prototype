ALTER TABLE "schritt_lernziel" ADD COLUMN "stelle" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "session" ADD COLUMN "plan_stand" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Ticket 223: Die Person zählt den Stand hoch, wenn sie den Plan von Hand ändert, und schneidet offene Stücke neu.
GRANT UPDATE (plan_stand) ON session TO turned_app;--> statement-breakpoint
GRANT UPDATE (gruppe_id) ON schritt TO turned_app;
--> statement-breakpoint
-- Ticket 223: Die Person nimmt ein Lernziel aus einer laufenden Session heraus. Erlaubt nur, wenn es in keinem Stück der
-- Session mehr steht, so bleiben erledigte Stücke, wie sie sind.
DROP POLICY session_lernziel_loeschen_nur_papierkorb ON session_lernziel;--> statement-breakpoint
CREATE POLICY session_lernziel_loeschen_nur_papierkorb ON session_lernziel AS RESTRICTIVE FOR DELETE TO turned_app
  USING (
    EXISTS (SELECT 1 FROM session x WHERE x.id = session_lernziel.session_id AND x.geloescht_am IS NOT NULL)
    OR (
      EXISTS (SELECT 1 FROM session x WHERE x.id = session_lernziel.session_id AND x.status = 'laeuft')
      AND NOT EXISTS (
        SELECT 1 FROM schritt_lernziel sl JOIN schritt s ON s.id = sl.schritt_id
        WHERE s.session_id = session_lernziel.session_id AND sl.lernziel_id = session_lernziel.lernziel_id
      )
    )
  );
