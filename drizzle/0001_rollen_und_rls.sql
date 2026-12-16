-- Rollen und Row-Level Security, siehe 01-architektur.md.
-- turned_auth: nur Better Auth, sieht die Tabellen für die Anmeldung.
-- turned_app: alle übrigen Abfragen. Sieht nur Zeilen der Person in `turned.person_id`.
-- Beide Rollen können sich nicht selbst anmelden. Der Server wechselt mit SET ROLE in sie.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'turned_auth') THEN
    CREATE ROLE turned_auth NOLOGIN NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'turned_app') THEN
    CREATE ROLE turned_app NOLOGIN NOBYPASSRLS;
  END IF;
END
$$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO turned_auth, turned_app;
--> statement-breakpoint
CREATE FUNCTION aktuelle_person() RETURNS text
  LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('turned.person_id', true), '') $$;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION aktuelle_person() TO turned_app;
--> statement-breakpoint

-- person
ALTER TABLE person ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE person FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON person TO turned_auth;
--> statement-breakpoint
CREATE POLICY person_auth ON person TO turned_auth USING (true) WITH CHECK (true);
--> statement-breakpoint
GRANT SELECT ON person TO turned_app;
--> statement-breakpoint
GRANT UPDATE (muss_passwort_wechseln, sprache, updated_at) ON person TO turned_app;
--> statement-breakpoint
CREATE POLICY person_eigene ON person TO turned_app
  USING (id = aktuelle_person()) WITH CHECK (id = aktuelle_person());
--> statement-breakpoint

-- sitzung und zugang: nur Better Auth
ALTER TABLE sitzung ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE sitzung FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON sitzung TO turned_auth;
--> statement-breakpoint
CREATE POLICY sitzung_auth ON sitzung TO turned_auth USING (true) WITH CHECK (true);
--> statement-breakpoint
ALTER TABLE zugang ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE zugang FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON zugang TO turned_auth;
--> statement-breakpoint
CREATE POLICY zugang_auth ON zugang TO turned_auth USING (true) WITH CHECK (true);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON verifikation TO turned_auth;
--> statement-breakpoint

-- einwilligung
ALTER TABLE einwilligung ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE einwilligung FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON einwilligung TO turned_app;
--> statement-breakpoint
CREATE POLICY einwilligung_eigene ON einwilligung TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
