// Ticket 154: das Lesezeichen an der Abfragefrage (03-lernablauf.md, "Karteikarten"). Ein Klick speichert die Frage als
// Karteikarte zu ihrem Lernziel, ohne Modell, ein zweiter nimmt das zurück (04-oberflaeche.md, "Speichern ist ein
// Umschalter").
import { Hono } from "hono";
import { and, eq, inArray } from "drizzle-orm";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { karteikarte, versuch } from "./db/schema";
import { neueKarte } from "./fsrs";
import { idAusPfad, type Angemeldet } from "./http";
import { ausPapierkorbHolen, inPapierkorbLegen } from "./papierkorb";
import { punkteLesen } from "./versuch";
import type { Fehler } from "../shared/schemas";

/** Die Arten einer Abfragefrage: im Gespräch und als Zwischenfrage auf der Karte "Wiederholung:". */
const ABFRAGE = ["abfrage", "zwischenfrage"] as const;

/** Die Abfragefrage mit dem Text der Karte: die Bewertungspunkte nummeriert, wie bei "Nochmal üben" (Ticket 33). */
async function abfrageLesen(tx: AppDb, versuchId: string) {
  const [v] = await tx
    .select({ id: versuch.id, frage: versuch.frage, lernzielId: versuch.lernzielId, sessionId: versuch.sessionId })
    .from(versuch)
    .where(and(eq(versuch.id, versuchId), inArray(versuch.art, [...ABFRAGE])));
  if (!v) return null;
  const punkte = await punkteLesen(tx, v.id);
  return { ...v, antwort: punkte.map((p) => `${String(p.nr)}. ${p.wortlaut}`).join("\n") };
}

async function karteZu(tx: AppDb, versuchId: string) {
  const [k] = await tx.select().from(karteikarte).where(eq(karteikarte.abfrageVersuchId, versuchId)).for("update");
  return k ?? null;
}

/** Welche der Abfragen `versuchIds` ein gesetztes Lesezeichen tragen. */
export async function lesezeichenAn(tx: AppDb, versuchIds: string[]): Promise<Set<string>> {
  if (versuchIds.length === 0) return new Set();
  const karten = await tx
    .select({ versuchId: karteikarte.abfrageVersuchId })
    .from(karteikarte)
    .where(inArray(karteikarte.abfrageVersuchId, versuchIds));
  return new Set(karten.flatMap((k) => (k.versuchId === null ? [] : [k.versuchId])));
}

export function lesezeichenRouten(db: Datenbank) {
  const routen = new Hono<Angemeldet>();

  // Setzt das Lesezeichen: eine gesperrte Karte mit der Frage vorn und den Bewertungspunkten hinten, in der Session der
  // Frage (Ticket 142). Liegt sie im Papierkorb, kommt sie zurück. 201: neu, 200: lag schon vor.
  routen.post("/versuche/:id/lesezeichen", async (c) => {
    const versuchId = idAusPfad(c);
    if (!versuchId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const { personId } = c.var;
    const ergebnis = await alsPerson(db, personId, async (tx) => {
      const abfrage = await abfrageLesen(tx, versuchId);
      if (!abfrage?.lernzielId) return null;
      await ausPapierkorbHolen(tx, "karteikarte", eq(karteikarte.abfrageVersuchId, versuchId));
      if (await karteZu(tx, versuchId)) return 200;
      // Zwei schnelle Klicks: Die eindeutige Spalte lässt nur eine Karte zu, der zweite Klick findet sie danach vor.
      const neu = await tx
        .insert(karteikarte)
        .values({
          personId,
          lernzielId: abfrage.lernzielId,
          frage: abfrage.frage,
          antwort: abfrage.antwort,
          gesperrt: true,
          ...neueKarte(new Date()),
          sessionId: abfrage.sessionId,
          abfrageVersuchId: versuchId,
        })
        .onConflictDoNothing({ target: karteikarte.abfrageVersuchId })
        .returning({ id: karteikarte.id });
      return neu.length > 0 ? 201 : 200;
    });
    if (ergebnis === null) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.body(null, ergebnis);
  });

  // Nimmt das Lesezeichen zurück und legt die Karte in den Papierkorb. Hat die Person sie seither wiederholt oder Frage
  // oder Antwort geändert, gibt es 409 `geaendert`; mit `?bestaetigt=1` hat sie die Warnung bestätigt.
  routen.delete("/versuche/:id/lesezeichen", async (c) => {
    const versuchId = idAusPfad(c);
    if (!versuchId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const bestaetigt = c.req.query("bestaetigt") === "1";
    const ergebnis = await alsPerson(db, c.var.personId, async (tx) => {
      const karte = await karteZu(tx, versuchId);
      if (!karte) return "nicht_gefunden" as const;
      if (!bestaetigt) {
        const abfrage = await abfrageLesen(tx, versuchId);
        const geaendert = karte.fsrs.reps > 0 || karte.frage !== abfrage?.frage || karte.antwort !== abfrage.antwort;
        if (geaendert) return "geaendert" as const;
      }
      await inPapierkorbLegen(tx, "karteikarte", karte.id);
      return "entfernt" as const;
    });
    if (ergebnis === "nicht_gefunden") return c.json<Fehler>({ code: ergebnis }, 404);
    if (ergebnis === "geaendert") return c.json<Fehler>({ code: ergebnis }, 409);
    return c.body(null, 204);
  });

  return routen;
}
