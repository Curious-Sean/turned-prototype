ALTER TABLE "person" ADD COLUMN "verwaltung_anzeigen" boolean DEFAULT true NOT NULL;--> statement-breakpoint
GRANT UPDATE (verwaltung_anzeigen) ON person TO turned_app;
