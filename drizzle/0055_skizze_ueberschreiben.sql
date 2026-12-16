-- Ticket 131: Bearbeiten überschreibt eine Skizze unter Skizzen, statt eine neue Fassung anzulegen. Der Verweis auf die
-- Vorgängerin aus 0053 entfällt. geaendert_am ist die Versionsmarke des Vorschaubilds.
ALTER TABLE "skizze" DROP CONSTRAINT "skizze_vorgaenger_fk";
--> statement-breakpoint
DROP INDEX "skizze_vorgaenger_id_idx";--> statement-breakpoint
ALTER TABLE "skizze" DROP COLUMN "vorgaenger_id";--> statement-breakpoint
ALTER TABLE "skizze" ADD COLUMN "geaendert_am" timestamp with time zone DEFAULT now() NOT NULL;
--> statement-breakpoint

-- Rechte: turned_app ändert Titel, Szene und Bild, nie unter_skizzen oder die Person. Die Regel skizze_eigene aus 0051
-- begrenzt auf die eigene Person. Die zusätzliche Regel lässt nur Skizzen unter Skizzen zu, auf die weder ein Versuch
-- noch eine Nachricht verweist: Die Skizze einer Antwort ändert sich nie.
GRANT UPDATE (titel, szene, vorschau, geaendert_am) ON skizze TO turned_app;
--> statement-breakpoint
CREATE POLICY skizze_nur_aus_notizen ON skizze AS RESTRICTIVE FOR UPDATE TO turned_app
  USING (
    unter_skizzen
    AND NOT EXISTS (SELECT 1 FROM versuch v WHERE v.skizze_id = skizze.id)
    AND NOT EXISTS (SELECT 1 FROM nachricht n WHERE n.skizze_id = skizze.id)
  );
