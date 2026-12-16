-- Ticket 34: Kompaktierung des Gesprächs (01-architektur.md, "Kompaktierung") und Kontext-Bereich (03-lernablauf.md,
-- "Kontext abwählen").
ALTER TABLE "session" ADD COLUMN "kompaktiert_bis" bigint;--> statement-breakpoint
ALTER TABLE "session" ADD COLUMN "kompaktiert_durch" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "session" ADD COLUMN "kontext_aus" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint

-- Die Kompaktierung hält fest, was Turny statt des älteren Gesprächs liest; das volle Protokoll in nachricht bleibt.
-- kontext_aus: die abgewählten Gruppen. Row-Level Security wie bei session, siehe 0001.
GRANT UPDATE (kompaktiert_bis, kompaktiert_durch, kontext_aus) ON session TO turned_app;
