-- Ticket 152: Diagramme unter Inhalte. "Eigenes Diagramm" legt eines an, "Speichern" unter einer Antwort mit Diagramm
-- (Ticket 104) legt eines pro Diagramm der Antwort an und merkt sich Antwort und Stelle.
CREATE TABLE "diagramm" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"titel" text DEFAULT '' NOT NULL,
	"mermaid" text NOT NULL,
	"herkunft_nachricht_id" uuid,
	"herkunft_stelle" integer DEFAULT 0 NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"geaendert_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "diagramm_id_person_id_eindeutig" UNIQUE("id","person_id"),
	CONSTRAINT "diagramm_herkunft_eindeutig" UNIQUE("herkunft_nachricht_id","herkunft_stelle")
);
--> statement-breakpoint
ALTER TABLE "diagramm" ADD CONSTRAINT "diagramm_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diagramm" ADD CONSTRAINT "diagramm_herkunft_fk" FOREIGN KEY ("herkunft_nachricht_id","person_id") REFERENCES "public"."nachricht"("id","person_id") ON DELETE set null ("herkunft_nachricht_id") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "diagramm_person_id_idx" ON "diagramm" USING btree ("person_id","angelegt_am");
--> statement-breakpoint

-- Beim Fremdschlüssel setzt das Löschen nur die eine Spalte leer, person_id bleibt. Von Hand ergänzt wie in 0051.

-- Row-Level Security, siehe 0001. turned_app liest, legt an und ändert Titel und Code nur bei Diagrammen der eigenen
-- Person. Löschen kommt mit dem Papierkorb (Ticket 99).
ALTER TABLE diagramm ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE diagramm FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON diagramm TO turned_app;
--> statement-breakpoint
GRANT UPDATE (titel, mermaid, geaendert_am) ON diagramm TO turned_app;
--> statement-breakpoint
CREATE POLICY diagramm_eigene ON diagramm TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
