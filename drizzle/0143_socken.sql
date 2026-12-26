-- Ticket 307: fertige Socken mit Zeitpunkt für die Heatmap, und die Einstellung "Socken anzeigen", Standard aus.
CREATE TABLE "socke" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"fertig_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "socken_anzeigen" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "socke" ADD CONSTRAINT "socke_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

-- Ticket 307. Row-Level Security, siehe 0001. turned_app liest und legt nur Socken der eigenen Person an.
ALTER TABLE socke ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE socke FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON socke TO turned_app;
--> statement-breakpoint
CREATE POLICY socke_eigene ON socke TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
