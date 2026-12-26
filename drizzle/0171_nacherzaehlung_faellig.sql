-- Ticket 482: Eine Nacherzählung hat ein Fälligkeitsdatum nach FSRS. Leer heisst fällig seit dem Abschluss.
ALTER TABLE "session" ADD COLUMN "nacherzaehlung_faellig" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "session" ADD COLUMN "nacherzaehlung_fsrs" jsonb;--> statement-breakpoint
-- Schon nacherzählte Sessions haben kein gespeichertes Urteil pro Lernziel. Sie starten mit "Gut" am Tag ihrer letzten
-- Nacherzählung mit Inhalt. Die Zahlen sind die von ts-fsrs für das erste "Gut" ohne Lernschritte: drei Tage.
UPDATE session s SET
  nacherzaehlung_faellig = z.am + interval '3 days',
  nacherzaehlung_fsrs = jsonb_build_object(
    'stability', 2.3065, 'difficulty', 2.11810397, 'scheduled_days', 3, 'learning_steps', 0, 'reps', 1, 'lapses', 0,
    'state', 2, 'last_review', to_char(z.am AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
FROM (
  SELECT session_id, max(zeitpunkt) AS am FROM nacherzaehlung
  WHERE text IS NOT NULL OR skizze_id IS NOT NULL GROUP BY session_id
) z
WHERE z.session_id = s.id;
--> statement-breakpoint
GRANT UPDATE (nacherzaehlung_faellig, nacherzaehlung_fsrs) ON session TO turned_app;
