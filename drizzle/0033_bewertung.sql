ALTER TABLE "bewertungspunkt" ADD COLUMN "aussage" text;--> statement-breakpoint
ALTER TABLE "bewertungspunkt" ADD COLUMN "ursache" text;--> statement-breakpoint
ALTER TABLE "versuch" ADD COLUMN "antwort_nachricht_id" uuid;--> statement-breakpoint
ALTER TABLE "versuch" ADD COLUMN "ergebnis" text;--> statement-breakpoint
ALTER TABLE "versuch" ADD COLUMN "stand_danach" text;--> statement-breakpoint
ALTER TABLE "versuch" ADD COLUMN "xp" integer;--> statement-breakpoint
ALTER TABLE "versuch" ADD COLUMN "loesung_gemeldet" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Ticket 16. Die Bewertung setzt am Versuch Ergebnis, Stand und XP und hängt ihn an die Nachricht mit der Antwort.
-- Dazu kommt die Meldung "Lösung scheint falsch". Am Bewertungspunkt schreibt die App nur Urteil, falsche Aussage und
-- Ursache. Wortlaut und Fundstelle bleiben, wie Turny sie vor der Antwort festlegte.
GRANT UPDATE (antwort_nachricht_id, ergebnis, stand_danach, xp, loesung_gemeldet) ON versuch TO turned_app;
--> statement-breakpoint
GRANT UPDATE (urteil, aussage, ursache) ON bewertungspunkt TO turned_app;
--> statement-breakpoint
-- Der Stand eines Lernziels folgt dem letzten Versuch dazu (GLOSSARY.md, "Stand").
GRANT UPDATE (stand) ON lernziel TO turned_app;
