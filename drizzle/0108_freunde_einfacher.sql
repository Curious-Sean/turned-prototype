-- Ticket 182: Freunde sehen alle Zahlen der Karte "Freunde" im Mockup, nie Inhalte (04-oberflaeche.md, "Freunde";
-- 05-transparenz-datenschutz.md, "Sichtbarkeit"; entschieden am 14.12.2026 vom Gründer). Ersetzt `freunde_zahlen` aus
-- Migration 0074: Die XP von heute zählen mit, und "XP anzeigen" wirkt nur auf die eigene Anzeige.
-- Es gelten die Regeln aus 0074: Person aus der Sitzung, fester search_path, nur turned_app führt aus.
DROP FUNCTION freunde_zahlen(text);
--> statement-breakpoint

-- Zahlen der Freunde: Benutzername, Tage mit Lernminute als JJJJ-MM-TT (für die Streak) und XP je Tag der letzten 14 Tage
-- samt heute, ältester zuerst, und ob das Lernzeitziel erreicht ist, gerechnet wie im eigenen Profil: aktive Minuten heute
-- beim Ziel pro Tag, seit Montag 00:00 beim Ziel pro Woche. Das Ziel selbst fehlt, ebenso jeder Inhalt.
CREATE FUNCTION freunde_zahlen(zeitzone text)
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
--> statement-breakpoint

-- Wen die anfragende Person blockiert hat, nach Benutzername. Die blockierte Person sieht den Eintrag nicht.
CREATE FUNCTION freunde_blockierte() RETURNS SETOF text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  SELECT p.username FROM freundschaft f
  JOIN person p ON p.id = CASE WHEN f.person_id = freunde_ich() THEN f.freund_id ELSE f.person_id END
  WHERE f.status = 'blockiert' AND f.blockiert_von = freunde_ich()
  ORDER BY p.username
$$;
--> statement-breakpoint

-- Blockieren zurücknehmen, nur durch die Person, die blockiert hat. Die Zeile fällt weg, damit wird keine Freundschaft
-- daraus; die beiden verbindet erst eine neue Einladung.
CREATE FUNCTION freunde_entblocken(benutzername text) RETURNS boolean
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  WITH weg AS (
    DELETE FROM freundschaft f USING person p
    WHERE p.username = freunde_entblocken.benutzername AND f.status = 'blockiert' AND f.blockiert_von = freunde_ich()
      AND p.id = CASE WHEN f.person_id = freunde_ich() THEN f.freund_id ELSE f.person_id END
    RETURNING 1)
  SELECT EXISTS (SELECT 1 FROM weg)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION freunde_blockierte(), freunde_entblocken(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION freunde_blockierte(), freunde_entblocken(text) TO turned_app;
