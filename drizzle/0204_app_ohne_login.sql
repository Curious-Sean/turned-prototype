-- Ticket 696, ADR 0016: Turned öffnet ohne Login. Sitzungen, Passwörter und die Angaben, die nur der Login brauchte, gehen.
-- Jede Person bleibt mit allen Lerndaten, auch wenn es mehrere gibt.
ALTER TABLE "sitzung" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "verifikation" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "zugang" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "sitzung" CASCADE;--> statement-breakpoint
DROP TABLE "verifikation" CASCADE;--> statement-breakpoint
DROP TABLE "zugang" CASCADE;--> statement-breakpoint
ALTER TABLE "person" DROP CONSTRAINT "person_email_unique";--> statement-breakpoint
ALTER TABLE "person" DROP COLUMN "name";--> statement-breakpoint
ALTER TABLE "person" DROP COLUMN "email";--> statement-breakpoint
ALTER TABLE "person" DROP COLUMN "email_verified";--> statement-breakpoint
ALTER TABLE "person" DROP COLUMN "image";--> statement-breakpoint
ALTER TABLE "person" DROP COLUMN "muss_passwort_wechseln";--> statement-breakpoint
ALTER TABLE "person" DROP COLUMN "verwaltung_anzeigen";--> statement-breakpoint
ALTER TABLE "person" DROP COLUMN "gesperrt";--> statement-breakpoint
ALTER TABLE "person" DROP COLUMN "passwort_zurueckgesetzt_am";;
--> statement-breakpoint
-- Verwaltung und Sperre gibt es nicht mehr. Die Regeln für Administratoren gehen, die Rolle liest nur noch `kontoOeffnen`.
DROP POLICY modellwahl_einfuegen ON modellwahl;
--> statement-breakpoint
DROP POLICY modellwahl_aendern ON modellwahl;
--> statement-breakpoint
DROP POLICY anbieterschluessel_einfuegen ON anbieterschluessel;
--> statement-breakpoint
DROP POLICY anbieterschluessel_aendern ON anbieterschluessel;
--> statement-breakpoint
DROP POLICY anbieterschluessel_loeschen ON anbieterschluessel;
--> statement-breakpoint
DROP POLICY modellwahl_lesen ON modellwahl;
--> statement-breakpoint
DROP POLICY anbieterschluessel_lesen ON anbieterschluessel;
--> statement-breakpoint
REVOKE ALL ON modellwahl, anbieterschluessel FROM turned_app;
--> statement-breakpoint
DROP POLICY meldung_lesen ON meldung;
--> statement-breakpoint
DROP POLICY meldung_loeschen ON meldung;
--> statement-breakpoint
DROP POLICY meldung_anhang_lesen ON meldung_anhang;
--> statement-breakpoint
DROP FUNCTION meldung_leser();
--> statement-breakpoint
-- Der Schlüssel von Jev (Anbieter "typesafe"). Seit Ticket 693 ruft ihn niemand mehr.
DELETE FROM anbieterschluessel WHERE anbieter = 'typesafe';
--> statement-breakpoint
-- Es gibt kein festes Kostenlimit mehr. Das Wochenlimit ist zu Beginn aus, die Person setzt es selbst.
UPDATE person SET kostenlimit_dollar = NULL;
--> statement-breakpoint
GRANT UPDATE (kostenlimit_dollar) ON person TO turned_app;
--> statement-breakpoint
-- Wie in 0194, ohne die Tabellen und Spalten des Logins. Das Wochenlimit gehört jetzt zu den Einstellungen.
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
