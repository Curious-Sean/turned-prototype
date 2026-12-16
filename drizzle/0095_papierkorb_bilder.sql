ALTER TABLE "notiz_bild" ADD COLUMN "entfernt_block" jsonb;--> statement-breakpoint
ALTER TABLE "notiz_bild" ADD COLUMN "entfernt_nach" text;--> statement-breakpoint
-- Ticket 192: Ein Bild, das die Person aus dem Text einer Notiz löscht, ist ein eigener Eintrag im Papierkorb. Der Server
-- merkt sich beim Speichern den Block und die Stelle davor, damit "Wiederherstellen" es dorthin zurücklegt.
GRANT UPDATE (entfernt_block, entfernt_nach) ON notiz_bild TO turned_app;
