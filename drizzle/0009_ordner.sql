-- Ticket 06: Ordner, die die Person selbst anlegt und umbenennt.
CREATE TABLE "ordner" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"name" text NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ordner" ADD CONSTRAINT "ordner_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ordner_person_id_idx" ON "ordner" USING btree ("person_id");--> statement-breakpoint

-- Row-Level Security, siehe 0001. turned_app liest, legt an und benennt nur Ordner der eigenen Person um.
ALTER TABLE ordner ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE ordner FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON ordner TO turned_app;
--> statement-breakpoint
GRANT UPDATE (name) ON ordner TO turned_app;
--> statement-breakpoint
CREATE POLICY ordner_eigene ON ordner TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
