-- Ticket 316, entschieden am 21.12.2026 vom Gründer: Das Feedback-Fenster nennt, wer Meldungen liest, mit Benutzernamen.
-- Die Person sieht unter Row-Level Security nur ihre eigene Zeile, darum liest diese Funktion nur die Benutzernamen der
-- Administratoren und sonst nichts.
CREATE FUNCTION meldung_leser() RETURNS SETOF text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  SELECT p.username FROM person p WHERE p.administrator ORDER BY p.username
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION meldung_leser() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION meldung_leser() TO turned_app;
