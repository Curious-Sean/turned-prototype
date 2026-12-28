// Einzelne Seiten eines PDFs beim Upload, Tickets 66 und 629. Siehe 02-datenmodell.md, "Dokumente in einer Session",
// entschieden am 11.12.2026 und am 28.12.2026 vom Gründer: Die Person wählt etwa "1-3, 7, 12", der Browser schneidet die
// Seiten vor dem Upload heraus. turned zählt danach überall wie das Original, nur die Datei selbst zählt ab 1.

/** Welche Seiten des Originals ein Dokument enthält. Nur die Funktionen hier rechnen zwischen Original und Datei um. */
export interface Seitenlage {
  /** Die erste Seite im Original. */
  ersteSeite: number;
  /** Nur bei Lücken: die Seiten im Original, aufsteigend. Sonst folgen die Seiten lückenlos auf `ersteSeite`. */
  originalseiten?: number[] | null | undefined;
}

/** Die Seite im Original zur Seite `inDatei`, beide ab 1 gezählt. */
export function originalseite(d: Seitenlage, inDatei: number): number {
  return d.originalseiten?.[inDatei - 1] ?? d.ersteSeite + inDatei - 1;
}

/** Die Seite in der Datei zur Seite `original`. null: Das Dokument enthält sie nicht. */
export function dateiseite(d: Seitenlage & { seitenzahl: number }, original: number): number | null {
  const inDatei = d.originalseiten ? d.originalseiten.indexOf(original) + 1 : original - d.ersteSeite + 1;
  return Number.isInteger(inDatei) && inDatei >= 1 && inDatei <= d.seitenzahl ? inDatei : null;
}

/** Alle Seiten eines Dokuments, wie das Original sie zählt. */
export function alleOriginalseiten(d: Seitenlage & { seitenzahl: number }): number[] {
  return Array.from({ length: d.seitenzahl }, (_, i) => originalseite(d, i + 1));
}

/** Die Lage der gewählten Seiten, aufsteigend und nicht leer. */
export function lageAus(seiten: number[]): { ersteSeite: number; originalseiten: number[] | null } {
  const ersteSeite = seiten[0] ?? 1;
  return { ersteSeite, originalseiten: seiten.every((s, i) => s === ersteSeite + i) ? null : seiten };
}

/** Seiten wie im Druckdialog, etwa "1-3, 7, 12". `seiten` aufsteigend. */
export function seitenAlsText(seiten: number[], bis = "-"): string {
  const teile: [number, number][] = [];
  for (const s of seiten) {
    const letzter = teile.at(-1);
    if (letzter && s === letzter[1] + 1) letzter[1] = s;
    else teile.push([s, s]);
  }
  return teile.map(([a, b]) => (a === b ? String(a) : `${String(a)}${bis}${String(b)}`)).join(", ");
}

/**
 * Liest das Feld "Seiten" gegen die Seitenzahl des PDFs. Leer heisst das ganze PDF, also `[]`. "5-" geht bis zur letzten
 * Seite, "-5" ab der ersten. null: nicht lesbar, oder eine Seite, die es im PDF nicht gibt.
 */
export function seitenLesen(text: string, seitenzahl: number): number[] | null {
  const seiten = new Set<number>();
  for (const teil of text.split(/[,;]/)) {
    const t = teil.trim();
    if (t === "") continue;
    const m = /^(\d*)(?:\s*([-–])\s*(\d*))?$/.exec(t);
    if (!m || (m[1] === "" && !m[3])) return null;
    const von = m[1] === "" ? 1 : Number(m[1]);
    const bis = m[2] === undefined ? von : !m[3] ? seitenzahl : Number(m[3]);
    if (von < 1 || bis > seitenzahl || von > bis) return null;
    for (let s = von; s <= bis; s++) seiten.add(s);
  }
  return [...seiten].sort((a, b) => a - b);
}

/**
 * Die Seiten eines Dokuments für Turnys Material, etwa "16 Seiten". Bei einem Ausschnitt dazu die Seiten im Original,
 * "16 Seiten, S. 22 bis 37": Sonst sucht Turny mit "Seiten lesen" ab Seite 1.
 */
export function seitenAngabe(d: Seitenlage & { seitenzahl: number }): string {
  const anzahl = `${String(d.seitenzahl)} Seiten`;
  if (d.ersteSeite === 1 && !d.originalseiten) return anzahl;
  return `${anzahl}, S. ${seitenAlsText(alleOriginalseiten(d), " bis ")}`;
}
