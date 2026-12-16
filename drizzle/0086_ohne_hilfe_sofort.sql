-- Ticket 84: "Ohne Hilfe" teilt sich in "ohne Hilfe sofort" (unaided_now) und "ohne Hilfe später" (unaided),
-- 03-lernablauf.md, "Ohne Hilfe sofort oder später". Die Spalten `stand` sind Text, der neue Wert braucht keine
-- Änderung am Schema. Diese Migration leitet bestehende Zeilen mit "unaided" neu ab. Was sich nicht ableiten lässt,
-- bleibt "unaided". Das XP der Versuche bleibt, wie es vergeben wurde.

-- Versuche: ohne Hilfe sofort, wenn die Kette mit einer Lernzielfrage begann und Turny vorher im selben Schritt erklärt
-- hat (eine Nachricht von Turny mit der Art "erklaerung"), ohne "Kann ich schon" zwischen Erklärung und Frage.
UPDATE versuch v
SET stand_danach = 'unaided_now'
FROM versuch w
WHERE v.stand_danach = 'unaided'
  AND w.id = COALESCE(v.ursprung_id, v.id)
  AND w.art = 'lernzielfrage'
  AND EXISTS (
    SELECT 1 FROM nachricht e
    WHERE e.schritt_id = w.schritt_id AND e.rolle = 'turny' AND e.art = 'erklaerung' AND e.zeitpunkt < w.gestellt_am
      AND NOT EXISTS (
        SELECT 1 FROM ueberspringen u JOIN nachricht n ON n.id = u.nachricht_id
        WHERE n.schritt_id = w.schritt_id AND 'kann_ich_schon' = ANY (u.gruende)
          AND n.zeitpunkt > e.zeitpunkt AND n.zeitpunkt < w.gestellt_am
      )
  );
--> statement-breakpoint

-- Lernziele: ohne Hilfe sofort, wenn ihr letzter bewerteter Versuch es ist. Ausnahmen, die "unaided" lassen: Der letzte
-- andere Versuch davor war ohne Hilfe später, denn sofort senkt später nie. Oder eine bewertete Nacherzählung der
-- Person kam danach, sie kann den Stand gesetzt haben. Bei "selbst" gilt das für den Stand vor dem Haken.
UPDATE lernziel l
SET stand = CASE WHEN l.stand = 'unaided' THEN 'unaided_now' ELSE l.stand END,
    stand_vor_selbst = CASE WHEN l.stand = 'selbst' THEN 'unaided_now' ELSE l.stand_vor_selbst END
WHERE (l.stand = 'unaided' OR (l.stand = 'selbst' AND l.stand_vor_selbst = 'unaided'))
  AND (
    SELECT v.stand_danach FROM versuch v
    WHERE v.lernziel_id = l.id AND v.stand_danach IS NOT NULL AND v.beantwortet_am IS NOT NULL
    ORDER BY v.beantwortet_am DESC, v.gestellt_am DESC
    LIMIT 1
  ) = 'unaided_now'
  AND COALESCE((
    SELECT v.stand_danach FROM versuch v
    WHERE v.lernziel_id = l.id AND v.stand_danach IS NOT NULL AND v.stand_danach <> 'unaided_now' AND v.beantwortet_am IS NOT NULL
    ORDER BY v.beantwortet_am DESC, v.gestellt_am DESC
    LIMIT 1
  ), '') <> 'unaided'
  AND NOT EXISTS (
    SELECT 1 FROM nacherzaehlung n
    WHERE n.person_id = l.person_id AND n.bewertung IS NOT NULL
      AND n.zeitpunkt > COALESCE((
        SELECT max(v.beantwortet_am) FROM versuch v
        WHERE v.lernziel_id = l.id AND v.stand_danach IS NOT NULL AND v.stand_danach <> 'unaided_now'
      ), '-infinity'::timestamptz)
  );
--> statement-breakpoint

-- Konzepte: wie Lernziele, über die Versuche mit einem Bewertungspunkt des Konzepts. Eine Nacherzählung setzt keinen
-- Stand an Konzepten.
UPDATE konzept k
SET stand = 'unaided_now'
WHERE k.stand = 'unaided'
  AND (
    SELECT v.stand_danach FROM versuch v
    WHERE v.id IN (SELECT p.versuch_id FROM bewertungspunkt p WHERE p.konzept_id = k.id)
      AND v.stand_danach IS NOT NULL AND v.beantwortet_am IS NOT NULL
    ORDER BY v.beantwortet_am DESC, v.gestellt_am DESC
    LIMIT 1
  ) = 'unaided_now'
  AND COALESCE((
    SELECT v.stand_danach FROM versuch v
    WHERE v.id IN (SELECT p.versuch_id FROM bewertungspunkt p WHERE p.konzept_id = k.id)
      AND v.stand_danach IS NOT NULL AND v.stand_danach <> 'unaided_now' AND v.beantwortet_am IS NOT NULL
    ORDER BY v.beantwortet_am DESC, v.gestellt_am DESC
    LIMIT 1
  ), '') <> 'unaided';
