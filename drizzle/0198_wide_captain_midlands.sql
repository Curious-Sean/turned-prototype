CREATE TABLE "plan_erledigt" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"planung_thema_id" uuid NOT NULL,
	"datum" date NOT NULL,
	"minuten" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "plan_erledigt" ADD CONSTRAINT "plan_erledigt_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_erledigt" ADD CONSTRAINT "plan_erledigt_planung_fk" FOREIGN KEY ("planung_thema_id","person_id") REFERENCES "public"."planung_thema"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "plan_erledigt_person_idx" ON "plan_erledigt" USING btree ("person_id","datum");--> statement-breakpoint
-- Ticket 669: Von Hand ergänzt. Row-Level Security, siehe 0001. turned_app liest und legt nur eigene Zeilen an.
ALTER TABLE plan_erledigt ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE plan_erledigt FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON plan_erledigt TO turned_app;
--> statement-breakpoint
CREATE POLICY plan_erledigt_eigene ON plan_erledigt TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint
-- Geplante Minuten eines Termins, leer ohne Uhrzeit. Ohne Ende dauert er eine Stunde, 23:59 ist das Ende des Tages.
CREATE FUNCTION termin_minuten(t termin) RETURNS integer
  LANGUAGE sql STABLE SET search_path = public, pg_temp
  AS $$
  SELECT CASE
    WHEN t.uhrzeit IS NULL THEN NULL
    WHEN t.ende_uhrzeit IS NULL THEN 60
    ELSE least(1440, greatest(0, extract(epoch FROM (coalesce(t.ende_datum, t.datum) + t.ende_uhrzeit) - (t.datum + t.uhrzeit)) / 60
      + CASE WHEN t.ende_uhrzeit = '23:59' THEN 1 ELSE 0 END))::integer
  END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION termin_minuten(termin) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION termin_minuten(termin) TO turned_app;
--> statement-breakpoint
-- Wie in 0197, dazu die abgehakten Lerntermine: `geplant` enthält sie, `erledigt` nennt ihren Anteil.
DROP FUNCTION plantage(text, text, date, date);
--> statement-breakpoint
CREATE FUNCTION plantage(person text, zeitzone text, von date, bis date)
  RETURNS TABLE (tag date, thema_id uuid, geplant integer, erledigt integer, gelernt integer)
  LANGUAGE sql STABLE SET search_path = public, pg_temp
  AS $$
  WITH plan AS (
    SELECT l.tag, p.thema_id, sum(l.minuten)::integer AS geplant, coalesce(sum(l.minuten) FILTER (WHERE l.erledigt), 0)::integer AS erledigt
    FROM (
      SELECT t.datum AS tag, t.planung_thema_id, termin_minuten(t) AS minuten, false AS erledigt
      FROM termin t
      WHERE t.person_id = $1 AND t.datum BETWEEN $3 AND $4
        AND t.art = 'lerntermin' AND t.uhrzeit IS NOT NULL AND t.geloescht_mit IS NULL
      UNION ALL
      SELECT e.datum, e.planung_thema_id, e.minuten, true
      FROM plan_erledigt e
      WHERE e.person_id = $1 AND e.datum BETWEEN $3 AND $4
    ) l
    JOIN planung_thema p ON p.id = l.planung_thema_id AND p.geloescht_am IS NULL
    JOIN thema x ON x.id = p.thema_id AND x.geloescht_am IS NULL
    GROUP BY 1, 2
  )
  SELECT plan.tag, plan.thema_id, plan.geplant, plan.erledigt,
    (SELECT count(*)::integer FROM aktivitaet a LEFT JOIN session s ON s.id = a.session_id
     WHERE a.person_id = $1 AND a.lernen AND coalesce(a.thema_id, s.thema_id) = plan.thema_id
       AND a.minute >= plan.tag::timestamp AT TIME ZONE $2 AND a.minute < (plan.tag + 1)::timestamp AT TIME ZONE $2)
  FROM plan WHERE plan.geplant > 0
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION plantage(text, text, date, date) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION plantage(text, text, date, date) TO turned_app;
