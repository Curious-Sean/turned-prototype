-- Ticket 271: Ein gefestigtes Lernziel zählt in einer Lernziel-Challenge wie eines mit Stand "ohne Hilfe später".
-- Sonst gleich wie challenge_liste aus 0125.
DROP FUNCTION challenge_liste(text);
--> statement-breakpoint
CREATE FUNCTION challenge_liste(zeitzone text)
  RETURNS TABLE (id uuid, art text, ziel_xp integer, name text, beginn text, ende text, eigene boolean, aenderbar boolean, beigetreten boolean,
                 benutzername text, du boolean, xp integer, erreicht integer)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  SELECT c.id, c.art, c.ziel_xp, c.name, to_char(c.beginn, 'YYYY-MM-DD'), to_char(c.ende, 'YYYY-MM-DD'),
    c.person_id IS NOT DISTINCT FROM freunde_ich(),
    c.person_id IS NOT DISTINCT FROM freunde_ich() AND NOT EXISTS (SELECT 1 FROM challenge_teilnahme a
      WHERE a.challenge_id = c.id AND a.beigetreten AND a.person_id <> freunde_ich()),
    meine.beigetreten,
    p.username, t.person_id = freunde_ich(),
    CASE WHEN t.person_id = freunde_ich() OR (meine.beigetreten AND c.art = 'xp') THEN (
      SELECT coalesce(sum(v.xp), 0)::integer FROM versuch v
      WHERE v.person_id = t.person_id AND v.xp IS NOT NULL AND v.beantwortet_am IS NOT NULL
        AND (v.beantwortet_am AT TIME ZONE zeitzone)::date BETWEEN c.beginn AND c.ende) END,
    CASE WHEN c.art = 'lernziele' AND (meine.beigetreten OR t.person_id = freunde_ich()) THEN (
      SELECT count(*)::integer FROM challenge_lernziel cl
      WHERE cl.challenge_id = c.id AND EXISTS (SELECT 1 FROM lernziel l
        WHERE l.challenge_lernziel_id = cl.id AND l.person_id = t.person_id AND l.stand IN ('unaided', 'retained'))) END
  FROM challenge_teilnahme meine
  JOIN challenge c ON c.id = meine.challenge_id
  JOIN challenge_teilnahme t ON t.challenge_id = c.id
  JOIN person p ON p.id = t.person_id
  WHERE meine.person_id = freunde_ich()
    AND (t.person_id = freunde_ich() OR (t.beigetreten AND NOT freunde_blockiert(t.person_id, freunde_ich())))
  ORDER BY c.ende, c.id, p.username
$$;
--> statement-breakpoint

REVOKE ALL ON FUNCTION challenge_liste(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION challenge_liste(text) TO turned_app;
