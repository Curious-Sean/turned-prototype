ALTER TABLE "dokument" ALTER COLUMN "thema_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "dokument" ADD COLUMN "session_id" uuid;--> statement-breakpoint
ALTER TABLE "dokument" ADD CONSTRAINT "dokument_session_fk" FOREIGN KEY ("session_id","person_id") REFERENCES "public"."session"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "dokument_fingerabdruck_wartend_eindeutig" ON "dokument" USING btree ("person_id","fingerabdruck") WHERE "dokument"."thema_id" IS NULL AND "dokument"."session_id" IS NULL;--> statement-breakpoint
ALTER TABLE "dokument" ADD CONSTRAINT "dokument_fingerabdruck_session_eindeutig" UNIQUE("session_id","fingerabdruck");--> statement-breakpoint
ALTER TABLE "dokument" ADD CONSTRAINT "dokument_ein_besitzer" CHECK ("dokument"."thema_id" IS NULL OR "dokument"."session_id" IS NULL);--> statement-breakpoint

-- Ticket 68: Ein Dokument gehört einem Thema oder einer Session ohne Thema, siehe 02-datenmodell.md, "Ordnung".
-- Ohne beides wartet es auf den Start der Session. Die Fremdschlüssel tragen person_id: Postgres prüft sie ohne
-- Row-Level Security, so kann kein Dokument in Thema oder Session einer anderen Person wandern.
-- Beim Start einer Session ohne Thema und beim Zuordnen der Session zu einem Thema wechselt der Besitzer. Liegt dieselbe
-- Datei schon im Thema, zeigen Session, Markierungen und Bewertungspunkte danach auf dieses Dokument, und das der
-- Session fällt weg. Die Regeln der Row-Level Security aus 0017, 0022, 0025 und 0031 gelten weiter.
GRANT UPDATE (thema_id, session_id) ON dokument TO turned_app;
--> statement-breakpoint
GRANT DELETE ON dokument TO turned_app;
--> statement-breakpoint
GRANT UPDATE (thema_id) ON session TO turned_app;
--> statement-breakpoint
GRANT UPDATE (dokument_id) ON session_dokument TO turned_app;
--> statement-breakpoint
GRANT UPDATE (dokument_id) ON markierung TO turned_app;
--> statement-breakpoint
GRANT UPDATE (dokument_id) ON bewertungspunkt TO turned_app;
