-- Ticket 218: Der Plan der Lernziele eines Themas ist ein gemeinsamer Plan von Person und Turny, einzige Quelle ist
-- lernzielplan. Die Pfeile aus lernziel_grundlage werden dort Turnys Vorschlag. Ein Thema, dessen Plan die Person schon
-- bearbeitet hat, behält ihren Plan; jedes andere bekommt die Pfeile auch als Plan, die Reihenfolge folgt daraus
-- (schritte NULL).
ALTER TABLE "lernzielplan" ALTER COLUMN "schritte" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "lernzielplan" ADD COLUMN "vorschlag_schritte" jsonb;--> statement-breakpoint
ALTER TABLE "lernzielplan" ADD COLUMN "vorschlag_pfeile" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
UPDATE lernzielplan p SET vorschlag_pfeile = COALESCE(
  (SELECT jsonb_agg(jsonb_build_object('von', g.grundlage_id, 'nach', g.lernziel_id) ORDER BY l.nr, g.grundlage_id)
     FROM lernziel_grundlage g JOIN lernziel l ON l.id = g.lernziel_id
    WHERE l.thema_id = p.thema_id),
  '[]'::jsonb);
--> statement-breakpoint
INSERT INTO lernzielplan (person_id, thema_id, schritte, pfeile, vorschlag_schritte, vorschlag_pfeile)
SELECT t.person_id, k.thema_id, NULL, k.pfeile, NULL, k.pfeile
  FROM (SELECT l.thema_id,
               jsonb_agg(jsonb_build_object('von', g.grundlage_id, 'nach', g.lernziel_id) ORDER BY l.nr, g.grundlage_id) AS pfeile
          FROM lernziel_grundlage g JOIN lernziel l ON l.id = g.lernziel_id
         GROUP BY l.thema_id) k
  JOIN thema t ON t.id = k.thema_id
 WHERE NOT EXISTS (SELECT 1 FROM lernzielplan p WHERE p.thema_id = k.thema_id);
--> statement-breakpoint
GRANT UPDATE (vorschlag_schritte, vorschlag_pfeile) ON lernzielplan TO turned_app;
--> statement-breakpoint
ALTER TABLE "lernziel_grundlage" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "lernziel_grundlage" CASCADE;
