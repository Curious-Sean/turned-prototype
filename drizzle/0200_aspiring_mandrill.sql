ALTER TABLE "person" ADD COLUMN "mikrofon_weg" text DEFAULT 'deepgram' NOT NULL;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "mikrofon_sprache" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "mikrofon_modell" text DEFAULT '' NOT NULL;--> statement-breakpoint
GRANT UPDATE (mikrofon_weg, mikrofon_sprache, mikrofon_modell) ON person TO turned_app;
