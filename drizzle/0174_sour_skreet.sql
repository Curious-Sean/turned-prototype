ALTER TABLE "person" ADD COLUMN "ressourcen" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "feiern" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
-- Ticket 205: Rechte auf person gelten je Spalte, siehe 0001.
GRANT UPDATE (ressourcen, feiern) ON person TO turned_app;
