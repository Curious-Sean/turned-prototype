-- Ticket 748, entschieden am 31.12.2026 vom Gründer: Themes aus Turnys Laden, bezahlt mit Socken.
CREATE TABLE "theme_kauf" (
	"person_id" text NOT NULL,
	"theme" text NOT NULL,
	"preis" integer NOT NULL,
	"zeitpunkt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "theme_kauf_person_id_theme_pk" PRIMARY KEY("person_id","theme")
);
--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "theme" text DEFAULT 'turned' NOT NULL;--> statement-breakpoint
ALTER TABLE "theme_kauf" ADD CONSTRAINT "theme_kauf_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

-- Row-Level Security, siehe 0001. turned_app liest und legt nur Käufe der eigenen Person an.
ALTER TABLE theme_kauf ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE theme_kauf FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON theme_kauf TO turned_app;
--> statement-breakpoint
CREATE POLICY theme_kauf_eigene ON theme_kauf TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint
GRANT UPDATE (theme) ON person TO turned_app;
--> statement-breakpoint
-- Wie in 0204, dazu geht das Theme zurück auf "turned".
CREATE OR REPLACE FUNCTION person_zuruecksetzen(auch_einstellungen boolean) RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
DECLARE
  ich text := freunde_ich();
  -- einwilligung ist der Nachweis der Zustimmungen. tokenverbrauch zählt für das Wochenlimit.
  konto_tabellen text[] := ARRAY['einwilligung', 'tokenverbrauch'];
  einstellung_tabellen text[] := ARRAY['anweisung', 'uebersicht_vorlage', 'eigener_schluessel', 'dienstschluessel',
    'claude_code_zugang', 'chatgpt_zugang', 'lokaler_zugang'];
  -- Gehören auch anderen Personen, siehe unten.
  geteilte_tabellen text[] := ARRAY['freundschaft', 'challenge'];
  konto_spalten text[] := ARRAY['id', 'username', 'administrator', 'created_at', 'updated_at'];
  bleibt text[];
  befehl text;
BEGIN
  -- Wartet auf offene Transaktionen, die Zeilen für die Person schreiben, und hält neue auf: Ihr Fremdschlüssel auf person
  -- braucht diese Sperre. So übersieht das Löschen keine Zeile.
  PERFORM 1 FROM person WHERE id = ich FOR UPDATE;

  bleibt := konto_tabellen || geteilte_tabellen;
  IF NOT auch_einstellungen THEN bleibt := bleibt || einstellung_tabellen; END IF;

  -- Alle Tabellen in einem Befehl: Verweise ohne "on delete cascade", etwa von Dokument auf Ordner, prüft Postgres erst an
  -- dessen Ende. So kommt es auf die Reihenfolge nicht an.
  SELECT 'WITH ' || string_agg(format('%I AS (DELETE FROM public.%I WHERE person_id = $1)', 'weg_' || c.relname, c.relname), ', ')
    || ' SELECT 1'
  INTO befehl
  FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid
  WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND a.attname = 'person_id' AND NOT a.attisdropped
    AND c.relname <> ALL (bleibt);
  EXECUTE befehl USING ich;

  -- Eine Challenge mit anderen läuft ohne die Person weiter, wie nach dem Austreten. Ohne andere hat sie der Trigger
  -- challenge_leer_loeschen schon gelöscht.
  UPDATE challenge SET person_id = NULL WHERE person_id = ich;

  -- Freundschaften und offene Einladungen gehen. Hat die andere Person blockiert, bleibt das bestehen, sonst liesse sich
  -- eine Blockade durch Zurücksetzen aufheben. Wen die Person selbst blockiert hat, steht in ihren Einstellungen.
  DELETE FROM freundschaft
  WHERE (person_id = ich OR freund_id = ich)
    AND (status <> 'blockiert' OR (auch_einstellungen AND blockiert_von = ich));

  -- Die Zahl der Socken gehört zu den gelöschten Tabellen socke, gluecksrad_dreh und theme_kauf, ebenso das Theme.
  UPDATE person SET strickstuecke = DEFAULT, theme = DEFAULT, updated_at = now() WHERE id = ich;

  IF auch_einstellungen THEN
    SELECT 'UPDATE public.person SET ' || string_agg(format('%I = DEFAULT', a.attname), ', ') || ' WHERE id = $1'
    INTO befehl
    FROM pg_attribute a
    WHERE a.attrelid = 'public.person'::regclass AND a.attnum > 0 AND NOT a.attisdropped AND a.attname <> ALL (konto_spalten);
    EXECUTE befehl USING ich;
  END IF;
END $$;
