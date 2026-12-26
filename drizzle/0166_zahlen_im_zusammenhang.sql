ALTER TABLE "person" ADD COLUMN "zahlen_im_zusammenhang" boolean DEFAULT true NOT NULL;--> statement-breakpoint
-- Ticket 419: Rechte auf person gelten je Spalte, siehe 0001.
GRANT UPDATE (zahlen_im_zusammenhang) ON person TO turned_app;
