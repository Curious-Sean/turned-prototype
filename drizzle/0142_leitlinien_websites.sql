ALTER TABLE "person" ADD COLUMN "leitlinien_websites" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
-- Ticket 305: Die Person trägt die Websites für "Leitlinien & Behörden" in den Einstellungen ein.
GRANT UPDATE (leitlinien_websites) ON person TO turned_app;
