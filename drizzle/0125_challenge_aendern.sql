-- Ticket 273: Wer eine Challenge angelegt hat, ändert Name, XP-Ziel und letzten Tag, solange keine andere Person
-- beigetreten ist (04-oberflaeche.md, "Challenge"; entschieden am 20.12.2026 vom Gründer). Es gelten die Regeln aus 0074.

-- `neues_ziel` gilt für die Art "xp", `neuer_name` für "lernziele", das jeweils andere ist leer. Ergebnis: 'geaendert',
-- 'nicht_gefunden' (keine eigene Challenge), 'schon_beigetreten', 'ungueltig' (falsche Art oder Ende vor heute).
CREATE FUNCTION challenge_aendern(challenge uuid, neues_ziel integer, neuer_name text, neues_ende date, zeitzone text) RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
DECLARE
  ich text := freunde_ich();
  alt record;
BEGIN
  -- Sperrt die Challenge gegen neue Einladungen und danach die Teilnahmen gegen einen Beitritt im selben Moment: Entweder
  -- ist er schon gespeichert und diese Änderung sieht ihn, oder er wartet, bis sie gespeichert ist.
  SELECT c.art, c.name INTO alt FROM public.challenge c WHERE c.id = challenge_aendern.challenge AND c.person_id = ich FOR UPDATE;
  IF NOT FOUND THEN RETURN 'nicht_gefunden'; END IF;
  PERFORM 1 FROM challenge_teilnahme t WHERE t.challenge_id = challenge_aendern.challenge FOR UPDATE;
  IF EXISTS (SELECT 1 FROM challenge_teilnahme t
             WHERE t.challenge_id = challenge_aendern.challenge AND t.beigetreten AND t.person_id <> ich) THEN
    RETURN 'schon_beigetreten';
  END IF;
  IF neues_ende < (now() AT TIME ZONE zeitzone)::date
     OR (alt.art = 'xp') <> (neues_ziel IS NOT NULL) OR (alt.art = 'lernziele') <> (neuer_name IS NOT NULL) THEN
    RETURN 'ungueltig';
  END IF;
  UPDATE public.challenge c SET ziel_xp = neues_ziel, name = coalesce(neuer_name, c.name), ende = neues_ende
  WHERE c.id = challenge_aendern.challenge;
  -- Das eigene Thema der Lernziel-Challenge heisst wie sie. Hat die Person es umbenannt, bleibt ihr Name.
  UPDATE thema th SET name = neuer_name
  FROM challenge_teilnahme t
  WHERE alt.art = 'lernziele' AND t.challenge_id = challenge_aendern.challenge AND t.person_id = ich
    AND th.id = t.thema_id AND th.person_id = ich AND th.name = alt.name;
  RETURN 'geaendert';
END $$;
--> statement-breakpoint

-- Ersetzt die Fassung aus 0114, gleiche Sichtbarkeit. Neu: `aenderbar`. Auch eine beigetretene Person, die wegen einer
-- Blockierung nicht in der Liste steht, sperrt das Ändern.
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
        WHERE l.challenge_lernziel_id = cl.id AND l.person_id = t.person_id AND l.stand = 'unaided')) END
  FROM challenge_teilnahme meine
  JOIN challenge c ON c.id = meine.challenge_id
  JOIN challenge_teilnahme t ON t.challenge_id = c.id
  JOIN person p ON p.id = t.person_id
  WHERE meine.person_id = freunde_ich()
    AND (t.person_id = freunde_ich() OR (t.beigetreten AND NOT freunde_blockiert(t.person_id, freunde_ich())))
  ORDER BY c.ende, c.id, p.username
$$;
--> statement-breakpoint

REVOKE ALL ON FUNCTION challenge_aendern(uuid, integer, text, date, text), challenge_liste(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION challenge_aendern(uuid, integer, text, date, text), challenge_liste(text) TO turned_app;
