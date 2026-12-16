ALTER TABLE "versuch" ADD COLUMN "denkstufe" text;--> statement-breakpoint
-- Ticket 18. Der Versuch hält die Denkstufe der Frage fest, damit der Code die Fragen nach Denkstufe zählt
-- (03-lernablauf.md, "Steuerung der Fragen"). Über "Anpassen" ändert die Person Fokus, Tiefe, Abfrage-Abstand,
-- Regler und Materialtreue während der Session. Die Regeln der Row-Level Security aus 0025 gelten weiter.
GRANT UPDATE (fokus, tiefe, abfrage_abstand, regler, materialtreue) ON session TO turned_app;
