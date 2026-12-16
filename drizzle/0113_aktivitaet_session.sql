ALTER TABLE "aktivitaet" ADD COLUMN "session_id" uuid;--> statement-breakpoint
-- Ticket 167: Minuten je Session für die Themenseite. Row-Level Security von aktivitaet gilt, siehe 0057. turned_app
-- ordnet eine eigene Minute einer Session zu, wenn die Person in derselben Minute in eine Session wechselt.
GRANT UPDATE (session_id) ON aktivitaet TO turned_app;
--> statement-breakpoint
-- Ticket 173 setzt beim Abhaken "Kann ich" die Schritte des Lernziels auf erledigt und merkt sich den Status davor
-- (Migration 0109). Das Recht dazu fehlte, "Kann ich" scheiterte bei einem Lernziel mit Schritten. Nachgetragen mit
-- Ticket 167, dessen Test es fand. Row-Level Security von schritt gilt, siehe 0025.
GRANT UPDATE (selbst, prev_status) ON schritt TO turned_app;
