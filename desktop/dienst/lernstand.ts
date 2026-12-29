// Ticket 611: Der Dienst rechnet den Stand des Lernzeitziels aus und hinterlegt ihn für die Erinnerung.
import { renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { alsTag, LERNSTAND_DATEI, type Lernstand } from "./lernstand-datei";

/** Eine Minute Spielraum für die laufende Minute, eine für den Takt der Meldungen (src/web/aktiveMinuten.ts). */
const SPIELRAUM_MINUTEN = 2;

/**
 * Bis zu welchem Tag das Lernzeitziel als erreicht gilt. Ein Ziel pro Tag gilt für heute, eines pro Woche bis Sonntag.
 * Ein offenes Ziel pro Woche nennt keinen Anteil für heute, darum genügt dort, dass die Person heute gelernt hat.
 */
export function zielErreichtBis(ziel: { art: "tag" | "woche"; minuten: number }, gelernt: { heute: number; woche: number }, jetzt: Date): string | null {
  if (ziel.art === "woche" && gelernt.woche >= ziel.minuten) {
    // Jahr, Monat und Tag alle vom Montag: Liegt er im Vormonat, fiele das Ende sonst einen Monat zu spät (Ticket 632).
    const montag = wochenbeginn(jetzt);
    return alsTag(new Date(montag.getFullYear(), montag.getMonth(), montag.getDate() + 6));
  }
  return gelernt.heute >= (ziel.art === "tag" ? ziel.minuten : 1) ? alsTag(jetzt) : null;
}

/**
 * Ticket 661: dasselbe, wenn nur der Plan zählt. An Tagen ohne Lerntermin ist nichts offen. Der Stand gilt darum bis zum Tag
 * vor dem nächsten Lerntermin, auch wenn Turned dazwischen nicht läuft.
 */
export function planErreichtBis(plan: { offen: boolean; naechster: string | null }): string | null {
  if (plan.offen) return null;
  if (plan.naechster === null) return "9999-12-31";
  const [jahr = 0, monat = 1, tag = 1] = plan.naechster.split("-").map(Number);
  return alsTag(new Date(jahr, monat - 1, tag - 1));
}

/** Montag 00:00 nach der Uhr dieses Computers. */
function wochenbeginn(jetzt: Date): Date {
  return new Date(jetzt.getFullYear(), jetzt.getMonth(), jetzt.getDate() - ((jetzt.getDay() + 6) % 7));
}

/**
 * Hinterlegt den Stand der Person, die zuletzt gelernt hat, und sagt, ob gerade jemand lernt. Minuten zählen wie in der
 * Ansicht "Streak" (src/server/profil.ts), die Tage aber nach der Uhr dieses Computers. Eine Pause im Pomodoro zählt zur
 * Session, obwohl sie keine Minuten meldet.
 */
export async function lernstandHinterlegen(url: string, daten: string, jetzt = new Date()): Promise<{ sessionOffen: boolean }> {
  const db = new pg.Client({ connectionString: url, connectionTimeoutMillis: 3000, query_timeout: 3000 });
  await db.connect();
  try {
    const { rows } = await db.query<{ id: string; sprache: "de" | "en"; art: "tag" | "woche"; minuten: number; heute: number; woche: number; wahl: "routine" | "plan" | null }>(
      `SELECT p.sprache, p.lernzeitziel_art AS art, p.lernzeitziel_minuten AS minuten, p.ziel_wahl AS wahl, p.id,
         (SELECT count(*)::int FROM aktivitaet a WHERE a.person_id = p.id AND a.minute >= $1) AS heute,
         (SELECT count(*)::int FROM aktivitaet a WHERE a.person_id = p.id AND a.minute >= $2) AS woche
       FROM person p ORDER BY (SELECT max(minute) FROM aktivitaet a WHERE a.person_id = p.id) DESC NULLS LAST LIMIT 1`,
      [new Date(jetzt.getFullYear(), jetzt.getMonth(), jetzt.getDate()), wochenbeginn(jetzt)],
    );
    const p = rows[0];
    const bis = async (person: NonNullable<typeof p>) => {
      if (person.wahl !== "plan") return zielErreichtBis(person, person, jetzt);
      const plan = await db.query<{ offen: boolean; naechster: string | null }>(
        `SELECT coalesce(bool_or(tag = $3::date AND gelernt < geplant), false) AS offen,
           to_char(min(tag) FILTER (WHERE tag > $3::date), 'YYYY-MM-DD') AS naechster
         FROM plantage($1, $2, $3::date, $3::date + 730)`,
        [person.id, Intl.DateTimeFormat().resolvedOptions().timeZone, alsTag(jetzt)],
      );
      return plan.rows[0] ? planErreichtBis(plan.rows[0]) : null;
    };
    const stand: Lernstand = p ? { zielErreichtBis: await bis(p), sprache: p.sprache } : { zielErreichtBis: null, sprache: null };
    const datei = join(daten, LERNSTAND_DATEI);
    writeFileSync(`${datei}.neu`, JSON.stringify(stand));
    renameSync(`${datei}.neu`, datei);
    const offen = await db.query<{ offen: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM aktivitaet a JOIN person p ON p.id = a.person_id LEFT JOIN session s ON s.id = a.session_id
         WHERE a.lernen AND (s.id IS NULL OR s.status = 'laeuft')
           AND a.minute >= $1::timestamptz - make_interval(mins => $2::int + CASE WHEN s.id IS NULL THEN 0 ELSE p.pomodoro_pause END)
       ) AS offen`,
      [jetzt, SPIELRAUM_MINUTEN],
    );
    return { sessionOffen: offen.rows[0]?.offen === true };
  } finally {
    await db.end();
  }
}
