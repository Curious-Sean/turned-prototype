ALTER TABLE "notiz" DROP CONSTRAINT "notiz_ein_ort";--> statement-breakpoint
ALTER TABLE "session" DROP CONSTRAINT "session_thema_oder_ordner";--> statement-breakpoint
ALTER TABLE "ordner" ADD COLUMN "thema_id" uuid;--> statement-breakpoint
ALTER TABLE "skizze" ADD COLUMN "ordner_id" uuid;--> statement-breakpoint
ALTER TABLE "ordner" ADD CONSTRAINT "ordner_thema_fk" FOREIGN KEY ("thema_id","person_id") REFERENCES "public"."thema"("id","person_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skizze" ADD CONSTRAINT "skizze_ordner_fk" FOREIGN KEY ("ordner_id","person_id") REFERENCES "public"."ordner"("id","person_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ordner_thema_id_idx" ON "ordner" USING btree ("thema_id");
--> statement-breakpoint
GRANT UPDATE (ordner_id) ON skizze TO turned_app;
--> statement-breakpoint

-- Ticket 577: Eine Zeile liegt nur in einem Ordner desselben Themas, ohne Thema nur in einem gewöhnlichen Ordner. Das
-- Argument nennt die Spalte mit dem Ordner. Tabellen ohne `thema_id` (thema selbst) gelten als ohne Thema. Der Code
-- 23503 ist der eines Fremdschlüssels, der Server antwortet darauf mit "nicht gefunden". Beim endgültigen Löschen leert
-- ein Fremdschlüssel `thema_id`, das ist keine Ablage und wird nicht geprüft (pg_trigger_depth).
CREATE FUNCTION ordner_im_selben_thema() RETURNS trigger
  LANGUAGE plpgsql SET search_path = public, pg_temp
  AS $$
DECLARE
  zeile jsonb := to_jsonb(NEW);
BEGIN
  IF pg_trigger_depth() = 1 AND EXISTS (
    SELECT 1 FROM ordner o WHERE o.id = (zeile->>TG_ARGV[0])::uuid
      AND o.thema_id IS DISTINCT FROM (zeile->>'thema_id')::uuid
  ) THEN
    RAISE EXCEPTION 'Der Ordner gehört nicht zum Thema der Zeile' USING ERRCODE = '23503';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER ordner_im_selben_thema BEFORE INSERT OR UPDATE OF thema_id, ordner_id ON session
  FOR EACH ROW WHEN (NEW.ordner_id IS NOT NULL) EXECUTE FUNCTION ordner_im_selben_thema('ordner_id');
--> statement-breakpoint
CREATE TRIGGER ordner_im_selben_thema BEFORE INSERT OR UPDATE OF thema_id, ordner_id ON notiz
  FOR EACH ROW WHEN (NEW.ordner_id IS NOT NULL) EXECUTE FUNCTION ordner_im_selben_thema('ordner_id');
--> statement-breakpoint
CREATE TRIGGER ordner_im_selben_thema BEFORE INSERT OR UPDATE OF thema_id, ordner_id ON todo
  FOR EACH ROW WHEN (NEW.ordner_id IS NOT NULL) EXECUTE FUNCTION ordner_im_selben_thema('ordner_id');
--> statement-breakpoint
CREATE TRIGGER ordner_im_selben_thema BEFORE INSERT OR UPDATE OF thema_id, ordner_id ON dokument
  FOR EACH ROW WHEN (NEW.ordner_id IS NOT NULL) EXECUTE FUNCTION ordner_im_selben_thema('ordner_id');
--> statement-breakpoint
CREATE TRIGGER ordner_im_selben_thema BEFORE INSERT OR UPDATE OF ordner_id ON thema
  FOR EACH ROW WHEN (NEW.ordner_id IS NOT NULL) EXECUTE FUNCTION ordner_im_selben_thema('ordner_id');
--> statement-breakpoint
CREATE TRIGGER ordner_im_selben_thema BEFORE INSERT OR UPDATE OF thema_id, oberordner_id ON ordner
  FOR EACH ROW WHEN (NEW.oberordner_id IS NOT NULL) EXECUTE FUNCTION ordner_im_selben_thema('oberordner_id');
