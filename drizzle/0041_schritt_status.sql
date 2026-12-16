-- Ticket 95: Sind alle Lernziele eines Schritts abgeschlossen, setzt der Ablauf ihn auf "erledigt" und den nächsten offenen
-- auf "läuft". Die Policies aus 0025 gelten weiter.
GRANT UPDATE (status) ON schritt TO turned_app;
