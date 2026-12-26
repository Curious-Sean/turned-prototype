import type { IconName } from "./icon-pfade";

/**
 * Ticket 320: das Symbol jeder Art, gleich in der Suche und im Reiter "Inhalte" der Seitenleiste. Die Symbole stehen im
 * Mockup in `SF`. "Nicht zugeordnet" und "Todos" haben dort keines, ihre Symbole gibt das Ticket vor.
 */
export const INHALT_SYMBOL = {
  karten: "style",
  mitschriften: "description",
  diagramme: "schema",
  quellen: "menu_book",
  dokumente: "menu_book",
  lernziele: "flag",
  fehler: "error",
  sessions: "history",
  notizen: "sticky_note_2",
  skizzen: "draw",
  todos: "checklist",
  nicht_zugeordnet: "folder_off",
} as const satisfies Record<string, IconName>;
