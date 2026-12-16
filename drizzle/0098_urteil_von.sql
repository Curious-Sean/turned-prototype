ALTER TABLE "bewertungspunkt" ADD COLUMN "urteil_von" text;--> statement-breakpoint
ALTER TABLE "bewertungspunkt" ADD COLUMN "urteil_wahrscheinlichkeit" real;--> statement-breakpoint
-- Ticket 91. Wer über einen Bewertungspunkt urteilte, Jev oder das Lehrmodell, und bei Jev die Wahrscheinlichkeit.
-- turned_app setzt beides mit dem Urteil, Row-Level Security wie in 0033.
GRANT UPDATE (urteil_von, urteil_wahrscheinlichkeit) ON bewertungspunkt TO turned_app;
