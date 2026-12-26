import { Hono } from "hono";
import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { alsPerson, type Datenbank } from "./db/client";
import { dokument, thema } from "./db/schema";
import { waehlbareDokumente } from "./dokumente/besitz";
import type { Gateway } from "./gateway";
import { type Angemeldet, eingabeLesen, idPflicht } from "./http";
import { materialLesen, materialText, type MaterialDokument } from "./material";
import { modellFehler } from "./modellfehler";
import { lageLesen, personLesen, rahmenZumThema } from "./themenlage";
import { themaAusZeile } from "./thema";
import { REGELN_FUER_ALLE, rahmenDerPerson } from "./turny";
import { vorschlaegeAnnehmen, type ZahlVonTurny } from "./exakt-werte";
import { exaktStreichenSchema, exaktVorschlagOhneThemaSchema, type ExaktVorschlag, type Fehler, type Thema } from "../shared/schemas";

// Ticket 420: Turny sucht zur Umschreibung unter Exakt-Werte die Zahlen im Material, die Person streicht, was sie nicht
// will. Siehe src/server/exakt-werte.ts für das, was der Code annimmt und wie die Zahlen in Prompt und Prüfung kommen.

/** Regeln für den Vorschlag. Stehen mit den Regeln für alle im ersten Block, gleich für alle Personen. */
const EXAKT_REGELN = `Auftrag: Exakt-Werte vorschlagen.
Wozu: Die Person hat umschrieben, welche Zahlen sie genau können muss, kennt die Zahlen selbst aber noch nicht. Deine Liste ist ihr Überblick: Sie streicht, was sie nicht will, und Turny fragt in den Sessions genau die übrigen Zahlen ab. Jede andere Zahl fragt Turny nur als Bereich oder im Vergleich ab.

Die Umschreibung steht im Tag <umschreibung>. Das Material steht im Tag <material>, jedes Dokument mit Kürzel wie D1, jede Seite hinter ihrer Marke wie [S. 3]. Seiten ohne Ziffern fehlen dort.

Jede Zahl hat drei Felder:
- "wert": die Zahl mit Einheit, Ziffer für Ziffer wie im Material, etwa "3,5–5,0 mmol/l". Ein Bereich ist eine Zahl.
- "bedeutung": wofür die Zahl steht, in höchstens 8 Wörtern, etwa "Normwert Kalium im Serum".
- "fundstelle": die Seite mit Kürzel, auf der die Zahl steht, etwa "D1 S. 12".

Nimm jede Zahl aus dem Material, die unter die Umschreibung fällt. Steht dieselbe Zahl auf mehreren Seiten, nenne sie einmal, mit der ersten Seite. Der Code behält nur Zahlen, deren Ziffern auf der Seite ihrer Fundstelle stehen.

Fertig ist die Liste, wenn du jede Seite im Tag <material> auf Zahlen zur Umschreibung geprüft hast. Passt keine Zahl, antworte mit {"zahlen":[]}.`;

/** Die Form der Antwort als Beispiel, für Modelle ohne Schema (Ticket 530). */
const EXAKT_FORM = `{"zahlen":[{"wert":"3,5–5,0 mmol/l","bedeutung":"Normwert Kalium im Serum","fundstelle":"D1 S. 12"}]}`;

const antwortSchema = z.object({
  zahlen: z
    .array(
      z.object({
        wert: z.string().trim().min(1).max(100),
        bedeutung: z.string().trim().max(200),
        fundstelle: z.string().trim().max(60),
      }),
    )
    .max(60),
});

/** Eine Seite trägt eine Zahl, wenn sie eine Ziffer enthält. Nur diese Seiten gehen an Turny. */
const HAT_ZIFFER = /\d/;

type Gesucht = { ok: true; zahlen: ZahlVonTurny[] } | { ok: false; fehler: Fehler; status: 400 | 409 | 429 | 502 | 503 };

/**
 * Turny sucht die Zahlen zur Umschreibung im Material. Ohne Umschreibung, ohne Seite mit Ziffern oder solange Material
 * eingelesen wird, gibt es keinen Modellaufruf.
 */
async function zahlenSuchen(
  guenstig: Gateway,
  personId: string,
  rahmen: string,
  umschreibung: string,
  vorlage: { material: MaterialDokument[]; liestEin: boolean },
): Promise<Gesucht> {
  if (vorlage.liestEin) return { ok: false, fehler: { code: "material_wird_eingelesen" }, status: 409 };
  const material = vorlage.material.map((d) => ({ ...d, seiten: d.seiten.filter((s) => HAT_ZIFFER.test(s.text)) }));
  if (umschreibung === "" || material.every((d) => d.seiten.length === 0)) {
    return { ok: false, fehler: { code: "ungueltige_eingabe" }, status: 400 };
  }
  try {
    const antwort = await guenstig.geformt(
      {
        personId,
        zweck: "exakt_werte",
        regeln: `${REGELN_FUER_ALLE}\n\n${EXAKT_REGELN}`,
        form: EXAKT_FORM,
        rahmen,
        verlauf: [
          { rolle: "material", text: materialText(material, true) },
          {
            rolle: "person",
            text: `<umschreibung>\n${umschreibung}\n</umschreibung>\n\nSuche die Zahlen zu dieser Umschreibung im Material oben.`,
          },
        ],
      },
      antwortSchema,
    );
    return { ok: true, zahlen: antwort.zahlen };
  } catch (fehler) {
    const { code, status, grund } = modellFehler(fehler);
    return { ok: false, fehler: { code, grund }, status };
  }
}

/** Wege zu den vorgeschlagenen Exakt-Werten eines Themas. Den Vorschlag schreibt das günstige Modell. */
export function exaktVorschlagRouten({ db, guenstig }: { db: Datenbank; guenstig: Gateway }) {
  const routen = new Hono<Angemeldet>();

  // Turny sucht die Zahlen zur Umschreibung. Neue kommen hinter die bisherigen, angenommene und gestrichene bleiben.
  routen.post("/themen/:id/exakt-werte/vorschlag", async (c) => {
    const { personId } = c.var;
    const themaId = idPflicht(c);
    const lage = await alsPerson(db, personId, (tx) => lageLesen(tx, personId, themaId));
    if (!lage) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const rahmen = rahmenZumThema(lage.sprache, lage.hintergrundPerson, lage.art, lage.thema);
    const gesucht = await zahlenSuchen(guenstig, personId, rahmen, lage.thema.exaktWerte.trim(), lage);
    if (!gesucht.ok) return c.json<Fehler>(gesucht.fehler, gesucht.status);
    const neu = await alsPerson(db, personId, async (tx) => {
      const [jetzt] = await tx.select({ liste: thema.exaktVorschlaege }).from(thema).where(eq(thema.id, themaId)).for("update");
      if (!jetzt) return null;
      const [zeile] = await tx
        .update(thema)
        .set({ exaktVorschlaege: vorschlaegeAnnehmen(gesucht.zahlen, lage.material, jetzt.liste) })
        .where(eq(thema.id, themaId))
        .returning();
      return zeile ? themaAusZeile(zeile) : null;
    });
    if (!neu) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Thema>(neu);
  });

  // Ticket 422: dasselbe für "Neue Session" ohne Thema. Die Session gibt es noch nicht, darum kommen Material, Umschreibung
  // und bisherige Liste mit, und die Liste bleibt bis zum Start im Dialog.
  routen.post("/exakt-werte/vorschlag", async (c) => {
    const { personId } = c.var;
    const eingabe = await eingabeLesen(c, exaktVorschlagOhneThemaSchema);
    const ids = [...new Set(eingabe.dokumentIds)];
    const gelesen = await alsPerson(db, personId, async (tx) => {
      if ((await waehlbareDokumente(tx, null, ids)).length !== ids.length) return null;
      const p = await personLesen(tx, personId);
      const material = ids.length === 0 ? { material: [], liestEin: false } : await materialLesen(tx, inArray(dokument.id, ids));
      return { p, material };
    });
    if (!gelesen) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const { p, material } = gelesen;
    const rahmen = [
      rahmenDerPerson(p.sprache, p.art),
      `Hintergrund der Person: ${p.hintergrundPerson === "" ? "(leer)" : p.hintergrundPerson}`,
      "Thema: (ohne Thema)",
    ].join("\n");
    const gesucht = await zahlenSuchen(guenstig, personId, rahmen, eingabe.umschreibung, material);
    if (!gesucht.ok) return c.json<Fehler>(gesucht.fehler, gesucht.status);
    return c.json<ExaktVorschlag[]>(vorschlaegeAnnehmen(gesucht.zahlen, material.material, eingabe.bisher));
  });

  // Die Person streicht eine vorgeschlagene Zahl oder holt sie zurück.
  routen.patch("/themen/:id/exakt-werte", async (c) => {
    const themaId = idPflicht(c);
    const { wert, gestrichen } = await eingabeLesen(c, exaktStreichenSchema);
    const neu = await alsPerson(db, c.var.personId, async (tx) => {
      const [jetzt] = await tx.select({ liste: thema.exaktVorschlaege }).from(thema).where(eq(thema.id, themaId)).for("update");
      if (!jetzt?.liste.some((v) => v.wert === wert)) return null;
      const [zeile] = await tx
        .update(thema)
        .set({ exaktVorschlaege: jetzt.liste.map((v) => (v.wert === wert ? { ...v, gestrichen } : v)) })
        .where(eq(thema.id, themaId))
        .returning();
      return zeile ? themaAusZeile(zeile) : null;
    });
    if (!neu) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Thema>(neu);
  });

  return routen;
}
