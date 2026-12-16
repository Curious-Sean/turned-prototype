-- Ticket 156: Ein Versuch beim Wiederholen gehört zu keiner Session. Die Row-Level Security prüft nur die Person.
ALTER TABLE "versuch" ALTER COLUMN "session_id" DROP NOT NULL;
