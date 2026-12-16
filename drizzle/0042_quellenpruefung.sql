-- Ticket 21: Quellenprüfung. Bei Turny das Urteil über jede Fundstelle im Text. Die Rolle turned_app darf in
-- nachricht schon jede Spalte einfügen (0004), die Policies gelten weiter.
ALTER TABLE "nachricht" ADD COLUMN "fundstellen" jsonb DEFAULT '[]'::jsonb NOT NULL;