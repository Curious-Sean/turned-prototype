import { sitzt, type Lernziel, type Lernzielplan, type Stand, type Termin, type Themenkarte, type Weitermachen } from "../shared/schemas";
import { abstandAb, kommendeTermine } from "../shared/termine";
import { planStand } from "./lernzielplan";

/** Ticket 456: was im Startkasten der Übersicht gross steht, seit Ticket 570 auch auf der Themenseite. */
export type NaechsterSchritt =
  | { art: "session"; session: Weitermachen[number] }
  | { art: "karten" }
  | { art: "erste" }
  | { art: "thema"; thema: Themenkarte; pruefung: Termin; unsicher: number }
  | { art: "neu" };

/**
 * Die neuste angefangene Session, sonst die fälligen Karten, sonst vor der ersten Session immer diese (Ticket 778), sonst
 * das Thema mit der nächsten Prüfung und unsicheren Lernzielen, sonst "Neue Session". `sessions` kommt vom Server, die
 * neuste zuerst. Ticket 570, entschieden am 27.12.2026 vom Gründer: Eine angefangene Session steht immer zuoberst, auch
 * eine alte.
 */
export function naechsterSchritt(lage: {
  sessions: Weitermachen;
  faelligeKarten: number;
  /** Die Person hat noch nie eine Session gestartet, auf der Themenseite keine in diesem Thema. */
  nochKeineSession: boolean;
  themen: Themenkarte[];
  termine: Termin[];
  heute: string;
}): NaechsterSchritt {
  const [session] = lage.sessions;
  if (session) return { art: "session", session };
  if (lage.faelligeKarten > 0) return { art: "karten" };
  if (lage.nochKeineSession) return { art: "erste" };
  const [erstes] = lage.themen
    .flatMap((thema) => {
      const unsicher = Object.entries(thema.staende).reduce((n, [stand, zahl]) => (sitzt(stand as Stand) ? n : n + zahl), 0);
      const pruefung = kommendeTermine(lage.termine, thema.id, lage.heute).find((x) => x.art === "pruefung");
      return pruefung && unsicher > 0 ? [{ thema, pruefung, unsicher }] : [];
    })
    .sort((a, b) => abstandAb(a.pruefung, lage.heute).localeCompare(abstandAb(b.pruefung, lage.heute)));
  return erstes ? { art: "thema", ...erstes } : { art: "neu" };
}

/**
 * Ticket 570: die Lernziele, die noch nicht sitzen und deren Grundlagen alle sitzen, in der Reihenfolge des Plans, dann der
 * Liste. Ein Pfeil rückwärts zählt nicht: Die Person hat das Lernziel im Plan vor seine Grundlage gesetzt.
 */
export function lernbareZiele(ziele: Lernziel[], plan: Lernzielplan | null): Lernziel[] {
  const { schritte, pfeile } = planStand(ziele, plan);
  const schrittVon = (id: string) => schritte[id] ?? Number.MAX_SAFE_INTEGER;
  const rueckwaerts = (p: { von: string; nach: string }) => schritte[p.nach] != null && schrittVon(p.von) > schrittVon(p.nach) && schritte[p.von] != null;
  const offen = new Set(ziele.filter((z) => !sitzt(z.stand)).map((z) => z.id));
  return ziele
    .filter((z) => offen.has(z.id) && !pfeile.some((p) => p.nach === z.id && offen.has(p.von) && !rueckwaerts(p)))
    .sort((a, b) => schrittVon(a.id) - schrittVon(b.id));
}
