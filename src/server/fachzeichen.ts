import { eq } from "drizzle-orm";
import type { AppDb } from "./db/client";
import { thema } from "./db/schema";
import { THEMA_FACHZEICHEN, type ThemaFachzeichen } from "../shared/fachzeichen";

// Ticket 555: welche Fachzeichen in einem Thema gelten und was Turny dazu im Gespräch erfährt.

/** Turned schlägt vor, die Wahl der Person in "Rahmen" geht vor. */
interface FachzeichenDesThemas {
  fachzeichen: ThemaFachzeichen[] | null;
  fachzeichenVorschlag: ThemaFachzeichen[];
}

/** Die Fachzeichen, die im Thema gelten, in fester Reihenfolge: So bleibt Turnys Auftrag wörtlich gleich. */
export function fachzeichenIm(t: FachzeichenDesThemas): ThemaFachzeichen[] {
  const gewaehlt = t.fachzeichen ?? t.fachzeichenVorschlag;
  return THEMA_FACHZEICHEN.filter((z) => gewaehlt.includes(z));
}

const ANLEITUNG: Record<ThemaFachzeichen, string> = {
  strukturformeln: "- ```smiles: Strukturformel. Ein Molekül als SMILES in einer Zeile, sein Name steht im Text davor.",
  noten: "- ```abc: Noten in ABC-Notation. Ein kurzes Stück mit den Kopfzeilen X:, T:, M:, L: und zuletzt K:.",
  schaltplaene: "- ```circuitikz: Schaltplan in CircuiTikZ. Nur Zeichenbefehle wie \\draw (0,0) to[battery1, l=$U$] (0,2) to[R, l=$R_1$] (3,2) -- (3,0) -- (0,0); mit Beschriftungen als LaTeX. Einheiten schreibst du aus, etwa $10\\,\\mathrm{k\\Omega}$, siunitx fehlt.",
};

/**
 * Turnys Anleitung für Fachzeichen, letzter Teil des Rahmens im Gespräch. Formeln stehen immer da, die übrigen nur,
 * wenn sie im Thema gelten: So zahlt niemand für eine Anleitung, die das Thema nicht braucht.
 */
export function fachzeichenAnleitung(t: (FachzeichenDesThemas & { rahmenAn: boolean }) | null): string {
  return [
    "\n\nFachzeichen: Erklärt eines besser als Worte oder bittet die Person darum, schreib es vor der Frage als Codeblock. Die App zeichnet ihn. Im Satz stehen Zeichen als Klartext, etwa x².",
    "- ```math: Formel in LaTeX, Reaktionsgleichung mit \\ce{}.",
    ...(t?.rahmenAn ? fachzeichenIm(t).map((z) => ANLEITUNG[z]) : []),
  ].join("\n");
}

/**
 * Hält fest, welche Fachzeichen Turny zum Thema vorschlug. Ein früherer Vorschlag bleibt: "Weitere Lernziele vorschlagen"
 * liest von grossem Material nur einen Teil. `genannt` kommt vom Modell, Unbekanntes fällt weg.
 */
export async function fachzeichenVorschlagSpeichern(tx: AppDb, themaId: string, genannt: readonly string[]): Promise<void> {
  const [t] = await tx.select({ bisher: thema.fachzeichenVorschlag }).from(thema).where(eq(thema.id, themaId)).for("update");
  if (!t) return;
  const neu = THEMA_FACHZEICHEN.filter((z) => t.bisher.includes(z) || genannt.includes(z));
  if (neu.length > t.bisher.length) await tx.update(thema).set({ fachzeichenVorschlag: neu }).where(eq(thema.id, themaId));
}
