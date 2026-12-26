-- Ticket 275: Das Kürzel D1, D2 eines Dokuments steht als Nummer in session_dokument, statt aus der Reihenfolge berechnet
-- zu werden. So rücken die übrigen nicht nach, wenn der Papierkorb ein Dokument endgültig löscht.
ALTER TABLE "session" ADD COLUMN "dokument_nummern" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "session_dokument" ADD COLUMN "nr" integer;--> statement-breakpoint
-- Bestehende Sessions bekommen die Nummern, die sie heute zeigen: Reihenfolge wie bisher in dokumenteLesen, Dokumente im
-- Papierkorb zählen mit.
UPDATE session_dokument sd SET nr = z.nr
FROM (
  SELECT x.session_id, x.dokument_id,
         row_number() OVER (PARTITION BY x.session_id ORDER BY x.aufgenommen_am, d.hochgeladen_am, d.id) AS nr
  FROM session_dokument x JOIN dokument d ON d.id = x.dokument_id
) z
WHERE z.session_id = sd.session_id AND z.dokument_id = sd.dokument_id;
--> statement-breakpoint
UPDATE session s SET dokument_nummern = z.hoechste
FROM (SELECT session_id, max(nr) AS hoechste FROM session_dokument GROUP BY session_id) z
WHERE z.session_id = s.id;
--> statement-breakpoint
ALTER TABLE "session_dokument" ALTER COLUMN "nr" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "session_dokument" ADD CONSTRAINT "session_dokument_nr_eindeutig" UNIQUE("session_id","nr");--> statement-breakpoint
-- Der Server zählt beim Aufnehmen eines Dokuments hoch.
GRANT UPDATE (dokument_nummern) ON session TO turned_app;
