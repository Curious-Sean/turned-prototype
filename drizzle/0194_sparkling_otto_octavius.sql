CREATE TABLE "lokaler_zugang" (
	"person_id" text PRIMARY KEY NOT NULL,
	"adresse" text NOT NULL,
	"schluessel" text,
	"modell_gut" text NOT NULL,
	"modell_guenstig" text NOT NULL,
	"ergebnisse" jsonb NOT NULL,
	"geaendert_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "zusammenfassen_ab" integer DEFAULT 170000 NOT NULL;--> statement-breakpoint
ALTER TABLE "lokaler_zugang" ADD CONSTRAINT "lokaler_zugang_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
-- Ticket 634. Row-Level Security wie bei chatgpt_zugang (0183).
ALTER TABLE lokaler_zugang ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE lokaler_zugang FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON lokaler_zugang TO turned_app;
--> statement-breakpoint
CREATE POLICY lokaler_zugang_eigene ON lokaler_zugang TO turned_app
  USING (person_id = aktuelle_person())
  WITH CHECK (person_id = aktuelle_person());
--> statement-breakpoint
GRANT UPDATE (zusammenfassen_ab) ON person TO turned_app;
--> statement-breakpoint
-- Die eigene Adresse gehört beim Zurücksetzen (0191) zu den Einstellungen. Sonst unverändert.
CREATE OR REPLACE FUNCTION person_zuruecksetzen(auch_einstellungen boolean) RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
DECLARE
  ich text := freunde_ich();
  -- einwilligung ist der Nachweis der Zustimmungen. tokenverbrauch zählt für das Kostenlimit der Woche.
  konto_tabellen text[] := ARRAY['sitzung', 'zugang', 'einwilligung', 'tokenverbrauch'];
  einstellung_tabellen text[] := ARRAY['anweisung', 'uebersicht_vorlage', 'eigener_schluessel', 'dienstschluessel',
    'claude_code_zugang', 'chatgpt_zugang', 'lokaler_zugang'];
  -- Gehören auch anderen Personen, siehe unten.
  geteilte_tabellen text[] := ARRAY['freundschaft', 'challenge'];
  konto_spalten text[] := ARRAY['id', 'username', 'name', 'email', 'email_verified', 'image', 'muss_passwort_wechseln',
    'kostenlimit_dollar', 'administrator', 'gesperrt', 'passwort_zurueckgesetzt_am', 'created_at', 'updated_at'];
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

  -- Die Zahl der Socken gehört zu den gelöschten Tabellen socke und gluecksrad_dreh.
  UPDATE person SET strickstuecke = DEFAULT, updated_at = now() WHERE id = ich;

  IF auch_einstellungen THEN
    SELECT 'UPDATE public.person SET ' || string_agg(format('%I = DEFAULT', a.attname), ', ') || ' WHERE id = $1'
    INTO befehl
    FROM pg_attribute a
    WHERE a.attrelid = 'public.person'::regclass AND a.attnum > 0 AND NOT a.attisdropped AND a.attname <> ALL (konto_spalten);
    EXECUTE befehl USING ich;
  END IF;
END $$;
