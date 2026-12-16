-- Erster Login in einer Transaktion: turned_app setzt das neue Passwort selbst, in derselben
-- Transaktion wie Zustimmungen und Abschluss. Scheitert ein Teil, bleibt alles beim Alten.
-- turned_app darf nur das Passwort der eigenen Person ändern und den Hash nicht lesen.
-- Seit dieser Fassung meldet sich der Server direkt als turned_app und turned_auth an,
-- siehe `rollenFreischalten` in src/server/db/rollen.ts. Der Kommentar "SET ROLE" in 0001 ist überholt.
GRANT SELECT (id, person_id, provider_id, updated_at) ON zugang TO turned_app;
--> statement-breakpoint
GRANT UPDATE (password, updated_at) ON zugang TO turned_app;
--> statement-breakpoint
CREATE POLICY zugang_eigene ON zugang TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
