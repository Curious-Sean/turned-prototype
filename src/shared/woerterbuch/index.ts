import type { Sprache } from "../schemas";
import { de, type Schluessel } from "./de";
import { en } from "./en";

export type { Schluessel };

const woerterbuecher: Record<Sprache, Record<Schluessel, string>> = { de, en };

/** Holt den Text zu `schluessel` und setzt Platzhalter wie {benutzername} ein. */
export function uebersetzen(sprache: Sprache, schluessel: Schluessel, werte: Record<string, string> = {}): string {
  return woerterbuecher[sprache][schluessel].replace(/\{(\w+)\}/g, (ganz, name: string) => werte[name] ?? ganz);
}
