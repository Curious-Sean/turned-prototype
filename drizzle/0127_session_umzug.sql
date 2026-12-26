-- Ticket 221: Eine Session zieht mit ihren Lernzielen in ein anderes Thema (src/server/session-umzug.ts). turned_app
-- ändert dafür, zu welchem Thema ein Lernziel oder Konzept gehört und auf welches Lernziel oder Konzept eine Zeile zeigt.
-- Die Fremdschlüssel enthalten person_id, ein Verweis auf Zeilen einer anderen Person bleibt ausgeschlossen.
GRANT UPDATE (thema_id, nr) ON lernziel TO turned_app;--> statement-breakpoint
GRANT UPDATE (lernziel_id) ON session_lernziel, schritt_lernziel, versuch, karteikarte TO turned_app;--> statement-breakpoint
GRANT UPDATE (konzept_id) ON bewertungspunkt TO turned_app;--> statement-breakpoint
GRANT UPDATE (thema_id) ON konzept TO turned_app;--> statement-breakpoint
-- Ein Konzept, das im neuen Thema in ein gleichnamiges aufgeht, verschwindet im alten.
GRANT DELETE ON konzept TO turned_app;
