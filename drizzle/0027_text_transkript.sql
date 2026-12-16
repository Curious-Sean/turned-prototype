-- Ticket 52: .txt und .md sind Text. Transkript sind sie nur, wenn die Person es beim Upload angibt, dann mit
-- Zeitstempelformat. Jede Seite hält alle ihre Zeitmarken mit Stelle im Seitentext, nicht nur die erste.
ALTER TABLE "dokument" ADD COLUMN "zeitstempelformat" text;--> statement-breakpoint
ALTER TABLE "dokument" ADD COLUMN "zeitstempel_beispiel" text;--> statement-breakpoint
ALTER TABLE "seite" ADD COLUMN "zeitmarken" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- Früher eingelesene .txt und .md galten als Transkript, hatten aber nie Zeitmarken. Jetzt sind sie Text.
UPDATE "dokument" SET "art" = 'text' WHERE "art" = 'transkript' AND lower("dateiname") ~ '\.(txt|md)$';
