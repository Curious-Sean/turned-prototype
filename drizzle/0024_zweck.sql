-- Ticket 58: Die Wahl Prüfung, Praxis oder beides heisst im Glossar "Zweck". Umbenennen statt neu anlegen, so bleiben
-- die Werte bestehender Themen erhalten.
ALTER TABLE "thema" RENAME COLUMN "startwahl" TO "zweck";