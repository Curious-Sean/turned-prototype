-- Ticket 324: 0143 legte die Spalte "socken_anzeigen" an, aber ohne Recht für turned_app. PATCH /api/ich gab darum 500,
-- sobald die Person "Socken anzeigen" umschaltete. Rechte auf person gelten je Spalte, siehe 0001.
GRANT UPDATE (socken_anzeigen) ON person TO turned_app;
