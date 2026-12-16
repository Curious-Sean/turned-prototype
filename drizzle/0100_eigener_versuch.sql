ALTER TABLE "versuch" ADD COLUMN "eigener_versuch" boolean;--> statement-breakpoint

-- Ticket 121. Ob eine Antwort ein eigener Versuch war. turned_app setzt es nach der Bewertung, Row-Level Security wie
-- in 0031.
GRANT UPDATE (eigener_versuch) ON versuch TO turned_app;
