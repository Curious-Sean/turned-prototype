-- Ticket 14: Suche im Material mit BM25 und Teilwörtern (01-architektur.md, "Material und Suche").
-- pg_trgm zerlegt Text in Folgen aus drei Zeichen. Ein Index darauf findet Teilwörter mit LIKE '%insuffizienz%',
-- ohne jede Seite zu lesen. BM25 rechnet src/server/suche.ts aus der Volltextsuche von Postgres, ohne Erweiterung.
CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "seite_text_trgm_idx" ON "seite" USING gin (lower("text") gin_trgm_ops);
