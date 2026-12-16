// Seitenbereich eines PDFs beim Upload, Ticket 66. Siehe 02-datenmodell.md, "Dokumente in einer Session", entschieden
// am 11.12.2026 vom Gründer: Die Person wählt etwa Seiten 22 bis 37, der Browser schneidet sie vor dem Upload heraus.

/** Erste und letzte gewählte Seite, gezählt im ganzen PDF ab 1. */
export interface Seitenbereich {
  von: number;
  bis: number;
}

/**
 * `bereich` null: das ganze PDF. `ausserhalb`: eine Seite, die es im PDF nicht gibt, auch 0 oder eine Bruchzahl.
 * `verkehrt`: "von Seite" grösser als "bis Seite".
 */
export type Bereichspruefung = { ok: true; bereich: Seitenbereich | null } | { ok: false; grund: "ausserhalb" | "verkehrt" };

/**
 * Prüft die Felder "von Seite" und "bis Seite" gegen die Seitenzahl des PDFs. Beide leer heisst das ganze PDF, nur
 * "von" leer heisst ab Seite 1, nur "bis" leer heisst bis zur letzten Seite.
 */
export function bereichPruefen(eingabe: { von: string; bis: string }, seitenzahl: number): Bereichspruefung {
  const von = eingabe.von.trim();
  const bis = eingabe.bis.trim();
  if (von === "" && bis === "") return { ok: true, bereich: null };
  const erste = von === "" ? 1 : Number(von);
  const letzte = bis === "" ? seitenzahl : Number(bis);
  const imPdf = (n: number) => Number.isInteger(n) && n >= 1 && n <= seitenzahl;
  if (!imPdf(erste) || !imPdf(letzte)) return { ok: false, grund: "ausserhalb" };
  if (erste > letzte) return { ok: false, grund: "verkehrt" };
  return { ok: true, bereich: { von: erste, bis: letzte } };
}

/**
 * Die Seiten eines Dokuments für Turnys Material, etwa "16 Seiten". Bei einem Seitenbereich dazu erste und letzte Seite
 * im Original, "16 Seiten, S. 22 bis 37": Sonst sucht Turny mit "Seiten lesen" ab Seite 1.
 */
export function seitenAngabe(d: { seitenzahl: number; ersteSeite: number }): string {
  const anzahl = `${String(d.seitenzahl)} Seiten`;
  if (d.ersteSeite === 1) return anzahl;
  return `${anzahl}, S. ${String(d.ersteSeite)} bis ${String(d.ersteSeite + d.seitenzahl - 1)}`;
}
