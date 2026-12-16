ALTER TABLE "aenderung" ADD COLUMN "bloecke_vorher" jsonb;--> statement-breakpoint
ALTER TABLE "aenderung" ADD COLUMN "bloecke_nachher" jsonb;--> statement-breakpoint
ALTER TABLE "aenderung" ADD COLUMN "anker" text;--> statement-breakpoint
ALTER TABLE "mitschrift" ADD COLUMN "fassung" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "mitschrift" ADD COLUMN "angehaengt" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "mitschrift" ADD COLUMN "anfaenge" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "notiz" ADD COLUMN "mitschrift_id" uuid;--> statement-breakpoint
ALTER TABLE "notiz" ADD CONSTRAINT "notiz_mitschrift_fk" FOREIGN KEY ("mitschrift_id","person_id") REFERENCES "public"."mitschrift"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notiz" ADD CONSTRAINT "notiz_mitschrift_eindeutig" UNIQUE("mitschrift_id");--> statement-breakpoint
ALTER TABLE "notiz" ADD CONSTRAINT "notiz_mitschrift_ohne_ort" CHECK ("notiz"."mitschrift_id" IS NULL OR ("notiz"."thema_id" IS NULL AND "notiz"."ordner_id" IS NULL));--> statement-breakpoint
GRANT UPDATE (fassung, angehaengt, anfaenge) ON mitschrift TO turned_app;