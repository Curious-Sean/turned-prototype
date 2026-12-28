import { z } from "zod";
import { wiederholFokusSchema, wiederholFolgeSchema, wiederholTiefeSchema } from "../shared/schemas";
import { listenkartenLaden } from "./api";
import type { Durchgangsplan } from "./Wiederholen";

// Ticket 631, entschieden am 28.12.2026 vom Gründer: Der Start im Pomodoro führt zum zuletzt offenen Lernort zurück, also
// auch in einen offenen Durchgang mit Karten. Der Browser merkt sich nur die Ids der Karten, die Texte kommen vom Server.

const SPEICHER = "turned.pomodoro.letzteKarten";
const letzteKartenSchema = z.object({
  wahl: z
    .object({ tiefe: wiederholTiefeSchema.nullable(), fokus: wiederholFokusSchema.nullable(), folge: wiederholFolgeSchema, markiert: z.boolean() })
    .nullable(),
  karten: z.array(z.uuid()),
  /** Die nächste Karte ohne Bewertung. */
  stelle: z.number().int().nonnegative(),
  zaehler: z.object({ richtig: z.number(), teilweise: z.number(), falsch: z.number() }),
});
export type LetzteKarten = z.infer<typeof letzteKartenSchema>;

export function letzteKartenLesen(): LetzteKarten | null {
  const text = localStorage.getItem(SPEICHER);
  if (text === null) return null;
  try {
    return letzteKartenSchema.parse(JSON.parse(text));
  } catch {
    return null;
  }
}

export function letzteKartenSchreiben(stand: LetzteKarten | null): void {
  if (stand === null) localStorage.removeItem(SPEICHER);
  else localStorage.setItem(SPEICHER, JSON.stringify(stand));
}

/** Der Durchgang ab der gemerkten Karte. Gelöschte Karten fallen weg. `leer`: Keine der restlichen Karten gibt es noch. */
export async function durchgangFortsetzen(stand: LetzteKarten): Promise<Durchgangsplan | "leer" | "fehler"> {
  const geladen = await listenkartenLaden();
  if (!geladen.ok) return "fehler";
  const nachId = new Map(geladen.wert.map((k) => [k.id, k]));
  const vorhanden = (ids: string[]) => ids.flatMap((id) => nachId.get(id) ?? []);
  const erledigt = vorhanden(stand.karten.slice(0, stand.stelle));
  const offen = vorhanden(stand.karten.slice(stand.stelle));
  if (offen.length === 0) return "leer";
  return { wahl: stand.wahl, karten: [...erledigt, ...offen], beginn: { stelle: erledigt.length, zaehler: stand.zaehler } };
}
