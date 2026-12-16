-- Ticket 111: Ob eine Antwort begründet ist, entscheidet der Entscheider, nicht mehr die Länge. Die Art heisst darum
-- "antwort_ohne_begruendung" statt "kurze_antwort". Bestehende Einordnungen behalten ihre Bedeutung unter dem neuen Namen.
UPDATE "lernhandlung" SET "art" = 'antwort_ohne_begruendung' WHERE "art" = 'kurze_antwort';
