ALTER TABLE "person" ADD COLUMN "zeitfaktor" real DEFAULT 1 NOT NULL;--> statement-breakpoint
-- Ticket 431: Rechte auf person gelten je Spalte, siehe 0001.
GRANT UPDATE (zeitfaktor) ON person TO turned_app;
