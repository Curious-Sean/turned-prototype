-- Ticket 367, entschieden am 22.12.2026 vom Gründer: Der Administrator löscht eine Meldung, der Anhang geht mit
-- (Fremdschlüssel mit ON DELETE CASCADE). Dazu löscht der Server Anhänge 90 Tage nach der Meldung von selbst.
GRANT DELETE ON meldung TO turned_app;
--> statement-breakpoint
CREATE POLICY meldung_loeschen ON meldung FOR DELETE TO turned_app
  USING (EXISTS (SELECT 1 FROM person WHERE id = aktuelle_person() AND administrator));
--> statement-breakpoint
-- Das Aufräumen läuft ohne Person. Die Funktion löscht nur Anhänge, nie eine Meldung.
CREATE FUNCTION meldung_anhaenge_loeschen(grenze date) RETURNS integer
  LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  WITH weg AS (
    DELETE FROM meldung_anhang a USING meldung m WHERE m.id = a.meldung_id AND m.tag <= grenze RETURNING 1
  ) SELECT count(*)::integer FROM weg
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION meldung_anhaenge_loeschen(date) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION meldung_anhaenge_loeschen(date) TO turned_app;
