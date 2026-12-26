// Der Seitentext eines PDFs und seine Zeichenbereiche im Viewer Lector (01-architektur.md, "Material und Suche").
//
// Lector hängt die Texte der Stücke einer Seite ohne Trennzeichen aneinander und merkt sich die Zeilenenden als
// Stellen in diesem Text (`lineBreaks`). Turned speichert denselben Text, setzt aber an jedem dieser Zeilenenden ein
// "\n" ein. So kleben Wörter an Zeilenenden nicht zusammen. Ein Zeichenbereich im Seitentext zeigt dann im Viewer auf
// dieselbe Stelle, nachdem `viewerBereich` die eingesetzten Zeilenumbrüche abgezogen hat.

/** Ein Stück Text, wie `getTextContent` von PDF.js es liefert. `hasEOL`: Hinter dem Stück endet die Zeile. */
export interface Textstueck {
  str: string;
  hasEOL: boolean;
}

/**
 * Der Seitentext aus den Stücken einer Seite: ihre Texte aneinander, an jedem Zeilenende ein "\n". Zeilenenden zählen
 * wie bei Lector: Folgen mehrere ohne Text dazwischen, zählt nur das erste. Silbentrennung bleibt, wie PDF.js sie
 * liefert, etwa "Herz-\ninsuffizienz".
 */
export function seitentext(stuecke: Iterable<Textstueck>): string {
  let text = "";
  let zuletztUmbruch = false;
  for (const s of stuecke) {
    text += s.str;
    if (s.str) zuletztUmbruch = false;
    if (s.hasEOL && !zuletztUmbruch) {
      text += "\n";
      zuletztUmbruch = true;
    }
  }
  return text;
}

/** Ein Zeichenbereich, `bis` ausschliesslich. */
export interface Zeichenbereich {
  von: number;
  bis: number;
}

/**
 * Rechnet einen Zeichenbereich im Seitentext in einen Bereich im Text von Lector um. `zeilenenden` sind die
 * `lineBreaks` der Seite bei Lector, aufsteigend. Ein Rand auf einem eingesetzten Zeilenumbruch rückt an das Ende
 * der Zeile davor.
 */
export function viewerBereich(bereich: Zeichenbereich, zeilenenden: readonly number[]): Zeichenbereich {
  const umrechnen = (stelle: number) => {
    let eingesetzt = 0;
    // Das i-te Zeilenende steht im Seitentext an `ende + i`, denn davor stehen i eingesetzte Zeilenumbrüche.
    for (const [i, ende] of zeilenenden.entries()) {
      if (ende + i >= stelle) break;
      eingesetzt++;
    }
    return stelle - eingesetzt;
  };
  return { von: umrechnen(bereich.von), bis: umrechnen(bereich.bis) };
}

/** Höchstens so viele Zeichen hat der Ausschnitt eines Belegs, "…" eingeschlossen (Ticket 126). */
export const AUSSCHNITT_ZEICHEN = 120;

/**
 * Der erste Satz im Seitentext ab `ab`, für den geöffneten Beleg (Ticket 126). Zeilenumbrüche und Leerraum werden zu
 * einem Leerzeichen. Ein Satz endet nach ".", "!" oder "?" vor Leerraum oder am Textende. Ist er länger als
 * `AUSSCHNITT_ZEICHEN`, endet er an der letzten Wortgrenze davor mit "…".
 */
export function ersterSatz(text: string, ab = 0): string {
  const rest = text.slice(ab).replace(/\s+/g, " ").trim();
  const ende = /[.!?](?=\s|$)/.exec(rest);
  return ausschnittKuerzen(ende ? rest.slice(0, ende.index + 1) : rest);
}

/**
 * Text für den geöffneten Beleg (Ticket 126): Leerraum wird zu einem Leerzeichen. Ist der Text länger als
 * `AUSSCHNITT_ZEICHEN`, endet er an der letzten Wortgrenze davor mit "…".
 */
export function ausschnittKuerzen(text: string): string {
  const flach = text.replace(/\s+/g, " ").trim();
  if (flach.length <= AUSSCHNITT_ZEICHEN) return flach;
  const gekuerzt = flach.slice(0, AUSSCHNITT_ZEICHEN - 1);
  const wortgrenze = gekuerzt.lastIndexOf(" ");
  return `${(wortgrenze > 0 ? gekuerzt.slice(0, wortgrenze) : gekuerzt).replace(/[\s,;:]+$/, "")}…`;
}

/** Die Zeilen einer Marke wie Z2-3, `bis` eingeschlossen, ab 1 gezählt (Ticket 132). */
export interface Zeilen {
  von: number;
  bis: number;
}

/**
 * Der Seitentext mit nummerierten Zeilen, so wie Turny ihn im Material und von "Seiten lesen" bekommt (Ticket 132).
 * Jede Zeile des gespeicherten Texts, getrennt an "\n" (ADR 0008), steht hinter "Z" und ihrer Nummer, etwa
 * "Z2 ACE-Hemmer senken". Eine leere Zeile fällt weg, zählt aber mit, damit die Nummern dieselben sind wie in
 * `zeilenBereich`. Gleicher Text ergibt gleiche Nummern, darum bleibt der Cache des Materials gültig.
 */
export function zeilenNummerieren(text: string): string {
  return text
    .split("\n")
    .flatMap((zeile, i) => (zeile.trim() === "" ? [] : [`Z${String(i + 1)} ${zeile}`]))
    .join("\n");
}

/**
 * Die Zeilen, in denen ein Suchtreffer steht (Ticket 410), und ihr Text mit je einer Nachbarzeile davor und danach, jede
 * Zeile hinter ihrer Nummer wie bei `zeilenNummerieren`. `von` und `bis` sind der Zeichenbereich des Treffers im
 * Seitentext, `bis` ausschliesslich. Leere Zeilen zählen mit und fallen aus dem Text weg.
 */
export function trefferZeilen(text: string, von: number, bis: number): { zeilen: Zeilen; text: string } {
  const liste = text.split("\n");
  const zeileAn = (stelle: number) => text.slice(0, Math.max(0, stelle)).split("\n").length;
  const erste = zeileAn(von);
  const letzte = Math.max(erste, zeileAn(bis - 1));
  const gezeigt = liste.flatMap((zeile, i) =>
    i + 1 >= erste - 1 && i + 1 <= letzte + 1 && zeile.trim() !== "" ? [`Z${String(i + 1)} ${zeile}`] : [],
  );
  return { zeilen: { von: erste, bis: letzte }, text: gezeigt.join("\n") };
}

/**
 * Der Zeichenbereich der Zeilen einer Marke im Seitentext, vom Anfang der ersten bis zum Ende der letzten Zeile, gezählt
 * wie in `zeilenNummerieren`. null: Es gibt die Zeilen auf der Seite nicht, sie sind verkehrt herum oder alle leer.
 */
export function zeilenBereich(text: string, zeilen: Zeilen): Zeichenbereich | null {
  const { von, bis } = zeilen;
  const liste = text.split("\n");
  if (!Number.isInteger(von) || !Number.isInteger(bis) || von < 1 || bis < von || bis > liste.length) return null;
  const anfang = liste.slice(0, von - 1).reduce((summe, zeile) => summe + zeile.length + 1, 0);
  const ende = anfang + liste.slice(von - 1, bis).join("\n").length;
  return text.slice(anfang, ende).trim() === "" ? null : { von: anfang, bis: ende };
}

/**
 * Die Sätze im Seitentext als Zeichenbereiche, ohne Leerraum am Rand (Ticket 130). Ein Satz endet wie bei `ersterSatz`
 * nach ".", "!" oder "?" vor Leerraum oder am Textende.
 */
export function saetze(text: string): Zeichenbereich[] {
  const liste: Zeichenbereich[] = [];
  const hinzu = (von: number, bis: number) => {
    while (von < bis && /\s/.test(text.charAt(von))) von++;
    while (bis > von && /\s/.test(text.charAt(bis - 1))) bis--;
    if (bis > von) liste.push({ von, bis });
  };
  let von = 0;
  for (const ende of text.matchAll(/[.!?](?=\s|$)/g)) {
    hinzu(von, ende.index + 1);
    von = ende.index + 1;
  }
  hinzu(von, text.length);
  return liste;
}

/** Bindestriche und Gedankenstriche, wie PDF.js sie liefert. */
const STRICH = "[-‐‑–—]";

/**
 * Wo das Zitat aus einer Marke im Seitentext steht (Ticket 130). Gross- und Kleinschreibung zählen nicht, Leerraum im
 * Zitat passt auf jeden Leerraum der Seite, auch auf einen Zeilenumbruch. Ein Wort im Zitat passt auch, wenn die Seite
 * es am Zeilenende trennt, etwa "Herzinsuffizienz" auf "Herz-\ninsuffizienz" (ADR 0008). null: nicht gefunden.
 */
export function zitatFinden(text: string, zitat: string): Zeichenbereich | null {
  const woerter = zitat.trim().slice(0, 300).split(/\s+/).filter((w) => w !== "");
  if (woerter.length === 0) return null;
  const trennung = `(?:${STRICH}[^\\S\\n]*\\n\\s*)?`;
  const wort = (w: string) =>
    Array.from(w).map((z) => (new RegExp(STRICH, "u").test(z) ? `${STRICH}\\s*` : z.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&"))).join(trennung);
  const treffer = new RegExp(woerter.map(wort).join("\\s+"), "iu").exec(text);
  return treffer ? { von: treffer.index, bis: treffer.index + treffer[0].length } : null;
}
