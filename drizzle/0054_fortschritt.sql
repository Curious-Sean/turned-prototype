ALTER TABLE "versuch" ADD COLUMN "fortschritt" boolean;--> statement-breakpoint

-- Ticket 20. Jevs Urteil über den Fortschritt in der Schleife. turned_app setzt es nach der Bewertung, Row-Level
-- Security wie in 0031.
GRANT UPDATE (fortschritt) ON versuch TO turned_app;
