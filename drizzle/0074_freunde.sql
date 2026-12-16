CREATE TABLE "challenge" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text,
	"art" text NOT NULL,
	"ziel_xp" integer NOT NULL,
	"beginn" date NOT NULL,
	"ende" date NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "challenge_zeitraum" CHECK ("challenge"."beginn" <= "challenge"."ende")
);
--> statement-breakpoint
CREATE TABLE "challenge_teilnahme" (
	"challenge_id" uuid NOT NULL,
	"person_id" text NOT NULL,
	"beigetreten" boolean DEFAULT false NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "challenge_teilnahme_challenge_id_person_id_pk" PRIMARY KEY("challenge_id","person_id")
);
--> statement-breakpoint
CREATE TABLE "freundschaft" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"freund_id" text,
	"status" text NOT NULL,
	"blockiert_von" text,
	"token_hash" text,
	"gueltig_bis" timestamp with time zone,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "freundschaft_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "freundschaft_einladung" CHECK (("freundschaft"."status" = 'eingeladen') = ("freundschaft"."freund_id" IS NULL)),
	CONSTRAINT "freundschaft_blockiert" CHECK (("freundschaft"."status" = 'blockiert') = ("freundschaft"."blockiert_von" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "challenge" ADD CONSTRAINT "challenge_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "challenge_teilnahme" ADD CONSTRAINT "challenge_teilnahme_challenge_id_challenge_id_fk" FOREIGN KEY ("challenge_id") REFERENCES "public"."challenge"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "challenge_teilnahme" ADD CONSTRAINT "challenge_teilnahme_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "freundschaft" ADD CONSTRAINT "freundschaft_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "freundschaft" ADD CONSTRAINT "freundschaft_freund_id_person_id_fk" FOREIGN KEY ("freund_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "freundschaft" ADD CONSTRAINT "freundschaft_blockiert_von_person_id_fk" FOREIGN KEY ("blockiert_von") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "challenge_person_id_idx" ON "challenge" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "challenge_teilnahme_person_id_idx" ON "challenge_teilnahme" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "freundschaft_person_id_idx" ON "freundschaft" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "freundschaft_freund_id_idx" ON "freundschaft" USING btree ("freund_id");--> statement-breakpoint
CREATE UNIQUE INDEX "freundschaft_paar" ON "freundschaft" USING btree (least("person_id", "freund_id"),greatest("person_id", "freund_id")) WHERE "freundschaft"."freund_id" IS NOT NULL;--> statement-breakpoint

-- Ticket 39: Freunde und Challenge (04-oberflaeche.md, "Freunde" und "Challenge"; 05-transparenz-datenschutz.md,
-- "Sichtbarkeit"). Von Hand ergänzt.
--
-- Freunde und Teilnehmende sehen Zahlen anderer Personen. Row-Level Security lässt turned_app aber nur Zeilen der eigenen
-- Person sehen, und das bleibt so. Darum liest und schreibt turned_app die drei Tabellen nie direkt, sondern nur über die
-- Funktionen unten (KI-Entscheid F7, Ticket 39). Sie laufen mit den Rechten ihres Eigentümers, des Superusers, der die
-- Migrationen einspielt, und gehen darum an der Row-Level Security vorbei. Dafür gilt in jeder:
-- - Die anfragende Person kommt aus der Sitzung (`aktuelle_person()`), nie aus einem Parameter.
-- - Fester search_path, damit kein fremdes Objekt gleichen Namens greift.
-- - Nur turned_app darf sie ausführen.
-- - Sie geben nur feste Spalten zurück: Benutzername, Streak-Tage und XP-Zahlen, nie Inhalte.
-- Ohne Rechte von turned_app auf die Tabellen fehlen sie auch in "Daten herunterladen" (keine Freunde im Export).
ALTER TABLE freundschaft ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE freundschaft FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE challenge ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE challenge FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE challenge_teilnahme ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE challenge_teilnahme FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- Die anfragende Person. Ohne Person bricht jede Funktion ab.
CREATE FUNCTION freunde_ich() RETURNS text
  LANGUAGE plpgsql STABLE SET search_path = public, pg_temp
  AS $$
DECLARE ich text := aktuelle_person();
BEGIN
  IF ich IS NULL THEN RAISE EXCEPTION 'Keine Person in der Sitzung'; END IF;
  RETURN ich;
END $$;
--> statement-breakpoint

-- Sind zwei Personen gegeneinander blockiert, gleich wer blockiert hat?
CREATE FUNCTION freunde_blockiert(a text, b text) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  SELECT EXISTS (SELECT 1 FROM freundschaft f WHERE f.status = 'blockiert'
    AND ((f.person_id = a AND f.freund_id = b) OR (f.person_id = b AND f.freund_id = a)))
$$;
--> statement-breakpoint

-- Bestätigte Freunde der anfragenden Person, ohne Blockierte.
CREATE FUNCTION freunde_ids() RETURNS SETOF text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  SELECT CASE WHEN f.person_id = freunde_ich() THEN f.freund_id ELSE f.person_id END
  FROM freundschaft f
  WHERE f.status = 'bestaetigt' AND (f.person_id = freunde_ich() OR f.freund_id = freunde_ich())
$$;
--> statement-breakpoint

-- Eine Einladung: gilt 7 Tage, einmal. Gespeichert ist nur der Hash des Links.
CREATE FUNCTION freunde_einladung_anlegen(token_hash text) RETURNS TABLE (id uuid, gueltig_bis timestamptz)
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  INSERT INTO freundschaft (person_id, status, token_hash, gueltig_bis)
  VALUES (freunde_ich(), 'eingeladen', freunde_einladung_anlegen.token_hash, now() + interval '7 days')
  RETURNING freundschaft.id, freundschaft.gueltig_bis
$$;
--> statement-breakpoint

CREATE FUNCTION freunde_einladungen_offen() RETURNS TABLE (id uuid, gueltig_bis timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  SELECT f.id, f.gueltig_bis FROM freundschaft f
  WHERE f.person_id = freunde_ich() AND f.status = 'eingeladen' AND f.gueltig_bis > now()
  ORDER BY f.angelegt_am, f.id
$$;
--> statement-breakpoint

CREATE FUNCTION freunde_einladung_widerrufen(einladung uuid) RETURNS boolean
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  WITH weg AS (
    DELETE FROM freundschaft f WHERE f.id = einladung AND f.person_id = freunde_ich() AND f.status = 'eingeladen'
    RETURNING 1)
  SELECT EXISTS (SELECT 1 FROM weg)
$$;
--> statement-breakpoint

-- Vor dem Bestätigen: nur der Benutzername der einladenden Person. Leer, wenn der Link nicht gilt oder die beiden
-- gegeneinander blockiert sind.
CREATE FUNCTION freunde_einladung_vorschau(token_hash text) RETURNS text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  SELECT p.username FROM freundschaft f JOIN person p ON p.id = f.person_id
  WHERE f.token_hash = freunde_einladung_vorschau.token_hash AND f.status = 'eingeladen' AND f.gueltig_bis > now()
    AND NOT freunde_blockiert(f.person_id, freunde_ich())
$$;
--> statement-breakpoint

-- Bestätigen. Ergebnis: 'bestaetigt', 'ungueltig' (kein gültiger Link oder gegeneinander blockiert), 'eigene' (eigener
-- Link), 'verbunden' (schon Freunde; der Link bleibt dann offen).
CREATE FUNCTION freunde_einladung_annehmen(token_hash text) RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
DECLARE
  ich text := freunde_ich();
  einladung freundschaft%ROWTYPE;
BEGIN
  SELECT * INTO einladung FROM freundschaft f
  WHERE f.token_hash = freunde_einladung_annehmen.token_hash AND f.status = 'eingeladen' AND f.gueltig_bis > now()
  FOR UPDATE;
  IF NOT FOUND THEN RETURN 'ungueltig'; END IF;
  IF einladung.person_id = ich THEN RETURN 'eigene'; END IF;
  -- Wer blockiert ist, erfährt das nicht: Der Link gilt für ihn einfach nicht.
  IF freunde_blockiert(einladung.person_id, ich) THEN RETURN 'ungueltig'; END IF;
  IF EXISTS (SELECT 1 FROM freundschaft f WHERE f.freund_id IS NOT NULL
      AND least(f.person_id, f.freund_id) = least(einladung.person_id, ich)
      AND greatest(f.person_id, f.freund_id) = greatest(einladung.person_id, ich)) THEN
    RETURN 'verbunden';
  END IF;
  UPDATE freundschaft SET freund_id = ich, status = 'bestaetigt', token_hash = NULL, gueltig_bis = NULL
  WHERE id = einladung.id;
  RETURN 'bestaetigt';
END $$;
--> statement-breakpoint

-- "Blockieren": beendet die Freundschaft, danach sehen beide nirgends Daten voneinander. Geht bei Freunden und bei
-- Personen aus einer gemeinsamen Challenge, sonst nicht, damit niemand über Benutzernamen herausfindet, wer ein Konto hat.
-- Offene Einladungen der anderen Person in eigene Challenges fallen weg.
CREATE FUNCTION freunde_blockieren(benutzername text) RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
DECLARE
  ich text := freunde_ich();
  andere text;
BEGIN
  SELECT p.id INTO andere FROM person p WHERE p.username = freunde_blockieren.benutzername;
  IF andere IS NULL OR andere = ich THEN RETURN false; END IF;
  IF NOT EXISTS (SELECT 1 FROM freundschaft f WHERE f.freund_id IS NOT NULL
        AND least(f.person_id, f.freund_id) = least(ich, andere) AND greatest(f.person_id, f.freund_id) = greatest(ich, andere))
     AND NOT EXISTS (SELECT 1 FROM challenge_teilnahme t1 JOIN challenge_teilnahme t2 USING (challenge_id)
        WHERE t1.person_id = ich AND t2.person_id = andere) THEN
    RETURN false;
  END IF;
  INSERT INTO freundschaft (person_id, freund_id, status, blockiert_von) VALUES (ich, andere, 'blockiert', ich)
  ON CONFLICT ((least(person_id, freund_id)), (greatest(person_id, freund_id))) WHERE freund_id IS NOT NULL
  DO UPDATE SET status = 'blockiert', blockiert_von = coalesce(freundschaft.blockiert_von, excluded.blockiert_von);
  DELETE FROM challenge_teilnahme t USING challenge c
  WHERE t.challenge_id = c.id AND c.person_id = ich AND t.person_id = andere AND NOT t.beigetreten;
  RETURN true;
END $$;
--> statement-breakpoint

-- Zahlen der Freunde: Benutzername, Tage mit Lernminute als JJJJ-MM-TT (für die Streak) und XP je Tag der 13 Tage vor heute,
-- ältester zuerst. Die XP von heute fehlen, weil die XP eines Tages erst nach dessen Ende erscheinen. Hat ein Freund XP
-- ausgeblendet, ist xp_tage leer. Kein Lernzeitziel, keine Inhalte.
CREATE FUNCTION freunde_zahlen(zeitzone text)
  RETURNS TABLE (benutzername text, lerntage text[], xp_tage integer[])
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  SELECT p.username,
    ARRAY(SELECT DISTINCT to_char(a.minute AT TIME ZONE zeitzone, 'YYYY-MM-DD') FROM aktivitaet a
          WHERE a.person_id = p.id AND a.lernen ORDER BY 1),
    CASE WHEN p.xp_anzeigen THEN ARRAY(
      SELECT coalesce(sum(v.xp), 0)::integer
      FROM generate_series((now() AT TIME ZONE zeitzone)::date - 13, (now() AT TIME ZONE zeitzone)::date - 1, interval '1 day') AS g(tag)
      LEFT JOIN versuch v ON v.person_id = p.id AND v.xp IS NOT NULL AND v.beantwortet_am IS NOT NULL
        AND (v.beantwortet_am AT TIME ZONE zeitzone)::date = g.tag::date
      GROUP BY g.tag ORDER BY g.tag) END
  FROM person p
  WHERE p.id IN (SELECT freunde_ids())
  ORDER BY p.username
$$;
--> statement-breakpoint

-- Eine XP-Challenge ab heute bis `ende`. Die erstellende Person nimmt teil. Leer, wenn `ende` vor heute liegt.
CREATE FUNCTION challenge_anlegen(ziel_xp integer, ende date, zeitzone text) RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
DECLARE
  ich text := freunde_ich();
  neu uuid;
BEGIN
  IF challenge_anlegen.ende < (now() AT TIME ZONE zeitzone)::date THEN RETURN NULL; END IF;
  INSERT INTO challenge (person_id, art, ziel_xp, beginn, ende)
  VALUES (ich, 'xp', challenge_anlegen.ziel_xp, (now() AT TIME ZONE zeitzone)::date, challenge_anlegen.ende)
  RETURNING id INTO neu;
  INSERT INTO challenge_teilnahme (challenge_id, person_id, beigetreten) VALUES (neu, ich, true);
  RETURN neu;
END $$;
--> statement-breakpoint

-- Nur die erstellende Person lädt ein, nur ihre Freunde, nur bis zum Ende. Ergebnis: 'eingeladen', 'nicht_gefunden'
-- (keine eigene, laufende Challenge), 'kein_freund', 'schon_dabei'.
CREATE FUNCTION challenge_einladen(challenge uuid, benutzername text, zeitzone text) RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
DECLARE
  ich text := freunde_ich();
  andere text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.challenge c WHERE c.id = challenge_einladen.challenge AND c.person_id = ich
      AND c.ende >= (now() AT TIME ZONE zeitzone)::date) THEN
    RETURN 'nicht_gefunden';
  END IF;
  SELECT p.id INTO andere FROM person p WHERE p.username = challenge_einladen.benutzername AND p.id IN (SELECT freunde_ids());
  IF andere IS NULL THEN RETURN 'kein_freund'; END IF;
  INSERT INTO challenge_teilnahme (challenge_id, person_id) VALUES (challenge_einladen.challenge, andere)
  ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN 'schon_dabei'; END IF;
  RETURN 'eingeladen';
END $$;
--> statement-breakpoint

CREATE FUNCTION challenge_beitreten(challenge uuid, zeitzone text) RETURNS boolean
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  WITH dabei AS (
    UPDATE challenge_teilnahme t SET beigetreten = true
    FROM public.challenge c
    WHERE t.challenge_id = challenge_beitreten.challenge AND t.person_id = freunde_ich() AND c.id = t.challenge_id
      AND c.ende >= (now() AT TIME ZONE zeitzone)::date
    RETURNING 1)
  SELECT EXISTS (SELECT 1 FROM dabei)
$$;
--> statement-breakpoint

-- Austreten oder eine Einladung ablehnen. Tritt die erstellende Person aus, läuft die Challenge ohne neue Einladungen
-- weiter. Die letzte austretende Person löscht sie, siehe Trigger unten.
CREATE FUNCTION challenge_austreten(challenge uuid) RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
DECLARE ich text := freunde_ich();
BEGIN
  DELETE FROM challenge_teilnahme t WHERE t.challenge_id = challenge_austreten.challenge AND t.person_id = ich;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE public.challenge c SET person_id = NULL WHERE c.id = challenge_austreten.challenge AND c.person_id = ich;
  RETURN true;
END $$;
--> statement-breakpoint

-- Ohne beigetretene Teilnehmende gibt es die Challenge nicht mehr, auch wenn die letzte Person ihr Konto löscht.
CREATE FUNCTION challenge_leer_loeschen() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
BEGIN
  DELETE FROM challenge c WHERE c.id = OLD.challenge_id
    AND NOT EXISTS (SELECT 1 FROM challenge_teilnahme t WHERE t.challenge_id = c.id AND t.beigetreten);
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER challenge_leer_loeschen AFTER DELETE ON challenge_teilnahme
  FOR EACH ROW EXECUTE FUNCTION challenge_leer_loeschen();
--> statement-breakpoint

-- Die Challenges der anfragenden Person, eine Zeile je sichtbarer Person. Die eigene Zeile steht immer da. Andere stehen
-- da, wenn sie beigetreten und nicht gegen die anfragende Person blockiert sind. `xp`: XP im Zeitraum, auch wenn die
-- Person XP für sich ausgeblendet hat; leer bei anderen, solange die anfragende Person nicht beigetreten ist.
CREATE FUNCTION challenge_liste(zeitzone text)
  RETURNS TABLE (id uuid, ziel_xp integer, beginn text, ende text, eigene boolean, beigetreten boolean,
                 benutzername text, du boolean, xp integer)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  SELECT c.id, c.ziel_xp, to_char(c.beginn, 'YYYY-MM-DD'), to_char(c.ende, 'YYYY-MM-DD'), c.person_id IS NOT DISTINCT FROM freunde_ich(), meine.beigetreten,
    p.username, t.person_id = freunde_ich(),
    CASE WHEN meine.beigetreten OR t.person_id = freunde_ich() THEN (
      SELECT coalesce(sum(v.xp), 0)::integer FROM versuch v
      WHERE v.person_id = t.person_id AND v.xp IS NOT NULL AND v.beantwortet_am IS NOT NULL
        AND (v.beantwortet_am AT TIME ZONE zeitzone)::date BETWEEN c.beginn AND c.ende) END
  FROM challenge_teilnahme meine
  JOIN challenge c ON c.id = meine.challenge_id
  JOIN challenge_teilnahme t ON t.challenge_id = c.id
  JOIN person p ON p.id = t.person_id
  WHERE meine.person_id = freunde_ich()
    AND (t.person_id = freunde_ich() OR (t.beigetreten AND NOT freunde_blockiert(t.person_id, freunde_ich())))
  ORDER BY c.ende, c.id, p.username
$$;
--> statement-breakpoint

REVOKE ALL ON FUNCTION freunde_ich(), freunde_blockiert(text, text), freunde_ids(), freunde_einladung_anlegen(text),
  freunde_einladungen_offen(), freunde_einladung_widerrufen(uuid), freunde_einladung_vorschau(text),
  freunde_einladung_annehmen(text), freunde_blockieren(text), freunde_zahlen(text), challenge_anlegen(integer, date, text),
  challenge_einladen(uuid, text, text), challenge_beitreten(uuid, text), challenge_austreten(uuid),
  challenge_leer_loeschen(), challenge_liste(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION freunde_einladung_anlegen(text), freunde_einladungen_offen(), freunde_einladung_widerrufen(uuid),
  freunde_einladung_vorschau(text), freunde_einladung_annehmen(text), freunde_blockieren(text), freunde_zahlen(text),
  challenge_anlegen(integer, date, text), challenge_einladen(uuid, text, text), challenge_beitreten(uuid, text),
  challenge_austreten(uuid), challenge_liste(text) TO turned_app;
