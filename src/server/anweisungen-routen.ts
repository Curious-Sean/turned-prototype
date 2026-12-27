import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { anweisungAendernSchema, anweisungSchluesselSchema, type AnweisungenStand, type AnweisungSchluessel, type Fehler } from "../shared/schemas";
import { ORIGINALE } from "./anweisungen";
import { BEWERTUNG_REGELN } from "./bewertung";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { anweisung } from "./db/schema";
import { eingabeLesen, type Angemeldet } from "./http";
import { GESPERRT_IM_GESPRAECH } from "./schrittregeln";

// Ticket 531: "Turnys Anweisungen" in den Einstellungen (04-oberflaeche.md, "Einstellungen"). Die Person liest jeden
// Abschnitt und ersetzt die anpassbaren durch einen eigenen Text, nur für sich. Wo er im Auftrag steht, sagt
// 01-architektur.md, "Was der Code dem Modell mitgibt".

const original = (schluessel: AnweisungSchluessel) => (schluessel === "eigene" ? "" : ORIGINALE[schluessel]);
const fassung = (schluessel: AnweisungSchluessel) => createHash("sha256").update(original(schluessel)).digest("hex");

async function standLesen(tx: AppDb): Promise<AnweisungenStand> {
  const zeilen = new Map((await tx.select().from(anweisung)).map((z) => [z.schluessel, z]));
  return {
    abschnitte: anweisungSchluesselSchema.options.map((schluessel) => {
      const z = zeilen.get(schluessel);
      return {
        schluessel,
        original: original(schluessel),
        text: z?.text ?? null,
        aktiv: z?.aktiv ?? false,
        originalGeaendert: z !== undefined && z.originalFassung !== fassung(schluessel),
      };
    }),
    gesperrt: [
      { schluessel: "tags", original: GESPERRT_IM_GESPRAECH.tags },
      { schluessel: "json", original: GESPERRT_IM_GESPRAECH.json },
      { schluessel: "belege", original: GESPERRT_IM_GESPRAECH.belege },
      { schluessel: "bewertung", original: BEWERTUNG_REGELN },
    ],
  };
}

export function anweisungenRouten(db: Datenbank) {
  const routen = new Hono<Angemeldet>();

  routen.get("/anweisungen", async (c) => c.json<AnweisungenStand>(await alsPerson(db, c.var.personId, standLesen)));

  // Nur die anpassbaren Schlüssel sind erlaubt, ein gesperrter Abschnitt antwortet wie ein unbekannter.
  routen.put("/anweisungen/:schluessel", async (c) => {
    const { personId } = c.var;
    const gelesen = anweisungSchluesselSchema.safeParse(c.req.param("schluessel"));
    if (!gelesen.success) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const schluessel = gelesen.data;
    const { text, aktiv } = await eingabeLesen(c, anweisungAendernSchema);
    const stand = await alsPerson(db, personId, async (tx) => {
      const eigene = and(eq(anweisung.personId, personId), eq(anweisung.schluessel, schluessel));
      if (text === undefined) await tx.update(anweisung).set({ aktiv }).where(eigene);
      else if (text === "" || text === original(schluessel)) await tx.delete(anweisung).where(eigene);
      else {
        const werte = { text, aktiv, originalFassung: fassung(schluessel), geaendertAm: new Date() };
        await tx
          .insert(anweisung)
          .values({ personId, schluessel, ...werte })
          .onConflictDoUpdate({ target: [anweisung.personId, anweisung.schluessel], set: werte });
      }
      return standLesen(tx);
    });
    return c.json<AnweisungenStand>(stand);
  });

  return routen;
}
