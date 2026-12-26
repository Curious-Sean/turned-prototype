ALTER TABLE "session" ADD COLUMN "name_von_hand" boolean DEFAULT false NOT NULL;--> statement-breakpoint
GRANT UPDATE (name_von_hand) ON session TO turned_app;
