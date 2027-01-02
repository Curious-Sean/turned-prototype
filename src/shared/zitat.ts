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
    (z, i) => `${text.includes(zitatmarke(i + 1)) ? `${zitatmarke(i + 1)}: ` : ""}Die Person zitiert aus ${quelleFuerModell(z.quelle)}:\n${z.text.split("\n").map((zeile) => `> ${zeile}`).join("\n")}`,
  );
  return `${bloecke.join("\n\n")}\n\nDazu schreibt die Person:\n${text}`;
}

// Ticket 766: Im Text steht ein Zitat als Marke "[Zitat 1]", an der Stelle, an der die Person es eingefügt hat. Die
// Oberfläche zeigt die Marke als Kärtchen. Der Wortlaut liegt daneben in `zitate`, an der Stelle der Nummer.

export const zitatmarke = (nr: number) => `[Zitat ${String(nr)}]`;

/** Der Text in Teilen: Text oder die Nummer eines Zitats ab 1. Eine Marke ohne Zitat bleibt Text. */
export function zitatteile(text: string, zitate: Zitat[]): (string | number)[] {
  return text
    .split(/(\[Zitat \d+\])/)
    .map((teil) => {
      const nr = Number(/^\[Zitat (\d+)\]$/.exec(teil)?.[1] ?? 0);
      return zitate[nr - 1] ? nr : teil;
    })
    .filter((teil) => teil !== "");
}

/**
 * Text und Zitate, wie sie an den Server gehen: nur die Zitate, die noch im Text stehen, neu nummeriert ab 1. `nummern`
 * nennt zu jedem die Nummer davor.
 */
export function zitateFuerSenden(text: string, alle: Zitat[]): { text: string; zitate: Zitat[]; nummern: number[] } {
  const teile = zitatteile(text, alle);
  const nummern = [...new Set(teile.filter((teil) => typeof teil === "number"))];
  return {
    text: teile.map((teil) => (typeof teil === "number" ? zitatmarke(nummern.indexOf(teil) + 1) : teil)).join(""),
    zitate: nummern.flatMap((nr) => alle[nr - 1] ?? []),
    nummern,
  };
}

/** Der Text mit den Nummern von vor dem Senden. */
export function mitAltenNummern(text: string, nummern: number[]): string {
  return text.replace(/\[Zitat (\d+)\]/g, (marke, nr: string) => {
    const alt = nummern[Number(nr) - 1];
    return alt === undefined ? marke : zitatmarke(alt);
  });
}

/** Der Text mit dem Wortlaut der Zitate in Anführungszeichen, für Felder ohne Kärtchen. */
export function zitateAusgeschrieben(text: string, zitate: Zitat[]): string {
  return zitatteile(text, zitate)
    .map((teil) => (typeof teil === "number" ? `"${zitate[teil - 1]?.text ?? ""}"` : teil))
    .join("");
}
