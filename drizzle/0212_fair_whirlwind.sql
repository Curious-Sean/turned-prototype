ALTER TABLE "dokument" ADD COLUMN "bilder_fertig_am" timestamp with time zone;--> statement-breakpoint
-- Ticket 800: Der Worker setzt den Zeitpunkt. Was schon eingelesen ist, gilt als fertig, sonst stünde dort für immer "Bilder werden gelesen".
GRANT UPDATE (bilder_fertig_am) ON dokument TO turned_app;--> statement-breakpoint
UPDATE dokument SET bilder_fertig_am = now() WHERE status <> 'wird_eingelesen';
