-- Ticket 86: Turny schreibt eine Abfrage als Zwischenfrage voraus. Beantwortet die Person sie, gilt sie als jetzt gestellt,
-- damit sie in der Reihenfolge der Versuche nach der letzten Abfrage im Gespräch steht.
GRANT UPDATE (gestellt_am) ON versuch TO turned_app;
