import { and, eq, inArray, isNull } from "drizzle-orm";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { bewertungspunkt, konzept } from "./db/schema";
import { sicherheitSchema, type Sicherheit, type Stand } from "../shared/schemas";

// Konzepte, Ticket 17. Siehe 02-datenmodell.md, Tabelle konzept, und GLOSSARY.md, "Konzept" und "Fehlvorstellung".
// Ein Konzept kommt in die Tabelle, sobald eine Frage es abfragt. Turny nennt es pro Bewertungspunkt. Die Bewertung
// setzt seinen Stand und hält eine Fehlvorstellung fest: einen falschen Punkt bei Sicherheit über 50 %.

/** Wo ein Konzept hingehört: zum Thema der Session, ohne Thema zur Session. */
export interface Ort {
  personId: string;
  themaId: string | null;
  sessionId: string;
}

export interface Fehlvorstellung {
  /** Die falsche Aussage der Person im Wortlaut. */
  wortlaut: string;
  /** Turnys Vermutung, woher sie kommt. */
  ursache: string;
  sicherheit: Sicherheit;
  /** Der Versuch, in dem sie auftrat, als Beleg. */
  versuchId: string | null;
}

export interface Konzept {
  id: string;
  name: string;
  stand: Stand;
  fehlvorstellung: Fehlvorstellung | null;
}

function amOrt(ort: Ort) {
  return ort.themaId === null
    ? and(isNull(konzept.themaId), eq(konzept.sessionId, ort.sessionId))
    : eq(konzept.themaId, ort.themaId);
}

/** Die IDs der Konzepte mit diesen Namen am Ort. Fehlende legt der Code an. */
export async function konzepteFesthalten(tx: AppDb, ort: Ort, namen: string[]): Promise<Map<string, string>> {
  const eindeutig = [...new Set(namen)];
  if (eindeutig.length === 0) return new Map();
  const lesen = () =>
    tx
      .select({ id: konzept.id, name: konzept.name })
      .from(konzept)
      .where(and(amOrt(ort), inArray(konzept.name, eindeutig)));
  const da = await lesen();
  const fehlen = eindeutig.filter((n) => !da.some((k) => k.name === n));
  if (fehlen.length === 0) return new Map(da.map((k) => [k.name, k.id]));
  await tx
    .insert(konzept)
    .values(
      fehlen.map((name) => ({
        personId: ort.personId,
        themaId: ort.themaId,
        sessionId: ort.themaId === null ? ort.sessionId : null,
        name,
      })),
    )
    .onConflictDoNothing();
  return new Map((await lesen()).map((k) => [k.name, k.id]));
}

/** Was eine Bewertung an den Konzepten ihrer Punkte ändert. */
export interface KonzeptFolgen {
  versuchId: string;
  stand: Stand;
  sicherheit: Sicherheit | null;
  /** Ein falscher Punkt bei Sicherheit über 50 %. */
  fehlvorstellung: boolean;
}

/**
 * Setzt den Stand der Konzepte, die der Versuch abfragte. Ist die Antwort eine Fehlvorstellung, hält jedes Konzept mit
 * einem falschen Punkt sie fest. Richtig ohne Hinweis löst eine frühere Fehlvorstellung auf.
 */
export async function konzepteNachBewertung(tx: AppDb, f: KonzeptFolgen): Promise<void> {
  const punkte = await tx
    .select({ konzeptId: bewertungspunkt.konzeptId, urteil: bewertungspunkt.urteil, aussage: bewertungspunkt.aussage, ursache: bewertungspunkt.ursache })
    .from(bewertungspunkt)
    .where(eq(bewertungspunkt.versuchId, f.versuchId));
  const ids = [...new Set(punkte.map((p) => p.konzeptId).filter((id) => id !== null))];
  for (const id of ids) {
    const falsch = punkte.find((p) => p.konzeptId === id && p.urteil === "falsch");
    if (f.fehlvorstellung && falsch && f.sicherheit !== null) {
      await tx
        .update(konzept)
        .set({
          stand: f.stand,
          fehlvorstellungWortlaut: falsch.aussage ?? "",
          fehlvorstellungUrsache: falsch.ursache ?? "",
          fehlvorstellungSicherheit: f.sicherheit,
          fehlvorstellungVersuchId: f.versuchId,
        })
        .where(eq(konzept.id, id));
    } else if (f.stand === "unaided" || f.stand === "unaided_now") {
      // Ticket 84: Ohne Hilfe sofort löst eine Fehlvorstellung auf wie bisher, senkt aber nie ohne Hilfe später.
      const [bisher] = await tx.select({ stand: konzept.stand }).from(konzept).where(eq(konzept.id, id));
      await tx
        .update(konzept)
        .set({
          stand: f.stand === "unaided_now" && bisher?.stand === "unaided" ? "unaided" : f.stand,
          fehlvorstellungWortlaut: null,
          fehlvorstellungUrsache: null,
          fehlvorstellungSicherheit: null,
          fehlvorstellungVersuchId: null,
        })
        .where(eq(konzept.id, id));
    } else {
      await tx.update(konzept).set({ stand: f.stand }).where(eq(konzept.id, id));
    }
  }
}

/** Die Konzepte eines Themas, nach Name. */
export function konzepteLesen(db: Datenbank, personId: string, themaId: string): Promise<Konzept[]> {
  return alsPerson(db, personId, async (tx) => {
    const zeilen = await tx.select().from(konzept).where(eq(konzept.themaId, themaId)).orderBy(konzept.name);
    return zeilen.map((k) => ({
      id: k.id,
      name: k.name,
      stand: k.stand,
      fehlvorstellung:
        k.fehlvorstellungWortlaut === null
          ? null
          : {
              wortlaut: k.fehlvorstellungWortlaut,
              ursache: k.fehlvorstellungUrsache ?? "",
              sicherheit: sicherheitSchema.parse(k.fehlvorstellungSicherheit),
              versuchId: k.fehlvorstellungVersuchId,
            },
    }));
  });
}
