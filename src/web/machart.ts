import { machartSchema, type Machart } from "../shared/schemas";

// Ticket 604: Vorgewählt ist die zuletzt benutzte Machart, beim ersten Mal "schnell". Sie gilt auch für eine getippte Bitte.

const SPEICHER = "turned.diagramm.machart";

export function machartLesen(): Machart {
  return machartSchema.catch("schnell").parse(localStorage.getItem(SPEICHER));
}

export function machartMerken(machart: Machart): void {
  localStorage.setItem(SPEICHER, machart);
}
