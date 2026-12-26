import type { InhaltEintrag, TodoPrioritaet, TodoZustand } from "./schemas";
import type { Schluessel } from "./woerterbuch";

/** Die Zustände in der Reihenfolge, in der ein Klick auf den Ring weiterschaltet. Nach "erledigt" kommt wieder "offen". */
export const TODO_ZUSTAENDE = ["offen", "in_bearbeitung", "erledigt"] as const satisfies readonly TodoZustand[];

/** Die Todo-Prioritäten von hoch bis keine, so stehen sie in der Liste und in der Auswahl. */
export const TODO_PRIORITAETEN = ["hoch", "normal", "niedrig", "keine"] as const satisfies readonly TodoPrioritaet[];

/** Der Zustand nach einem Klick auf den Ring, wie bei TaskNotes. */
export function naechsterZustand(zustand: TodoZustand): TodoZustand {
  return TODO_ZUSTAENDE[(TODO_ZUSTAENDE.indexOf(zustand) + 1) % TODO_ZUSTAENDE.length] ?? "offen";
}

/** Farben aus TaskNotes, `src/settings/defaults.ts` (MIT), geprüft am 12.12.2026, siehe Ticket 108. */
export const ZUSTAND_FARBE: Record<TodoZustand, string> = {
  offen: "#808080",
  in_bearbeitung: "#0066cc",
  erledigt: "#00aa00",
};
export const PRIORITAET_FARBE: Record<TodoPrioritaet, string> = {
  keine: "#cccccc",
  niedrig: "#00aa00",
  normal: "#ffaa00",
  hoch: "#ff0000",
};

export const ZUSTAND_TEXT: Record<TodoZustand, Schluessel> = {
  offen: "todo.zustand.offen",
  in_bearbeitung: "todo.zustand.in_bearbeitung",
  erledigt: "todo.zustand.erledigt",
};
export const PRIORITAET_TEXT: Record<TodoPrioritaet, Schluessel> = {
  keine: "todo.prioritaet.keine",
  niedrig: "todo.prioritaet.niedrig",
  normal: "todo.prioritaet.normal",
  hoch: "todo.prioritaet.hoch",
};

/**
 * Die Todo-Liste in ihrer Reihenfolge: Offenes vor Erledigtem, darin nach Todo-Priorität von hoch bis keine, dann
 * nach Fälligkeit, früheste zuerst und ohne Datum zuletzt. Sonst bleibt die Reihenfolge des Anlegens.
 * Entschieden nach Rückfrage bei Fable, Ticket 108.
 */
export function todosOrdnen(todos: InhaltEintrag[]): InhaltEintrag[] {
  const rang = (e: InhaltEintrag) => TODO_PRIORITAETEN.indexOf(e.todo?.todoPrioritaet ?? "keine");
  const erledigt = (e: InhaltEintrag) => (e.todo?.zustand === "erledigt" ? 1 : 0);
  // Ohne Datum zuletzt. Am selben Tag steht ganztägig ("") vor einer Uhrzeit.
  const wann = (e: InhaltEintrag) => (e.todo?.faellig ? `${e.todo.faellig} ${e.todo.uhrzeit ?? ""}` : null);
  const frueher = (a: InhaltEintrag, b: InhaltEintrag) => {
    const x = wann(a);
    const y = wann(b);
    if (x === y) return 0;
    if (x === null) return 1;
    if (y === null) return -1;
    return x < y ? -1 : 1;
  };
  return [...todos].sort((a, b) => erledigt(a) - erledigt(b) || rang(a) - rang(b) || frueher(a, b));
}

/**
 * Ticket 360 (04-oberflaeche.md, "Tages-Todos", "Nach dem vierten Zurückholen"): was Turned beim `n`-ten Zurückholen
 * eines Tages-Todos tut. `anpassen` und `aufteilen_frage` holen es zurück und fragen danach. `aufteilen_pflicht` holt es
 * nicht zurück: Die Person teilt es in mindestens zwei kleinere Tages-Todos auf, sonst bleibt es grau.
 */
export type StufeBeimZurueckholen = "frei" | "anpassen" | "aufteilen_frage" | "aufteilen_pflicht";

/** Ab diesem Zurückholen geht es nur noch über das Aufteilen. */
export const AUFTEILEN_PFLICHT_AB = 6;

export function stufeBeimZurueckholen(n: number): StufeBeimZurueckholen {
  if (n >= AUFTEILEN_PFLICHT_AB) return "aufteilen_pflicht";
  if (n === 5) return "aufteilen_frage";
  if (n === 4) return "anpassen";
  return "frei";
}
