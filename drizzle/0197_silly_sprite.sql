ALTER TABLE "person" ALTER COLUMN "lernzeitziel_minuten" SET DEFAULT 15;--> statement-breakpoint
ALTER TABLE "aktivitaet" ADD COLUMN "thema_id" uuid;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "ziel_wahl" text;--> statement-breakpoint
ALTER TABLE "planung" ADD COLUMN "offen_ab" date;--> statement-breakpoint
-- Ticket 661: Von Hand ergänzt.
GRANT UPDATE (thema_id) ON aktivitaet TO turned_app;
--> statement-breakpoint
GRANT UPDATE (ziel_wahl) ON person TO turned_app;
--> statement-breakpoint
GRANT UPDATE (offen_ab) ON planung TO turned_app;
--> statement-breakpoint
-- Für bestehende Pläne zählt nicht gelernte Zeit erst ab heute: Bisher speicherte das Wiederholen kein Thema.
UPDATE planung SET offen_ab = CURRENT_DATE;
--> statement-breakpoint
-- Je Tag und geplantem Thema: geplante Minuten aus den Lernterminen der Planung und gelernte Minuten in diesem Thema.
-- Ohne SECURITY DEFINER: Die App sieht nur Zeilen der eigenen Person. Die Bedingungen zum Papierkorb stehen auch hier,
-- weil freunde_zahlen und die Desktop-App ohne Row-Level Security lesen. Ohne Ende dauert ein Termin eine Stunde, 23:59
-- ist das Ende des Tages.
CREATE FUNCTION plantage(person text, zeitzone text, von date, bis date)
  RETURNS TABLE (tag date, thema_id uuid, geplant integer, gelernt integer)
  LANGUAGE sql STABLE SET search_path = public, pg_temp
  AS $$
  WITH plan AS (
    SELECT t.datum AS tag, t.thema_id, sum(CASE
        WHEN t.ende_uhrzeit IS NULL THEN 60
        ELSE least(1440, greatest(0, extract(epoch FROM (coalesce(t.ende_datum, t.datum) + t.ende_uhrzeit) - (t.datum + t.uhrzeit)) / 60
          + CASE WHEN t.ende_uhrzeit = '23:59' THEN 1 ELSE 0 END))
      END)::integer AS geplant
    FROM termin t
    JOIN planung_thema p ON p.id = t.planung_thema_id AND p.geloescht_am IS NULL
    JOIN thema x ON x.id = t.thema_id AND x.geloescht_am IS NULL
    WHERE t.person_id = $1 AND t.datum BETWEEN $3 AND $4
      AND t.art = 'lerntermin' AND t.uhrzeit IS NOT NULL AND t.geloescht_mit IS NULL
    GROUP BY 1, 2
  )
  SELECT plan.tag, plan.thema_id, plan.geplant,
    (SELECT count(*)::integer FROM aktivitaet a LEFT JOIN session s ON s.id = a.session_id
     WHERE a.person_id = $1 AND a.lernen AND coalesce(a.thema_id, s.thema_id) = plan.thema_id
       AND a.minute >= plan.tag::timestamp AT TIME ZONE $2 AND a.minute < (plan.tag + 1)::timestamp AT TIME ZONE $2)
  FROM plan WHERE plan.geplant > 0
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION plantage(text, text, date, date) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION plantage(text, text, date, date) TO turned_app;
--> statement-breakpoint
-- "Nur der Plan zählt": Freunde sehen, ob das Planungsziel von heute erreicht ist, an Tagen ohne Lerntermin nichts.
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
    CASE WHEN p.ziel_wahl = 'plan'
      THEN (SELECT bool_and(t.gelernt >= t.geplant)
            FROM plantage(p.id, zeitzone, (now() AT TIME ZONE zeitzone)::date, (now() AT TIME ZONE zeitzone)::date) t)
      ELSE (SELECT count(*) FROM aktivitaet a WHERE a.person_id = p.id
         AND a.minute >= (CASE WHEN p.lernzeitziel_art = 'tag' THEN date_trunc('day', now() AT TIME ZONE zeitzone)
                               ELSE date_trunc('week', now() AT TIME ZONE zeitzone) END) AT TIME ZONE zeitzone)
        >= p.lernzeitziel_minuten
    END
  FROM person p
  WHERE p.id IN (SELECT freunde_ids())
  ORDER BY p.username
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION freunde_zahlen(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION freunde_zahlen(text) TO turned_app;
