import { z } from "zod";
import { wiederholFokusSchema, wiederholFolgeSchema, wiederholTiefeSchema } from "../shared/schemas";
import { listenkartenLaden, sessionLaden } from "./api";
import type { Durchgangsplan } from "./Wiederholen";

/** Anfang aller Namen im Speicher des Browsers. "Turned zurücksetzen" leert sie damit (Ticket 623). */
export const LERNORT_SPEICHER = "turned.pomodoro.letzte";
const SESSION = `${LERNORT_SPEICHER}Session`;
const KARTEN = `${LERNORT_SPEICHER}Karten`;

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

/** Der Durchgang ab der gemerkten Karte. Gelöschte Karten fallen weg. `leer`: Keine der restlichen Karten gibt es noch. */
async function durchgangFortsetzen(stand: LetzteKarten, laden: typeof listenkartenLaden): Promise<Durchgangsplan | "leer" | "fehler"> {
  const geladen = await laden();
  if (!geladen.ok) return "fehler";
  const nachId = new Map(geladen.wert.map((k) => [k.id, k]));
  const vorhanden = (ids: string[]) => ids.flatMap((id) => nachId.get(id) ?? []);
  const erledigt = vorhanden(stand.karten.slice(0, stand.stelle));
  const offen = vorhanden(stand.karten.slice(stand.stelle));
  if (offen.length === 0) return "leer";
  return { wahl: stand.wahl, karten: [...erledigt, ...offen], beginn: { stelle: erledigt.length, zaehler: stand.zaehler } };
}

export interface Gemerkt {
  /** Die zuletzt geöffnete Session. */
  session: string | null;
  karten: LetzteKarten | null;
  /** Seit dem Start der App war noch kein Lernort offen. Dann führt schon "Starten" bei 0:00 zurück (Ticket 388). */
  nachNeustart: boolean;
}

/** Wohin "Weiter" im Pomodoro führt. null: Es ist nichts mehr da. */
export type Ziel = { art: "session"; id: string } | { art: "durchgang"; plan: Durchgangsplan } | "fehler" | null;

export interface Lernort {
  abonnieren: (beiAenderung: () => void) => () => void;
  stand: () => Gemerkt;
  sessionGeoeffnet: (id: string) => void;
  /** Die Session ist abgeschlossen oder gelöscht. Eine andere als die gemerkte ändert nichts. */
  sessionVergessen: (id: string) => void;
  /** Der Stand des offenen Durchgangs, null am Ende. */
  kartenMerken: (stand: LetzteKarten | null) => void;
  /** Vergisst die Session, wenn es sie nicht mehr gibt oder sie abgeschlossen ist. Ohne Verbindung bleibt sie. */
  pruefen: () => Promise<void>;
  ziel: () => Promise<Ziel>;
}

function kartenAus(text: string | null): LetzteKarten | null {
  if (text === null) return null;
  try {
    return letzteKartenSchema.parse(JSON.parse(text));
  } catch {
    return null;
  }
}

/**
 * Ticket 666: der zuletzt offene Lernort, zu dem "Weiter" im Pomodoro zurückführt.
 * - Ticket 327, entschieden am 21.12.2026 vom Gründer: Es ist die zuletzt geöffnete Session. Eine abgeschlossene oder
 *   gelöschte vergisst die App.
 * - Ticket 388, entschieden am 22.12.2026 vom Gründer: Er übersteht den Neustart, im Speicher des Browsers.
 * - Ticket 631, entschieden am 28.12.2026 vom Gründer: Ein offener Durchgang mit Karten zählt wie eine Session, bis er
 *   fertig oder beendet ist oder die Person eine Session öffnet. Der Browser merkt sich nur die Ids der Karten.
 */
export function lernortErstellen(
  speicher: Pick<Storage, "getItem" | "setItem" | "removeItem"> = localStorage,
  server: { sessionLaden: typeof sessionLaden; listenkartenLaden: typeof listenkartenLaden } = { sessionLaden, listenkartenLaden },
): Lernort {
  const session = speicher.getItem(SESSION);
  const karten = kartenAus(speicher.getItem(KARTEN));
  let gemerkt: Gemerkt = { session, karten, nachNeustart: session !== null || karten !== null };
  const zuhoerer = new Set<() => void>();
  let pruefung: Promise<void> = Promise.resolve();

  const setzen = (neu: Partial<Gemerkt>) => {
    gemerkt = { ...gemerkt, ...neu };
    if (gemerkt.session === null) speicher.removeItem(SESSION);
    else speicher.setItem(SESSION, gemerkt.session);
    if (gemerkt.karten === null) speicher.removeItem(KARTEN);
    else speicher.setItem(KARTEN, JSON.stringify(gemerkt.karten));
    for (const melden of zuhoerer) melden();
  };
  const sessionVergessen = (id: string) => {
    if (gemerkt.session === id) setzen({ session: null });
  };

  return {
    abonnieren: (beiAenderung) => {
      zuhoerer.add(beiAenderung);
      return () => {
        zuhoerer.delete(beiAenderung);
      };
    },
    stand: () => gemerkt,
    sessionGeoeffnet: (id) => {
      setzen({ session: id, karten: null, nachNeustart: false });
    },
    sessionVergessen,
    kartenMerken: (stand) => {
      setzen({ karten: stand, ...(stand === null ? {} : { nachNeustart: false }) });
    },
    pruefen: () => {
      const { session: id } = gemerkt;
      if (id === null) return Promise.resolve();
      pruefung = server.sessionLaden(id).then((r) => {
        if (r.ok ? r.wert.status === "abgeschlossen" : r.status === 404) sessionVergessen(id);
      });
      return pruefung;
    },
    ziel: async () => {
      // Eine laufende Prüfung entscheidet noch, ob es die Session gibt.
      await pruefung.catch(() => undefined);
      if (gemerkt.karten !== null) {
        const plan = await durchgangFortsetzen(gemerkt.karten, server.listenkartenLaden);
        if (plan === "fehler") return "fehler";
        if (plan !== "leer") return { art: "durchgang", plan };
        setzen({ karten: null });
      }
      return gemerkt.session === null ? null : { art: "session", id: gemerkt.session };
    },
  };
}
