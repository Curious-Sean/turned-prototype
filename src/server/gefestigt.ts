import { and, asc, eq, inArray, isNotNull, ne, notInArray } from "drizzle-orm";
import type { AppDb } from "./db/client";
import { lernziel, versuch } from "./db/schema";
import { offenerFehlerZu } from "./fehler";

// Ticket 271, Stand "gefestigt" (03-lernablauf.md, "Gefestigt", GLOSSARY.md, "Stand"). Der Code leitet ihn aus der
// Tabelle `versuch` ab. Am Lernziel steht er wie jeder andere Stand. Am Versuch bleibt "ohne Hilfe später", so bringt
// der Beleg 10 XP wie jeder Abruf ohne Hilfe später.

/** Mindestabstand zwischen erstem und spätem Beleg. */
const ABSTAND_MS = 24 * 60 * 60 * 1000;

/**
 * Arten, deren Antwort nicht als Beleg zählt: Karteikarten. Multiple Choice schliesst das Format aus. Selbst abgehakt
 * ist kein Versuch, und eine von der Person überstimmte Bewertung gibt es in Stufe 1 nicht.
 */
const KEIN_BELEG = ["karteikarte"] as const;

/**
 * Ob das Lernziel gefestigt ist: ein erster Beleg "ohne Hilfe später" und ein weiterer richtiger Beleg ohne Hilfe
 * mindestens 24 Stunden danach, beide frei beantwortet, und kein offener Eintrag unter "Meine Fehler".
 */
async function istGefestigt(tx: AppDb, lernzielId: string): Promise<boolean> {
  const belege = await tx
    .select({ stand: versuch.standDanach, am: versuch.beantwortetAm })
    .from(versuch)
    .where(
      and(
        eq(versuch.lernzielId, lernzielId),
        eq(versuch.ergebnis, "richtig"),
        inArray(versuch.standDanach, ["unaided", "unaided_now"]),
        ne(versuch.format, "multiple_choice"),
        notInArray(versuch.art, [...KEIN_BELEG]),
        isNotNull(versuch.beantwortetAm),
      ),
    )
    .orderBy(asc(versuch.beantwortetAm));
  const erster = belege.find((b) => b.stand === "unaided");
  if (!erster?.am) return false;
  const frist = erster.am.getTime() + ABSTAND_MS;
  if (!belege.some((b) => b.am !== null && b.am.getTime() >= frist)) return false;
  return !(await offenerFehlerZu(tx, lernzielId));
}

/**
 * Führt "gefestigt" am Lernziel nach: Steht es auf "ohne Hilfe später" oder "gefestigt", wird es das eine oder andere,
 * je nach Belegen. Jeder andere Stand bleibt. Aufrufen, nachdem sich Stand, Versuche oder "Meine Fehler" des Lernziels
 * geändert haben.
 */
export async function gefestigtNachfuehren(tx: AppDb, lernzielId: string): Promise<void> {
  const [z] = await tx.select({ stand: lernziel.stand }).from(lernziel).where(eq(lernziel.id, lernzielId));
  if (z?.stand !== "unaided" && z?.stand !== "retained") return;
  const stand = (await istGefestigt(tx, lernzielId)) ? "retained" : "unaided";
  if (stand !== z.stand) await tx.update(lernziel).set({ stand }).where(eq(lernziel.id, lernzielId));
}
