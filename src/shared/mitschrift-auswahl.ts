import type { Auswahlstelle, NotizBlock } from "./schemas";
import type { Zeichenbereich } from "./seitentext";

// Ticket 201: Was die Person in der Mitschrift anstreicht, rastet ein: im Absatz auf ganze Sätze, in der Tabelle auf ganze
// Zellen, überall sonst auf den ganzen Block (03-lernablauf.md, "Neu ordnen"). Browser und Server zählen Sätze und Zellen
// mit demselben Code, darum schickt der Browser nur ihre Nummern.

/** Steht im Text eines Blocks für einen Teil ohne eigenen Text, etwa einen Link auf eine Notiz. Zählt als ein Zeichen, wie im Editor. */
export const OHNE_TEXT = "\uFFFC";

/** Der Text eines Blocks oder einer Zelle, so gezählt wie im Editor. */
export function inlineText(content: unknown): string {
  if (!Array.isArray(content)) return "";
  return content
    .map((teil: unknown) => {
      const t = teil as { type?: unknown; text?: unknown; content?: unknown } | null;
      if (typeof t?.text === "string") return t.text;
      return t?.type === "link" ? inlineText(t.content) : OHNE_TEXT;
    })
    .join("");
}

/** Der Teil des Inline-Inhalts zwischen zwei Stellen in `inlineText`, mit seiner Auszeichnung. */
export function inlineAusschnitt(content: unknown, von: number, bis: number): unknown[] {
  if (!Array.isArray(content)) return [];
  let stelle = 0;
  return content.flatMap((teil: unknown): unknown[] => {
    const laenge = inlineText([teil]).length;
    const a = Math.max(0, von - stelle);
    const b = Math.min(laenge, bis - stelle);
    stelle += laenge;
    if (a >= b) return [];
    if (a === 0 && b === laenge) return [teil];
    const t = teil as { text?: unknown; content?: unknown };
    if (typeof t.text === "string") return [{ ...t, text: t.text.slice(a, b) }];
    return [{ ...t, content: inlineAusschnitt(t.content, a, b) }];
  });
}

/** Abkürzungen, nach deren Punkt der Satz weitergeht. Einzelne Buchstaben und Zahlen prüft `satzbereiche` selbst. */
const ABKUERZUNGEN = new Set(
  "abb abs approx art bspw bzgl bzw ca chap dr eq etc evtl fig ggf inkl kap max min mind nr par prof resp sog st tab usw vgl vs zit".split(" "),
);
/** Klammern direkt hinter dem Satzende, etwa die Fundstelle "(skript.pdf S. 3)". Sie gehören zum Satz davor. */
const KLAMMERN = /^(?:\s*(?:\((?:[^()\n]|\([^()\n]*\))*\)|\[[^[\]\n]*\])[.!?]?)+/;

/**
 * Die Sätze eines Absatzes als Zeichenbereiche, ohne Leerraum am Rand. Ein Satz endet nach ".", "!", "?", "…" oder am Zeilenende.
 * Nach einer Abkürzung, einem einzelnen Buchstaben ("z. B.") oder einer Zahl ("3. Tag") geht er weiter, ebenso vor
 * einem Kleinbuchstaben.
 */
export function satzbereiche(text: string): Zeichenbereich[] {
  const liste: Zeichenbereich[] = [];
  let von = 0;
  const hinzu = (bis: number) => {
    let a = von;
    let b = bis;
    while (a < b && /\s/.test(text.charAt(a))) a++;
    while (b > a && /\s/.test(text.charAt(b - 1))) b--;
    if (b > a) liste.push({ von: a, bis: b });
    von = bis;
  };
  for (const treffer of text.matchAll(/\n|[.!?…]+["'“”»«’)\]]*(?=\s|$)/g)) {
    if (treffer.index < von) continue;
    let ende = treffer.index + treffer[0].length;
    if (treffer[0] === "\n") {
      hinzu(ende);
      continue;
    }
    const danach = text.slice(ende);
    if (treffer[0] === ".") {
      const wort = /[\p{L}\p{N}]+$/u.exec(text.slice(von, treffer.index))?.[0] ?? "";
      if (/^(?:\p{L}|\p{N}+)$/u.test(wort) && danach.trim() !== "" && !KLAMMERN.test(danach)) continue;
      if (ABKUERZUNGEN.has(wort.toLowerCase())) continue;
    }
    // Der Punkt liegt in einer offenen Klammer, etwa in "(skript.pdf S. 3)".
    const satz = text.slice(von, ende);
    if ((satz.match(/[([]/g)?.length ?? 0) > (satz.match(/[)\]]/g)?.length ?? 0)) continue;
    const klammern = KLAMMERN.exec(danach);
    if (klammern) ende += klammern[0].length;
    if (/^[^\S\n]+\p{Ll}/u.test(text.slice(ende))) continue;
    hinzu(ende);
  }
  hinzu(text.length);
  return liste;
}

/** Die Zellen einer Tabelle der Reihe nach, je als Inline-Inhalt. */
export function zellenVon(content: unknown): unknown[] {
  const rows = (content as { rows?: { cells?: unknown[] }[] } | null | undefined)?.rows;
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((r) => (r.cells ?? []).map((c) => (Array.isArray(c) ? c : (c as { content?: unknown } | null)?.content)));
}

/** Ob der Block nur als Ganzes gewählt wird, dann mit allem, was unter ihm eingerückt ist. Sonst zählen Sätze oder Zellen. */
export function nurGanz(type: string): boolean {
  return type !== "paragraph" && type !== "table";
}

/** Alle Blöcke, auch eingerückte, in der Reihenfolge des Textes. */
export function alleBloecke(bloecke: NotizBlock[]): NotizBlock[] {
  return bloecke.flatMap((b) => [b, ...alleBloecke(b.children)]);
}

/**
 * Ob im gewählten Text etwas steht, das beim Neuschreiben wegfällt: Fett, Farbe, andere Auszeichnung und Links auf
 * Notizen und andere Ziele (ADR 0009).
 */
export function hatFormatierung(inhalt: NotizBlock[], auswahl: Auswahlstelle[] | null): boolean {
  const ausgezeichnet = (content: unknown): boolean =>
    Array.isArray(content) &&
    content.some((teil: unknown) => {
      const t = teil as { type?: unknown; styles?: Record<string, unknown>; content?: unknown } | null;
      if (t?.type === "text") return Object.values(t.styles ?? {}).some((w) => w !== false && w !== "default" && w !== undefined);
      return t?.type === "link" ? ausgezeichnet(t.content) : true;
    });
  const stellen = new Map((auswahl ?? []).map((s) => [s.blockId, s]));
  const pruefen = (bloecke: NotizBlock[], darueber: boolean): boolean =>
    bloecke.some((b) => {
      const s = stellen.get(b.id);
      const ganz = darueber || (s !== undefined && s.teile === undefined);
      const teile = s?.teile ?? [];
      const hier =
        b.type === "table"
          ? zellenVon(b.content).some((z, i) => (ganz || teile.includes(i)) && ausgezeichnet(z))
          : ganz
            ? ausgezeichnet(b.content)
            : teile.length > 0 && satzbereiche(inlineText(b.content)).some((r, i) => teile.includes(i) && ausgezeichnet(inlineAusschnitt(b.content, r.von, r.bis)));
      return hier || pruefen(b.children, auswahl === null || (ganz && nurGanz(b.type)));
    });
  return pruefen(inhalt, auswahl === null);
}
