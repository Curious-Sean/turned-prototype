ALTER TABLE "lernziel" ALTER COLUMN "thema_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "lernziel" ADD COLUMN "session_id" uuid;--> statement-breakpoint
ALTER TABLE "lernziel" ADD CONSTRAINT "lernziel_session_fk" FOREIGN KEY ("session_id","person_id") REFERENCES "public"."session"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lernziel_session_id_idx" ON "lernziel" USING btree ("session_id");--> statement-breakpoint
ALTER TABLE "lernziel" ADD CONSTRAINT "lernziel_nr_in_session_eindeutig" UNIQUE("session_id","nr");--> statement-breakpoint
ALTER TABLE "lernziel" ADD CONSTRAINT "lernziel_thema_oder_session" CHECK (("lernziel"."thema_id" IS NULL) <> ("lernziel"."session_id" IS NULL));--> statement-breakpoint
-- Ticket 292, ADR 0011: Ein Lernziel einer Session ohne Thema verschwindet mit seiner Session in den Papierkorb, wie ein
-- Konzept (Migration 0096). Seine Karteikarten folgen über karteikarte_thema_papierkorb.
DROP POLICY lernziel_papierkorb ON lernziel;
--> statement-breakpoint
CREATE POLICY lernziel_papierkorb ON lernziel AS RESTRICTIVE FOR SELECT TO turned_app
  USING ((lernziel.thema_id IS NULL OR EXISTS (SELECT 1 FROM thema x WHERE x.id = lernziel.thema_id)) AND (lernziel.session_id IS NULL OR EXISTS (SELECT 1 FROM session x WHERE x.id = lernziel.session_id)));
--> statement-breakpoint
-- Für Ticket 268: Zieht die Person eine Session aus ihrem Thema, wandern ihre Lernziele zur Session.
GRANT UPDATE (session_id) ON lernziel TO turned_app;
