import type { IconName } from "./icon-pfade";

/**
 * Ticket 552, entschieden am 27.12.2026 vom Gründer: Thema und Session haben überall je ein eigenes Symbol, damit niemand
 * sie verwechselt. Darum steht keines der beiden für etwas anderes.
 */
export const THEMA_SYMBOL = "book_2" as const satisfies IconName;
export const SESSION_SYMBOL = "forum" as const satisfies IconName;

/**
 * Ticket 320: das Symbol jeder Art, gleich in der Suche und im Reiter "Inhalte" der Seitenleiste. Die Symbole stehen im
 * Mockup in `SF`. "Nicht zugeordnet" und "Todos" haben dort keines, ihre Symbole gibt das Ticket vor.
 * "Sessions" hat dort "history", seit Ticket 552 das Symbol der Session.
 */
export const INHALT_SYMBOL = {
  karten: "style",
  mitschriften: "description",
  diagramme: "schema",
  quellen: "menu_book",
  dokumente: "menu_book",
  lernziele: "target",
  fehler: "error",
  sessions: SESSION_SYMBOL,
  notizen: "sticky_note_2",
  skizzen: "draw",
  todos: "checklist",
  tagebuch: "edit_note",
  nicht_zugeordnet: "folder_off",
} as const satisfies Record<string, IconName>;
