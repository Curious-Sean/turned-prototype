CREATE TABLE "chatgpt_zugang" (
	"person_id" text PRIMARY KEY NOT NULL,
	"stand" text NOT NULL,
	"client_id" text NOT NULL,
	"geheimnis" text NOT NULL,
	"modelle" jsonb NOT NULL,
	"modell_gut" text,
	"modell_guenstig" text,
	"ergebnisse" jsonb NOT NULL,
	"geprueft_am" timestamp with time zone,
	"geaendert_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "chatgpt_zugang" ADD CONSTRAINT "chatgpt_zugang_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Ticket 584, ADR 0014: Row-Level Security wie bei eigener_schluessel (0076). Jede Person meldet sich mit ihrem eigenen Konto an.
ALTER TABLE chatgpt_zugang ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE chatgpt_zugang FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON chatgpt_zugang TO turned_app;
--> statement-breakpoint
CREATE POLICY chatgpt_zugang_eigene ON chatgpt_zugang TO turned_app
  USING (person_id = aktuelle_person())
  WITH CHECK (person_id = aktuelle_person());
