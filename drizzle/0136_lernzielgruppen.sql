ALTER TABLE "lernzielplan" ADD COLUMN "gruppen" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "lernzielplan" ADD COLUMN "vorschlag_gruppen" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
GRANT UPDATE (gruppen, vorschlag_gruppen) ON lernzielplan TO turned_app;
