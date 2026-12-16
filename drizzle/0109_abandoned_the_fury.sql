ALTER TABLE "schritt" ADD COLUMN "selbst" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "schritt" ADD COLUMN "prev_status" text;