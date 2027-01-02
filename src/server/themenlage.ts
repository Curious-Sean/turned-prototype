import { eq, inArray } from "drizzle-orm";
import { anweisungenLesen, type Anweisungen } from "./anweisungen";
import type { AppDb } from "./db/client";
import { dokument, person, thema } from "./db/schema";
import { vonBesitzer } from "./dokumente/besitz";
import { exaktWerteFuerTurny } from "./exakt-werte";
import { materialLesen, type MaterialDokument } from "./material";
import { ART_SPALTEN, rahmenDerPerson, SACHLICH, type TurnysArt } from "./turny";
import { MATERIALTREUE_STANDARD, RAHMEN_TEXTFELDER, type Materialtreue, type RahmenTextfeld, type Sprache, type Zweck } from "../shared/schemas";

// Was Turny über ein Thema und die Person weiss, bevor es dazu etwas schreibt: Rahmen, Hintergrund, Art und Material.

const ZWECK_TEXT: Record<Zweck, string> = {
  pruefung: "vor allem für eine Prüfung",
  praxis: "vor allem für ein Projekt oder den Beruf",
  beides: "für Prüfung und Praxis gleichermassen",
};

const FELD_TEXT: Record<RahmenTextfeld, string> = {
  hintergrund: "Hintergrund zum Thema",
  setting: "Anwendungsfall",
  weglassen: "Weglassen",
  tiefenfilter: "Tiefenfilter",
  exaktWerte: "Exakt-Werte",
};

/** Was Turny für einen Auftrag zum Thema weiss: Person, Thema mit Rahmen und das eingelesene Material. */
export interface Lage {
  sprache: Sprache;
  hintergrundPerson: string;
  /** Ticket 90: Turnys Art aus den Einstellungen, Teil des Rahmens der Person. */
  art: TurnysArt;
  /** Ticket 419: Einstellung "Zahlen nur im Zusammenhang abfragen". */
  zahlenImZusammenhang: boolean;
  /** Ticket 531: die eigenen Texte zu Turnys Anweisungen, die jetzt gelten. */
  anweisungen: Anweisungen;
  thema: typeof thema.$inferSelect;
  material: MaterialDokument[];
  /** Ein Dokument wird noch eingelesen. Dann wartet der Auftrag. */
  liestEin: boolean;
}

/** Weglassen, Tiefenfilter und Materialtreue einer Session (Ticket 87). */
export interface SessionWerte {
  weglassen: string;
  tiefenfilter: string;
  materialtreue: Materialtreue;
}

/**
 * Rahmen der Person für Aufträge zu einem Thema, Block 2 der Reihenfolge in 01-architektur.md. Feste Textvorlage:
 * Jedes Feld steht immer an derselben Stelle, auch leer. Ist "Turny hält sich daran" aus (Ticket 174), fehlen die Felder.
 * Die Materialtreue bleibt, sie steuert auch die Prüfungen im Code.
 * Mit `session` stehen Weglassen, Tiefenfilter und Materialtreue der Session statt der Startwerte des Themas (Ticket 87).
 * Die Person stellt sie in der Session ein, nicht im Rahmen; darum stehen sie auch, wenn "Turny hält sich daran" aus ist.
 */
export function rahmenZumThema(
  sprache: Sprache,
  hintergrundPerson: string,
  art: TurnysArt,
  t: typeof thema.$inferSelect,
  session?: SessionWerte,
): string {
  const wert = (text: string) => (text === "" ? "(leer)" : text);
  const felder = RAHMEN_TEXTFELDER.flatMap((feld) => {
    if (session && (feld === "weglassen" || feld === "tiefenfilter")) return [`- ${FELD_TEXT[feld]}: ${wert(session[feld])}`];
    // Ticket 420: unter Exakt-Werte nur Zahlen, die eigenen und die angenommenen Vorschläge.
    const text = feld === "exaktWerte" ? exaktWerteFuerTurny(t) : t[feld];
    return t.rahmenAn ? [`- ${FELD_TEXT[feld]}: ${wert(text)}`] : [];
  });
  return [
    rahmenDerPerson(sprache, art),
    `Hintergrund der Person: ${hintergrundPerson === "" ? "(leer)" : hintergrundPerson}`,
    `Thema: ${t.name}`,
    `Zweck: ${ZWECK_TEXT[t.zweck]}`,
    "Rahmen des Themas:",
    ...felder,
    `- Materialtreue: ${session?.materialtreue ?? t.materialtreue ?? MATERIALTREUE_STANDARD}`,
  ].join("\n");
}

/** Liest Person, Thema und eingelesenes Material, mit `nur` allein das dieser Dokumente (Ticket 704). Null, wenn `tx` das Thema nicht sieht. */
export async function lageLesen(tx: AppDb, personId: string, themaId: string, nur?: string[]): Promise<Lage | null> {
  const [t] = await tx.select().from(thema).where(eq(thema.id, themaId));
  if (!t) return null;
  return { ...(await personLesen(tx, personId)), thema: t, ...(await materialLesen(tx, nur ? inArray(dokument.id, nur) : vonBesitzer({ art: "thema", themaId }))) };
}

/** Sprache, Hintergrund, Turnys Art, die Einstellung zu Zahlen (Ticket 419) und die eigenen Texte (Ticket 531). */
export async function personLesen(tx: AppDb, personId: string) {
  const [p] = await tx
    .select({ sprache: person.sprache, hintergrund: person.hintergrund, zahlenImZusammenhang: person.zahlenImZusammenhang, ...ART_SPALTEN })
    .from(person)
    .where(eq(person.id, personId));
  return {
    sprache: p?.sprache ?? "de",
    hintergrundPerson: p?.hintergrund ?? "",
    art: p ?? SACHLICH,
    zahlenImZusammenhang: p?.zahlenImZusammenhang ?? true,
    anweisungen: await anweisungenLesen(tx),
  };
}
