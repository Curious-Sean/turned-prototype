ALTER TABLE "person" ADD COLUMN "gesperrt" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "passwort_zurueckgesetzt_am" timestamp with time zone;