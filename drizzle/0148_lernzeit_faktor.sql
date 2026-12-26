ALTER TABLE "thema" ADD COLUMN "lernzeit_faktor" real;--> statement-breakpoint
-- Ticket 341: Die Person passt auf der Themenseite die Zeit bis alles sitzt an.
GRANT UPDATE (lernzeit_faktor) ON thema TO turned_app;
