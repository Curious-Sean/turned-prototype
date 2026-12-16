CREATE TABLE "challenge_lernziel" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"challenge_id" uuid NOT NULL,
	"nr" integer NOT NULL,
	"wortlaut" text NOT NULL,
	"denkstufe" text NOT NULL,
	"erkennbar_an" text DEFAULT '' NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "challenge_lernziel_nr_eindeutig" UNIQUE("challenge_id","nr")
);
--> statement-breakpoint
ALTER TABLE "challenge" ALTER COLUMN "ziel_xp" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "challenge" ADD COLUMN "name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "challenge_teilnahme" ADD COLUMN "thema_id" uuid;--> statement-breakpoint
ALTER TABLE "lernziel" ADD COLUMN "challenge_lernziel_id" uuid;--> statement-breakpoint
ALTER TABLE "challenge_lernziel" ADD CONSTRAINT "challenge_lernziel_challenge_id_challenge_id_fk" FOREIGN KEY ("challenge_id") REFERENCES "public"."challenge"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "challenge_teilnahme" ADD CONSTRAINT "challenge_teilnahme_thema_id_thema_id_fk" FOREIGN KEY ("thema_id") REFERENCES "public"."thema"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lernziel" ADD CONSTRAINT "lernziel_challenge_lernziel_id_challenge_lernziel_id_fk" FOREIGN KEY ("challenge_lernziel_id") REFERENCES "public"."challenge_lernziel"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lernziel_challenge_lernziel_id_idx" ON "lernziel" USING btree ("challenge_lernziel_id");--> statement-breakpoint
ALTER TABLE "challenge" ADD CONSTRAINT "challenge_ziel" CHECK (("challenge"."art" = 'xp') = ("challenge"."ziel_xp" IS NOT NULL));--> statement-breakpoint

-- Ticket 169: Lernziel-Challenge (04-oberflaeche.md, "Challenge"; 05-transparenz-datenschutz.md, "Sichtbarkeit";
-- entschieden am 14.12.2026 vom Nutzer). Von Hand ergänzt. Es gelten die Regeln aus 0074: turned_app liest und schreibt
-- die Tabellen der Challenge nur über die Funktionen unten, die Person kommt aus der Sitzung, fester search_path, nur
-- turned_app führt aus, und andere Personen sehen nur Benutzername und Fortschritt. Neu sehen Teilnehmende und
-- Eingeladene den Wortlaut der Liste, die die erstellende Person für alle festgelegt hat.
ALTER TABLE challenge_lernziel ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE challenge_lernziel FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- Ein neues Thema der Person `person` mit einer Kopie der Liste, Stand "offen". Jede Kopie merkt sich ihr Lernziel in
-- der Liste. Nur für die Funktionen unten: Die Person kommt hier aus dem Parameter, darum darf turned_app sie nicht aufrufen.
CREATE FUNCTION challenge_kopie_anlegen(challenge uuid, person text) RETURNS void
  LANGUAGE plpgsql VOLATILE SET search_path = public, pg_temp
  AS $$
DECLARE neues_thema uuid;
BEGIN
  INSERT INTO thema (person_id, name, zweck)
  SELECT challenge_kopie_anlegen.person, c.name, 'beides' FROM public.challenge c WHERE c.id = challenge_kopie_anlegen.challenge
  RETURNING id INTO neues_thema;
  INSERT INTO lernziel (person_id, thema_id, nr, wortlaut, denkstufe, erkennbar_an, challenge_lernziel_id)
  SELECT challenge_kopie_anlegen.person, neues_thema, row_number() OVER (ORDER BY cl.nr), cl.wortlaut, cl.denkstufe, cl.erkennbar_an, cl.id
  FROM challenge_lernziel cl WHERE cl.challenge_id = challenge_kopie_anlegen.challenge;
  UPDATE challenge_teilnahme t SET thema_id = neues_thema
  WHERE t.challenge_id = challenge_kopie_anlegen.challenge AND t.person_id = challenge_kopie_anlegen.person;
END $$;
--> statement-breakpoint

-- Eine Lernziel-Challenge ab heute bis `ende` mit einer Kopie der eigenen Lernziele `lernziele` als Liste, in dieser
-- Reihenfolge. Die erstellende Person nimmt teil und bekommt wie alle ein neues Thema mit einer Kopie der Liste. Leer,
-- wenn `ende` vor heute liegt oder ein Lernziel nicht der Person gehört oder im Papierkorb liegt.
CREATE FUNCTION challenge_lernziele_anlegen(name text, ende date, lernziele uuid[], zeitzone text) RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
DECLARE
  ich text := freunde_ich();
  neu uuid;
BEGIN
  IF challenge_lernziele_anlegen.ende < (now() AT TIME ZONE zeitzone)::date THEN RETURN NULL; END IF;
  IF cardinality(challenge_lernziele_anlegen.lernziele) = 0
     OR (SELECT count(*) FROM lernziel l JOIN thema th ON th.id = l.thema_id
         WHERE l.id = ANY (challenge_lernziele_anlegen.lernziele) AND l.person_id = ich AND th.geloescht_am IS NULL)
        <> (SELECT count(DISTINCT x) FROM unnest(challenge_lernziele_anlegen.lernziele) x) THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.challenge (person_id, art, name, beginn, ende)
  VALUES (ich, 'lernziele', challenge_lernziele_anlegen.name, (now() AT TIME ZONE zeitzone)::date, challenge_lernziele_anlegen.ende)
  RETURNING id INTO neu;
  INSERT INTO challenge_lernziel (challenge_id, nr, wortlaut, denkstufe, erkennbar_an)
  SELECT neu, row_number() OVER (ORDER BY min(x.stelle)), l.wortlaut, l.denkstufe, l.erkennbar_an
  FROM unnest(challenge_lernziele_anlegen.lernziele) WITH ORDINALITY AS x(id, stelle)
  JOIN lernziel l ON l.id = x.id
  GROUP BY l.id, l.wortlaut, l.denkstufe, l.erkennbar_an;
  INSERT INTO challenge_teilnahme (challenge_id, person_id, beigetreten) VALUES (neu, ich, true);
  PERFORM challenge_kopie_anlegen(neu, ich);
  RETURN neu;
END $$;
--> statement-breakpoint

-- Ersetzt die Fassung aus 0074: Wer einer Lernziel-Challenge beitritt, bekommt ein neues Thema mit einer Kopie der Liste.
CREATE OR REPLACE FUNCTION challenge_beitreten(challenge uuid, zeitzone text) RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
DECLARE
  ich text := freunde_ich();
  ihre_art text;
  ihr_thema uuid;
BEGIN
  UPDATE challenge_teilnahme t SET beigetreten = true
  FROM public.challenge c
  WHERE t.challenge_id = challenge_beitreten.challenge AND t.person_id = ich AND c.id = t.challenge_id
    AND c.ende >= (now() AT TIME ZONE zeitzone)::date
  RETURNING c.art, t.thema_id INTO ihre_art, ihr_thema;
  IF NOT FOUND THEN RETURN false; END IF;
  IF ihre_art = 'lernziele' AND ihr_thema IS NULL THEN PERFORM challenge_kopie_anlegen(challenge_beitreten.challenge, ich); END IF;
  RETURN true;
END $$;
--> statement-breakpoint

-- Ersetzt die Fassung aus 0074, gleiche Sichtbarkeit. Neu: Art, Name und `erreicht`. In einer Lernziel-Challenge ist
-- `erreicht` die Zahl der Lernziele der Liste, deren Kopie bei der Person den Stand "ohne Hilfe später" hat ("selbst
-- abgehakt" zählt nicht). Leer bei anderen, solange die anfragende Person nicht beigetreten ist, und in einer
-- XP-Challenge. `xp` steht in einer Lernziel-Challenge nur in der eigenen Zeile, für "du hast … XP".
DROP FUNCTION challenge_liste(text);
--> statement-breakpoint
CREATE FUNCTION challenge_liste(zeitzone text)
  RETURNS TABLE (id uuid, art text, ziel_xp integer, name text, beginn text, ende text, eigene boolean, beigetreten boolean,
                 benutzername text, du boolean, xp integer, erreicht integer)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  SELECT c.id, c.art, c.ziel_xp, c.name, to_char(c.beginn, 'YYYY-MM-DD'), to_char(c.ende, 'YYYY-MM-DD'),
    c.person_id IS NOT DISTINCT FROM freunde_ich(), meine.beigetreten,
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

-- Die Listen der Lernziel-Challenges, in denen die anfragende Person teilnimmt oder eingeladen ist, nach Nummer. Nur der
-- Wortlaut, den die erstellende Person für alle festgelegt hat.
CREATE FUNCTION challenge_lernziel_liste()
  RETURNS TABLE (challenge_id uuid, id uuid, wortlaut text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  SELECT cl.challenge_id, cl.id, cl.wortlaut FROM challenge_lernziel cl
  JOIN challenge_teilnahme t ON t.challenge_id = cl.challenge_id AND t.person_id = freunde_ich()
  ORDER BY cl.challenge_id, cl.nr
$$;
--> statement-breakpoint

-- Nur die erstellende Person ändert den Wortlaut eines Lernziels der Liste. Er geht an alle Kopien, ihr Stand bleibt.
CREATE FUNCTION challenge_lernziel_aendern(challenge uuid, lernziel uuid, wortlaut text) RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
BEGIN
  UPDATE challenge_lernziel cl SET wortlaut = challenge_lernziel_aendern.wortlaut
  FROM public.challenge c
  WHERE cl.id = challenge_lernziel_aendern.lernziel AND cl.challenge_id = challenge_lernziel_aendern.challenge
    AND c.id = cl.challenge_id AND c.person_id = freunde_ich();
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE public.lernziel l SET wortlaut = challenge_lernziel_aendern.wortlaut
  WHERE l.challenge_lernziel_id = challenge_lernziel_aendern.lernziel;
  RETURN true;
END $$;
--> statement-breakpoint

-- Nur die erstellende Person hängt eigene Lernziele an die Liste an, nach denselben Regeln wie beim Erstellen. Jede
-- beigetretene Person bekommt eine Kopie in ihr Thema der Challenge, solange es das Thema gibt.
CREATE FUNCTION challenge_lernziele_hinzufuegen(challenge uuid, lernziele uuid[]) RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
DECLARE
  ich text := freunde_ich();
  bisher integer;
BEGIN
  -- Sperrt die Challenge: Gleichzeitiges Hinzufügen vergibt die Nummern nacheinander.
  PERFORM 1 FROM public.challenge c WHERE c.id = challenge_lernziele_hinzufuegen.challenge AND c.person_id = ich
    AND c.art = 'lernziele' FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF cardinality(challenge_lernziele_hinzufuegen.lernziele) = 0
     OR (SELECT count(*) FROM public.lernziel l JOIN thema th ON th.id = l.thema_id
         WHERE l.id = ANY (challenge_lernziele_hinzufuegen.lernziele) AND l.person_id = ich AND th.geloescht_am IS NULL)
        <> (SELECT count(DISTINCT x) FROM unnest(challenge_lernziele_hinzufuegen.lernziele) x) THEN
    RETURN false;
  END IF;
  SELECT coalesce(max(cl.nr), 0) INTO bisher FROM challenge_lernziel cl WHERE cl.challenge_id = challenge_lernziele_hinzufuegen.challenge;
  INSERT INTO challenge_lernziel (challenge_id, nr, wortlaut, denkstufe, erkennbar_an)
  SELECT challenge_lernziele_hinzufuegen.challenge, bisher + row_number() OVER (ORDER BY min(x.stelle)), l.wortlaut, l.denkstufe, l.erkennbar_an
  FROM unnest(challenge_lernziele_hinzufuegen.lernziele) WITH ORDINALITY AS x(id, stelle)
  JOIN public.lernziel l ON l.id = x.id
  GROUP BY l.id, l.wortlaut, l.denkstufe, l.erkennbar_an;
  INSERT INTO public.lernziel (person_id, thema_id, nr, wortlaut, denkstufe, erkennbar_an, challenge_lernziel_id)
  SELECT t.person_id, t.thema_id,
    (SELECT coalesce(max(l.nr), 0) FROM public.lernziel l WHERE l.thema_id = t.thema_id) + row_number() OVER (PARTITION BY t.person_id ORDER BY cl.nr),
    cl.wortlaut, cl.denkstufe, cl.erkennbar_an, cl.id
  FROM challenge_teilnahme t JOIN challenge_lernziel cl ON cl.challenge_id = t.challenge_id AND cl.nr > bisher
  WHERE t.challenge_id = challenge_lernziele_hinzufuegen.challenge AND t.beigetreten AND t.thema_id IS NOT NULL;
  RETURN true;
END $$;
--> statement-breakpoint

-- Nur die erstellende Person entfernt ein Lernziel aus der Liste, nie das letzte. Ergebnis: 'entfernt', 'nicht_gefunden',
-- 'letztes'. Die Kopien gehören den Teilnehmenden und bleiben in ihren Themen, nur ohne Bezug zur Liste
-- (Fremdschlüssel mit ON DELETE SET NULL), und zählen nicht mehr für den Fortschritt.
CREATE FUNCTION challenge_lernziel_entfernen(challenge uuid, lernziel uuid) RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
BEGIN
  PERFORM 1 FROM public.challenge c JOIN challenge_lernziel cl ON cl.challenge_id = c.id
  WHERE c.id = challenge_lernziel_entfernen.challenge AND cl.id = challenge_lernziel_entfernen.lernziel
    AND c.person_id = freunde_ich()
  FOR UPDATE OF c;
  IF NOT FOUND THEN RETURN 'nicht_gefunden'; END IF;
  IF (SELECT count(*) FROM challenge_lernziel cl WHERE cl.challenge_id = challenge_lernziel_entfernen.challenge) = 1 THEN
    RETURN 'letztes';
  END IF;
  DELETE FROM challenge_lernziel cl WHERE cl.id = challenge_lernziel_entfernen.lernziel;
  RETURN 'entfernt';
END $$;
--> statement-breakpoint

REVOKE ALL ON FUNCTION challenge_kopie_anlegen(uuid, text), challenge_lernziele_anlegen(text, date, uuid[], text),
  challenge_liste(text), challenge_lernziel_liste(), challenge_lernziel_aendern(uuid, uuid, text),
  challenge_lernziele_hinzufuegen(uuid, uuid[]), challenge_lernziel_entfernen(uuid, uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION challenge_lernziele_anlegen(text, date, uuid[], text), challenge_liste(text),
  challenge_lernziel_liste(), challenge_lernziel_aendern(uuid, uuid, text), challenge_lernziele_hinzufuegen(uuid, uuid[]),
  challenge_lernziel_entfernen(uuid, uuid) TO turned_app;
