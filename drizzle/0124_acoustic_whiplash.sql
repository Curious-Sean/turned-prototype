ALTER TABLE "person" ADD COLUMN "streak_anzeigen" boolean DEFAULT true NOT NULL;--> statement-breakpoint
-- Ticket 269: "Streak anzeigen" aus heisst, auch Freunde sehen den Streak nicht. Darum gibt freunde_zahlen dann keine Lerntage heraus.
GRANT UPDATE (streak_anzeigen) ON person TO turned_app;--> statement-breakpoint
DROP FUNCTION freunde_zahlen(text);
--> statement-breakpoint
CREATE FUNCTION freunde_zahlen(zeitzone text)
  RETURNS TABLE (benutzername text, lerntage text[], xp_tage integer[], ziel_erreicht boolean)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  SELECT p.username,
    CASE WHEN p.streak_anzeigen THEN ARRAY(SELECT DISTINCT to_char(a.minute AT TIME ZONE zeitzone, 'YYYY-MM-DD') FROM aktivitaet a
          WHERE a.person_id = p.id AND a.lernen ORDER BY 1) END,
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
