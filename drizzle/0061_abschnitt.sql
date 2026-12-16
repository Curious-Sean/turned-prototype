-- Ticket 30: Suche nach Bedeutung. Ein Abschnitt ist zum Start eine ganze Seite, mit dem Embedding von Cohere.
-- real[] statt pgvector, siehe src/server/db/schema.ts.
CREATE TABLE "abschnitt" (
	"person_id" text NOT NULL,
	"dokument_id" uuid NOT NULL,
	"nr" integer NOT NULL,
	"von" integer NOT NULL,
	"bis" integer NOT NULL,
	"embedding" real[],
	"modell" text NOT NULL,
	CONSTRAINT "abschnitt_pk" PRIMARY KEY("dokument_id","nr","von")
);
--> statement-breakpoint
ALTER TABLE "abschnitt" ADD CONSTRAINT "abschnitt_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "abschnitt" ADD CONSTRAINT "abschnitt_seite_fk" FOREIGN KEY ("dokument_id","nr") REFERENCES "public"."seite"("dokument_id","nr") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "abschnitt" ADD CONSTRAINT "abschnitt_dokument_fk" FOREIGN KEY ("dokument_id","person_id") REFERENCES "public"."dokument"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "abschnitt_person_id_idx" ON "abschnitt" USING btree ("person_id");
--> statement-breakpoint

-- Row-Level Security, siehe 0001. turned_app liest, schreibt und löscht nur Abschnitte der eigenen Person.
-- Löschen braucht das Nachholen der Embeddings, wenn es einen Abschnitt ersetzt.
ALTER TABLE abschnitt ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE abschnitt FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON abschnitt TO turned_app;
--> statement-breakpoint
CREATE POLICY abschnitt_eigene ON abschnitt TO turned_app
  USING (person_id = aktuelle_person()) WITH CHECK (person_id = aktuelle_person());
