ALTER TABLE "person" ADD COLUMN "kontext_getrennt" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Ticket 244: Die Person schaltet "Kontext getrennt bestimmen" selbst um.
GRANT UPDATE (kontext_getrennt) ON person TO turned_app;
