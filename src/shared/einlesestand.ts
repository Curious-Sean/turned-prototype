import type { Dokument, Einlesestatus } from "./schemas";
import { sessionUmfang } from "./seitengrenze";

// Ob ein Dokument in eine Session kann. Server und Browser fragen beide hier, damit "Plan erstellen" im Dialog
// "Neue Session" genau dann frei ist, wenn der Server den Start annimmt (Ticket 67, 02-datenmodell.md,
// "Dokumente in einer Session": Eine Session startet erst, wenn alle gewählten Dokumente eingelesen sind, und ihr
// Material hat zusammen höchstens 200 Seiten, Ticket 74).

/**
 * Stand eines Dokuments für eine Session. `eingelesen`: Turny bekommt seinen Text. `wartet`: Das Einlesen läuft noch.
 * `gescheitert`: Das Einlesen ist fertig, aber ohne Text, den Turny nutzen kann. Das gilt auch für ein gescanntes PDF
 * ohne Textschicht. Ein solches Dokument wird nie mehr eingelesen, die Person muss es abwählen.
 */
export type Einlesestand = "eingelesen" | "wartet" | "gescheitert";

export function einlesestand(status: Einlesestatus): Einlesestand {
  if (status === "bereit") return "eingelesen";
  if (status === "wird_eingelesen") return "wartet";
  return "gescheitert";
}

/** Was vor dem Start einer Session fehlt. Startklar ist sie, wenn beide Listen leer sind und die Seiten passen. */
export interface Startlage<D> {
  startklar: boolean;
  /** Gewählte Dokumente, die noch eingelesen werden. */
  wartet: D[];
  /** Gewählte Dokumente, deren Einlesen gescheitert ist. */
  gescheitert: D[];
  /** Seiten der gewählten Dokumente zusammen. */
  seiten: number;
  /** Die Seiten zusammen sind über der Grenze pro Session (seitengrenze.ts). */
  zuVieleSeiten: boolean;
}

/** Startlage für die gewählten Dokumente einer Session. */
export function startlage<D extends { status: Einlesestatus; seitenzahl: number }>(gewaehlt: readonly D[]): Startlage<D> {
  const wartet = gewaehlt.filter((d) => einlesestand(d.status) === "wartet");
  const gescheitert = gewaehlt.filter((d) => einlesestand(d.status) === "gescheitert");
  const umfang = sessionUmfang(gewaehlt);
  return {
    startklar: wartet.length === 0 && gescheitert.length === 0 && umfang.passt,
    wartet,
    gescheitert,
    seiten: umfang.seiten,
    zuVieleSeiten: !umfang.passt,
  };
}

/** Seiten der Dokumente, deren Bild Turned noch liest (Ticket 800). Gescheiterte zählen nicht, auf sie wartet niemand. */
export function bilderOffen(dokumente: readonly Pick<Dokument, "bilder">[]): number {
  return dokumente.reduce((n, { bilder }) => n + (bilder && !bilder.fertig ? bilder.seiten - bilder.gelesen : 0), 0);
}
