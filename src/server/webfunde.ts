import { Hono } from "hono";
import { and, eq, isNull } from "drizzle-orm";
import { alsPerson, type Datenbank } from "./db/client";
import { dokument, session } from "./db/schema";
import { type Angemeldet, eingabeLesen, idPflicht } from "./http";
import { besitzerSpalten, type Besitzer } from "./dokumente/besitz";
import type { Ablage } from "./dokumente/ablage";
import { dateienSchreiben } from "./dokumente/dateisperre";
import { vorpruefen } from "./dokumente/material";
import type { Warteschlange } from "./dokumente/warteschlange";
import { webfundSchema, type Fehler, type Webfund } from "../shared/schemas";

// Ticket 303, entschieden am 21.12.2026 vom Gründer: Ein Fund aus "Externe Evidenz suchen", den die Person mit "Als
// Quelle hinzufügen" übernimmt, wird Material der Session mit Fundstelle (03-lernablauf.md, "Materialtreue"). Der Server
// legt dafür ein Text-Dokument an, das durch den gewohnten Einleser läuft. So gelten Belege, Viewer, Schalter und
// Papierkorb ohne eigenen Weg. Die Spalte `webadresse` unterscheidet es von einer hochgeladenen Datei.

/** Vermerk in `nicht_vertraulich_fassung`: Die Person hat nichts bestätigt, der Text stammt von einer öffentlichen Seite. */
const WEBFUND_FASSUNG = "webfund: öffentliche Seite aus der Websuche, keine Bestätigung der Person";

/**
 * Der Text des Dokuments: Titel, Adresse, Datum und der Auszug des Suchdienstes. Der Auszug ist nicht die ganze Seite,
 * das sagt der Text, damit Turny daraus keine Aussage über die ganze Quelle macht.
 */
export function webfundText(f: Webfund, abgerufen: Date): string {
  const datum = abgerufen.toISOString().slice(0, 10);
  return [
    f.titel,
    "",
    `Quelle aus dem Web: ${f.url}`,
    `Abgerufen am ${datum} über die Websuche (${f.dienst}), Suchtext: ${f.anfrage}`,
    "Auszug des Suchdienstes, nicht die ganze Seite. Turned hat die Quelle nicht geprüft.",
    "",
    f.auszug.trim() === "" ? "(Kein Auszug)" : f.auszug.trim(),
    "",
  ].join("\n");
}

/** POST /api/sessions/:id/webfunde: legt den Fund als Dokument an und reiht das Einlesen ein. */
export function webfundRouten({ db, ablage, warteschlange }: { db: Datenbank; ablage: Ablage; warteschlange: Warteschlange }) {
  const routen = new Hono<Angemeldet>();

  routen.post("/sessions/:id/webfunde", async (c) => {
    const { personId } = c.var;
    const sessionId = idPflicht(c);
    const eingabe = await eingabeLesen(c, webfundSchema);
    const fund = eingabe;
    const url = new URL(fund.url);
    if (url.protocol !== "https:" && url.protocol !== "http:") return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);

    const jetzt = new Date();
    const daten = new TextEncoder().encode(webfundText(fund, jetzt));
    const geprueft = await vorpruefen("webfund.txt", daten);
    if (!geprueft.ok) return c.json<Fehler>({ code: geprueft.code }, 400);

    // Zeile und Datei unter der Sperre der Person, wie beim Upload (Ticket 636, dokumente/dateisperre.ts).
    const ergebnis = await dateienSchreiben(personId, async () => {
      const zeile = await alsPerson(db, personId, async (tx) => {
        const [s] = await tx.select({ themaId: session.themaId }).from(session).where(eq(session.id, sessionId));
        if (!s) return null;
        // Ein Fund gehört dem Thema der Session wie ein Upload, ohne Thema der Session selbst.
        const besitzer: Besitzer = s.themaId === null ? { art: "session", sessionId } : { art: "thema", themaId: s.themaId };
        const spalten = besitzerSpalten(besitzer);
        // Dieselbe Adresse beim selben Besitzer gibt es nur einmal, auch nach zweimal "Als Quelle hinzufügen".
        const [da] = await tx
          .select({ id: dokument.id })
          .from(dokument)
          .where(
            and(
              eq(dokument.webadresse, url.toString()),
              spalten.themaId === null ? isNull(dokument.themaId) : eq(dokument.themaId, spalten.themaId),
              spalten.sessionId === null ? isNull(dokument.sessionId) : eq(dokument.sessionId, spalten.sessionId),
              isNull(dokument.geloeschtAm),
            ),
          );
        if (da) return { id: da.id, neu: false };
        const [neu] = await tx
          .insert(dokument)
          .values({
            personId,
            ...spalten,
            art: "text",
            dateiname: fund.titel,
            webadresse: url.toString(),
            seitenzahl: geprueft.seitenzahl,
            woerter: geprueft.woerter,
            nichtVertraulichAm: jetzt,
            nichtVertraulichFassung: WEBFUND_FASSUNG,
          })
          .returning({ id: dokument.id });
        if (!neu) throw new Error("Webfund nicht gespeichert");
        return { id: neu.id, neu: true };
      });
      if (!zeile) return null;
      if (zeile.neu) {
        try {
          await ablage.speichern(personId, zeile.id, daten);
          await warteschlange.einreihen({ dokumentId: zeile.id, personId });
        } catch (fehler) {
          console.error("Einlesen des Webfunds nicht gestartet:", fehler);
          await alsPerson(db, personId, (tx) => tx.update(dokument).set({ status: "fehlgeschlagen" }).where(eq(dokument.id, zeile.id)));
          throw fehler;
        }
      }
      return zeile;
    });
    if (!ergebnis) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);

    return c.json({ dokumentId: ergebnis.id }, ergebnis.neu ? 201 : 200);
  });

  return routen;
}
