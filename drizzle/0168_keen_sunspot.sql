ALTER TABLE "person" ADD COLUMN "pausenton" boolean DEFAULT true NOT NULL;--> statement-breakpoint
-- Ticket 470: Rechte auf person gelten je Spalte, siehe 0001.
GRANT UPDATE (pausenton) ON person TO turned_app;
