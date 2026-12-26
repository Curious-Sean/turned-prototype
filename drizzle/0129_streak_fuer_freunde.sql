-- Ticket 277: "Streak anzeigen" gilt nur für die eigenen Ansichten der Person. Freunde sehen den Streak weiter, darum
-- gibt freunde_zahlen die Lerntage wieder immer heraus (entschieden am 20.12.2026 vom Gründer, nimmt 0124 darin zurück).
CREATE OR REPLACE FUNCTION freunde_zahlen(zeitzone text)
  RETURNS TABLE (benutzername text, lerntage text[], xp_tage integer[], ziel_erreicht boolean)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  SELECT p.username,
    ARRAY(SELECT DISTINCT to_char(a.minute AT TIME ZONE zeitzone, 'YYYY-MM-DD') FROM aktivitaet a
          WHERE a.person_id = p.id AND a.lernen ORDER BY 1),
    ARRAY(
      SELECT coalesce(sum(v.xp), 0)::integer
      FROM generate_series((now() AT TIME ZONE zeitzone)::date - 13, (now() AT TIME ZONE zeitzone)::date, interval '1 day') AS g(tag)
      LEFT JOIN versuch v ON v.person_id = p.id AND v.xp IS NOT NULL AND v.beantwortet_am IS NOT NULL
        AND (v.beantwortet_am AT TIME ZONE zeitzone)::date = g.tag::date
      GROUP BY g.tag ORDER BY g.tag),
    (SELECT count(*) FROM aktivitaet a WHERE a.person_id = p.id
       AND a.minute >= (CASE WHEN p.lernzeitziel_art = 'tag' THEN date_trunc('day', now() AT TIME ZONE zeitzone)
                             ELSE date_trunc('week', now() AT TIME ZONE zeitzone) END) AT TIME ZONE zeitzone)
      >= p.lernzeitziel_minuten
  FROM person p
  WHERE p.id IN (SELECT freunde_ids())
  ORDER BY p.username
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION freunde_zahlen(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION freunde_zahlen(text) TO turned_app;
