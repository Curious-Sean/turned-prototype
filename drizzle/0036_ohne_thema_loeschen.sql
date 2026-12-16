-- Ticket 81: Die Person löscht ein Dokument unter "Ohne Thema" (02-datenmodell.md, "Ordnung"). Ticket 74 hatte das
-- Recht entzogen (0034). Die Regel dokument_eigene aus 0017 gilt für jeden Befehl, so löscht die App nur Dokumente der
-- eigenen Person. Seiten, Bildbeschreibungen, Markierungen und Einträge in session_dokument fallen mit dem Dokument
-- weg, Bewertungspunkte verlieren den Verweis (Fremdschlüssel aus 0017, 0019, 0022, 0025 und 0031). Nur besitz.ts
-- löscht, und nur Dokumente ohne Thema.
GRANT DELETE ON dokument TO turned_app;
