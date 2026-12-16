-- Ticket 180: Schalter "Diese Session" im aufgeklappten Plan. Aus: Plan und Lernziele der Session sind ab.
ALTER TABLE "session" ADD COLUMN "plan_an" boolean DEFAULT true NOT NULL;--> statement-breakpoint
GRANT UPDATE (plan_an) ON session TO turned_app;
