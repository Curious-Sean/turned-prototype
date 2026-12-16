-- Ticket 210: Der Haken "Kann ich" (Ticket 173) braucht den Status vor dem Erledigen nicht. Öffnet er einen Schritt
-- wieder, ist der immer "offen". Das Recht auf "selbst" steht in 0113.
ALTER TABLE "schritt" DROP COLUMN "prev_status";
