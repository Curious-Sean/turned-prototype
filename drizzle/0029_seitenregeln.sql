-- Ticket 62: Welche Fassung der Regeln die Seiten eines Texts oder Transkripts geteilt hat. Früher eingelesene bleiben
-- leer, dann teilt turned ihre Seiten beim nächsten Start neu. Der Worker schreibt die Fassung beim Einlesen.
ALTER TABLE "dokument" ADD COLUMN "seitenregeln" integer;--> statement-breakpoint
GRANT UPDATE (seitenregeln) ON dokument TO turned_app;
