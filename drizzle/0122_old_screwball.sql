ALTER TABLE "aenderung" ADD COLUMN "stand_vorher" jsonb;--> statement-breakpoint
ALTER TABLE "nachricht" ADD COLUMN "zitate" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "nebenfrage" ADD COLUMN "zitate" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "nebenfrage" ADD COLUMN "gedanke_zitate" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- Ticket 263: Der Gedanke auf Turnys Rückfrage kommt mit seinen Zitaten, beides setzt derselbe UPDATE.
GRANT UPDATE (gedanke_zitate) ON nebenfrage TO turned_app;
--> statement-breakpoint
-- Ticket 263: Schreibt die Person von Hand ohne Pause weiter, rückt der Zeitpunkt derselben Änderung nach.
GRANT UPDATE (zeitpunkt) ON aenderung TO turned_app;
