import type { Zitat, ZitatQuelle } from "./schemas";

// Ticket 263: Zitate, wie das Modell sie liest (03-lernablauf.md, "Text anstreichen").

/** Die Quelle eines Zitats in Worten, für das Modell. */
function quelleFuerModell(q: ZitatQuelle): string {
  switch (q.art) {
    case "turny":
      return "einer Antwort von Turny";
    case "du":
      return "einer eigenen Nachricht der Person";
    case "dokument":
      return `dem Dokument${q.name ? ` "${q.name}"` : ""}${q.seite === undefined ? "" : `, Seite ${String(q.seite)}`}`;
    case "notiz":
      return `der Notiz${q.name ? ` "${q.name}"` : ""}`;
    case "mitschrift":
      return "der Mitschrift";
  }
}

/**
 * Die Nachricht der Person, wie das Modell sie liest: zuerst jedes Zitat mit seiner Quelle, dann ihr eigener Text. Ohne
 * Zitate bleibt der Text, wie er ist.
 */
export function mitZitaten(text: string, zitate: Zitat[]): string {
  if (zitate.length === 0) return text;
  const bloecke = zitate.map(
    (z) => `Die Person zitiert aus ${quelleFuerModell(z.quelle)}:\n${z.text.split("\n").map((zeile) => `> ${zeile}`).join("\n")}`,
  );
  return `${bloecke.join("\n\n")}\n\nDazu schreibt die Person:\n${text}`;
}
