-- Ticket 38: Profil und Motivation. Eine aktive Minute in einer Session oder beim Wiederholen zählt für die Streak
-- (04-oberflaeche.md, "Streak"). Das Lernzeitziel in Minuten pro Tag oder Woche, Startwert wie im Mockup.
ALTER TABLE "aktivitaet" ADD COLUMN "lernen" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "lernzeitziel_art" text DEFAULT 'tag' NOT NULL;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "lernzeitziel_minuten" integer DEFAULT 20 NOT NULL;--> statement-breakpoint

-- Row-Level Security von aktivitaet gilt, siehe 0057. turned_app macht eine eigene Minute zur Lernminute.
GRANT UPDATE (lernen) ON aktivitaet TO turned_app;
--> statement-breakpoint
-- Row-Level Security von person gilt, siehe 0001: turned_app ändert nur die Zeile der eigenen Person.
GRANT UPDATE (lernzeitziel_art, lernzeitziel_minuten) ON person TO turned_app;
