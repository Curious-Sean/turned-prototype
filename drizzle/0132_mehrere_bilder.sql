ALTER TABLE "nachricht" ADD COLUMN "weitere_skizzen" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "nebenfrage" ADD COLUMN "weitere_skizzen" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "nebenfrage" ADD COLUMN "gedanke_weitere_skizzen" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
-- Ticket 278: Lehnt der Modellanbieter die Bilder einer Nachricht ab, löst der Server sie von ihr. Sonst gingen sie mit
-- jedem weiteren Turn wieder mit. Der Gedanke auf Turnys Rückfrage kommt mit seinen Bildern, wie in 0123.
GRANT UPDATE (skizze_id, weitere_skizzen) ON nachricht TO turned_app;
--> statement-breakpoint
GRANT UPDATE (skizze_id, weitere_skizzen, gedanke_weitere_skizzen) ON nebenfrage TO turned_app;
