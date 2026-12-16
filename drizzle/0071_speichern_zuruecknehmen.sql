-- Ticket 157: "Speichern" im Gespräch ist ein Umschalter. Ein zweiter Klick nimmt das Speichern zurück und löscht, was
-- der erste angelegt hat: die Notiz aus einer Antwort, die Diagramme aus einer Antwort, die Kopie einer Antwort-Skizze.
-- Rechte: turned_app löscht darum Zeilen der eigenen Person (Regeln notiz_eigene, diagramm_eigene, skizze_eigene). Die
-- zusätzlichen Regeln lassen nur zu, was aus "Speichern" im Gespräch stammt. Selbst angelegte Notizen, Diagramme und
-- Skizzen und die Skizze einer Antwort löscht turned_app nicht; das kommt mit dem Papierkorb (Ticket 99).
GRANT DELETE ON notiz TO turned_app;
--> statement-breakpoint
CREATE POLICY notiz_loeschen_nur_aus_antwort ON notiz AS RESTRICTIVE FOR DELETE TO turned_app
  USING (herkunft_nachricht_id IS NOT NULL);
--> statement-breakpoint
-- Die Bilder einer Notiz gehen über den Fremdschlüssel mit ihr (notiz_bild_notiz_fk, ON DELETE CASCADE), dafür braucht
-- turned_app kein eigenes Recht. Ihre Dateien löscht der Server danach aus der Ablage.
GRANT DELETE ON diagramm TO turned_app;
--> statement-breakpoint
CREATE POLICY diagramm_loeschen_nur_aus_antwort ON diagramm AS RESTRICTIVE FOR DELETE TO turned_app
  USING (herkunft_nachricht_id IS NOT NULL);
--> statement-breakpoint
GRANT DELETE ON skizze TO turned_app;
--> statement-breakpoint
CREATE POLICY skizze_loeschen_nur_kopie ON skizze AS RESTRICTIVE FOR DELETE TO turned_app
  USING (kopie_von IS NOT NULL);
