import { sitzt, type Stand, type Termin, type Themenkarte, type Weitermachen } from "../shared/schemas";
import { abstandAb, kommendeTermine } from "../shared/termine";

/** Ticket 456: was im Startkasten der Übersicht gross steht. */
export type NaechsterSchritt =
  | { art: "session"; session: Weitermachen[number] }
  | { art: "karten" }
  | { art: "thema"; thema: Themenkarte; pruefung: Termin; unsicher: number }
  | { art: "neu" };

/**
 * Die neuste angefangene Session, sonst die fälligen Karten, sonst das Thema mit der nächsten Prüfung und unsicheren
 * Lernzielen, sonst "Neue Session". `sessions` kommt vom Server, die neuste zuerst.
 */
export function naechsterSchritt(lage: {
  sessions: Weitermachen;
  faelligeKarten: number;
  themen: Themenkarte[];
  termine: Termin[];
  heute: string;
}): NaechsterSchritt {
  const [session] = lage.sessions;
  if (session) return { art: "session", session };
  if (lage.faelligeKarten > 0) return { art: "karten" };
  const [erstes] = lage.themen
    .flatMap((thema) => {
      const unsicher = Object.entries(thema.staende).reduce((n, [stand, zahl]) => (sitzt(stand as Stand) ? n : n + zahl), 0);
      const pruefung = kommendeTermine(lage.termine, thema.id, lage.heute).find((x) => x.art === "pruefung");
      return pruefung && unsicher > 0 ? [{ thema, pruefung, unsicher }] : [];
    })
    .sort((a, b) => abstandAb(a.pruefung, lage.heute).localeCompare(abstandAb(b.pruefung, lage.heute)));
  return erstes ? { art: "thema", ...erstes } : { art: "neu" };
}
