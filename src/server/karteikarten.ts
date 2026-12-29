import { Hono } from "hono";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { anweisung, type Anweisungen } from "./anweisungen";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { bewertungspunkt, karteikarte, lernziel, person, thema, versuch } from "./db/schema";
import { KeinSchluessel, KostenlimitErreicht, type Auftrag, type Gateway, type VerlaufsEintrag } from "./gateway";
import { type Angemeldet, eingabeLesen, idPflicht } from "./http";
import { loeschenAntwort } from "./papierkorb";
import { materialText } from "./material";
import { modellFehler } from "./modellfehler";
import { lernzieleAnlegen } from "./lernziele";
import { lageLesen, rahmenZumThema, type Lage } from "./themenlage";
import { neueKarte, STUFE_NACH_ERGEBNIS, wiederholt } from "./fsrs";
import { selbstbewertungFolgen } from "./bewertung";
import { selbstbewertungFesthalten } from "./versuch";
import { fehlerGeuebt } from "./fehler";
import { zahlenRegeln } from "./exakt-werte";
import { ART_SPALTEN, REGELN_FUER_ALLE, rahmenDerPerson, SACHLICH } from "./turny";
import { denkstufeNachReglern, STUFE_TEXT, type GestellteFrage } from "./steuerung";
import { ankiLesen, ankiText, MEISTE_ANKI_KARTEN } from "../shared/anki";
import { ankiImportSchema, denkstufeSchema, eigeneKarteSchema, karteAendernSchema, kartenErstellenSchema, wiederholungSchema, type AnkiImportAntwort, type Denkstufe, type Regler, type Fehler, type Karteikarte, type KartenFrage, type Sprache } from "../shared/schemas";

// Karteikarten, Ticket 25, siehe 03-lernablauf.md ("Karteikarten"). Turny schreibt sie auf Wunsch pro Lernziel,
// die Person bearbeitet sie. Die Fälligkeit rechnet der Code nach FSRS (fsrs.ts).

/**
 * Regeln für das Schreiben. Stehen mit den Regeln für alle im ersten Block, gleich für alle Personen mit derselben
 * Einstellung zu Zahlen (Ticket 419).
 */
const kartenRegeln = (zahlenImZusammenhang: boolean, anweisungen: Anweisungen) => `Auftrag: Karteikarten schreiben.
Wozu: Die Person wiederholt jede Karte allein, sobald sie fällig ist, über Monate immer wieder. Sie liest die Frage, antwortet aus dem Gedächtnis und vergleicht dann mit der Antwort. Die Karte bleibt so, bis die Person sie ändert.

Schreib zu jedem Lernziel unter "Lernziele:" genau eine Karte. Ihre Felder:
- "lernziel": die Kurznummer des Lernziels, etwa "L2".
- "frage": eine Frage, die das Lernziel auf der Denkstufe prüft, die in seiner Zeile steht.
- "antwort": die richtige Antwort, so knapp, dass die Person ihre eigene in einer Minute daran prüft.

${anweisung(anweisungen, "karteikarten")}
${zahlenImZusammenhang ? `Jede Frage folgt bei jeder Zahl den Regeln unter "Zahlen".\n` : ""}Die Antwort steht im Material, ausser die Materialtreue im Rahmen ist flexibel.

${zahlenImZusammenhang ? `${zahlenRegeln("die Antwort")}\n\n` : ""}So hat die Person die Karten eingestellt:
- "Schwerpunkt:" nennt den Teil des Stoffs, um den es ihr geht. Leg jede Frage dorthin, soweit das Lernziel ihn berührt.
- "Tiefe:" sagt, wie weit Frage und Antwort ins Einzelne gehen. ueberblick: nur das Wichtigste. standard: so tief, wie das Lernziel verlangt. detail: auch Randfälle und Ausnahmen aus dem Material.
- "Fragearten:", falls die Zeile dasteht, sagt, wie viele der Karten integrativ sind, also zwei Konzepte verbinden, und wie viele Transfer verlangen, also das Gelernte auf eine Lage anwenden, die nicht im Material steht. "aus" heisst keine, "Standard" einzelne, "maximal" fast alle.
- "Wunsch der Person:" ist ihr freier Wunsch. Folge ihm, soweit die Regeln oben es zulassen.

Das Material steht im Tag <material>, jede Seite hinter ihrer Marke wie [S. 3].

Fertig bist du, wenn jedes Lernziel der Liste genau eine Karte hat und jede Frage alle Regeln oben erfüllt.`;

/** Die Form der Antwort als Beispiel, für Modelle ohne Schema (Ticket 530). */
const KARTEN_FORM = `{"karten":[{"lernziel":"L1","frage":"...","antwort":"..."}]}`;

/**
 * Regeln für das Umformulieren vor einer Wiederholung. Eine gesperrte Karte kommt nie hierher, ihre Frage zeigt der
 * Code wörtlich (03-lernablauf.md, "Sperren").
 */
const UMFORMULIEREN_REGELN = `Auftrag: die Frage einer Karteikarte neu formulieren.
Wozu: Die Person wiederholt die Karte jetzt. Sieht sie immer denselben Wortlaut, erkennt sie die Frage wieder, statt den Stoff abzurufen. Darum stellst du dieselbe Frage mit anderen Worten.

Unter "Frage:" steht die Frage der Karte, unter "Antwort:" ihre richtige Antwort. Deine Frage:
- prüft dasselbe wie die Frage der Karte, und die Antwort der Karte beantwortet sie vollständig.
- verrät nur, was schon die Frage der Karte verrät.
- behält bei einem Fall jede Angabe mit Messgrösse und Einheit.

Fertig ist die Frage, wenn die Antwort der Karte sie ganz beantwortet und ihr Wortlaut ein anderer ist als der der Karte.

Der Code zeigt deine Antwort wörtlich als Frage. Antworte darum mit der Frage allein, ohne Anführungszeichen.`;

/** Was das Modell für die Karten liefern muss. Das Gateway prüft es und fordert bei falscher Form einmal neu an. */
const kartenAntwortSchema = z.object({
  karten: z
    .array(
      z.object({
        lernziel: z.string().trim(),
        frage: z.string().trim().min(1).max(1000),
        antwort: z.string().trim().min(1).max(2000),
      }),
    )
    .min(1)
    .max(50),
});

interface ZielKurz {
  id: string;
  nr: number;
  wortlaut: string;
  denkstufe: Denkstufe;
}

/**
 * Ticket 657: Die Denkstufe jeder Karte. Ohne Regler die des Lernziels. Mit Reglern verteilt der Code die Karten nach
 * deren Anteilen, wie die Session ihre Fragen. Die tiefste Stufe geht an das Lernziel mit der tiefsten eigenen, so weicht
 * jede Karte möglichst wenig von ihrem Lernziel ab.
 */
export function kartenDenkstufen(eigene: Denkstufe[], regler: Regler | undefined): Denkstufe[] {
  if (!regler) return eigene;
  const verteilt: GestellteFrage[] = [];
  for (const d of eigene) verteilt.push({ lernziel: null, denkstufe: denkstufeNachReglern(regler, verteilt) ?? d, eigenschaften: [] });
  const rang = (d: Denkstufe | null) => (d === null ? 0 : denkstufeSchema.options.indexOf(d));
  const stufen = verteilt.map((f) => f.denkstufe).sort((a, b) => rang(a) - rang(b));
  const reihe = eigene.map((d, i) => ({ d, i })).sort((a, b) => rang(a.d) - rang(b.d));
  const ergebnis = [...eigene];
  reihe.forEach(({ i }, k) => {
    ergebnis[i] = stufen[k] ?? ergebnis[i] ?? "understand";
  });
  return ergebnis;
}

function kartenAuftrag(personId: string, lage: Lage, ziele: ZielKurz[], eingabe: z.output<typeof kartenErstellenSchema>): Auftrag {
  const { wunsch, schwerpunkt, tiefe, regler } = eingabe;
  const stufen = kartenDenkstufen(
    ziele.map((l) => l.denkstufe),
    regler,
  );
  const liste = ziele.map((l, i) => `L${String(l.nr)}: ${l.wortlaut} (Denkstufe ${stufen[i] ?? l.denkstufe})`).join("\n");
  const einstellungen = [
    `Schwerpunkt: ${schwerpunkt === "" ? "(keiner)" : schwerpunkt}`,
    `Tiefe: ${tiefe}`,
    ...(regler ? [`Fragearten: integrativ ${STUFE_TEXT[regler.integrativ]}, Transfer ${STUFE_TEXT[regler.transfer]}`] : []),
    `Wunsch der Person: ${wunsch === "" ? "(keiner)" : wunsch}`,
  ].join("\n");
  const bitte = `Lernziele:\n${liste}\n\n${einstellungen}\n\nSchreib die Karteikarten.`;
  const verlauf: VerlaufsEintrag[] = [
    ...(lage.material.length > 0 ? [{ rolle: "material" as const, text: materialText(lage.material) }] : []),
    { rolle: "person", text: bitte },
  ];
  return {
    personId,
    zweck: "karteikarten",
    regeln: `${REGELN_FUER_ALLE}\n\n${kartenRegeln(lage.zahlenImZusammenhang, lage.anweisungen)}`,
    form: KARTEN_FORM,
    rahmen: rahmenZumThema(lage.sprache, lage.hintergrundPerson, lage.art, lage.thema),
    verlauf,
  };
}

/** Die Felder einer Karte für die API, aus der Zeile und der Nummer ihres Lernziels. */
function alsKarteikarte(z: typeof karteikarte.$inferSelect, nr: number): Karteikarte {
  return {
    id: z.id,
    lernzielId: z.lernzielId,
    kurznummer: `L${String(nr)}`,
    frage: z.frage,
    antwort: z.antwort,
    unklar: z.unklar,
    gesperrt: z.gesperrt,
    booster: z.booster,
    faellig: z.faellig.toISOString(),
  };
}

/** Eine Karte für die API, mit der Kurznummer ihres Lernziels. */
async function karteMitNummer(tx: AppDb, zeile: typeof karteikarte.$inferSelect): Promise<Karteikarte> {
  const [ziel] = await tx.select({ nr: lernziel.nr }).from(lernziel).where(eq(lernziel.id, zeile.lernzielId));
  return alsKarteikarte(zeile, ziel?.nr ?? 0);
}

/** Alle Karten eines Themas, die `tx` sieht. Booster zuerst, dann nach Fälligkeit. */
async function kartenLesen(tx: AppDb, themaId: string): Promise<Karteikarte[]> {
  const zeilen = await tx
    .select({ karte: karteikarte, nr: lernziel.nr })
    .from(karteikarte)
    .innerJoin(lernziel, eq(lernziel.id, karteikarte.lernzielId))
    .where(eq(lernziel.themaId, themaId))
    .orderBy(desc(karteikarte.booster), asc(karteikarte.faellig), asc(lernziel.nr), asc(karteikarte.angelegtAm));
  return zeilen.map((z) => alsKarteikarte(z.karte, z.nr));
}

const ANKI_SPALTEN: Record<Sprache, [string, string]> = { de: ["Vorderseite", "Rückseite"], en: ["Front", "Back"] };

/** Wege zu den Karteikarten. */
/**
 * Hält die Selbstbewertung einer Karte fest: die nächste Fälligkeit nach FSRS (Ticket 32), den Versuch ohne Session und den
 * Stand des Lernziels wie in der Zwischenfrage (Ticket 156). null: Die Karte gibt es nicht.
 */
export async function wiederholungFesthalten(
  tx: AppDb,
  personId: string,
  id: string,
  { ergebnis, sicherheit, antwort }: z.output<typeof wiederholungSchema>,
): Promise<typeof karteikarte.$inferSelect | null> {
  const [bisher] = await tx.select().from(karteikarte).where(eq(karteikarte.id, id)).for("update");
  if (!bisher) return null;
  const jetzt = new Date();
  const [zeile] = await tx
    .update(karteikarte)
    .set(wiederholt(bisher, STUFE_NACH_ERGEBNIS[ergebnis], jetzt))
    .where(eq(karteikarte.id, id))
    .returning();
  await fehlerGeuebt(tx, bisher.fehlerVersuchId, ergebnis);
  const [v] = await tx
    .insert(versuch)
    .values({
      personId,
      sessionId: null,
      art: "karteikarte",
      frage: bisher.frage,
      lernzielId: bisher.lernzielId,
      karteikarteId: bisher.id,
      gestelltAm: jetzt,
      antwort: antwort === "" ? null : antwort,
      sicherheit,
      beantwortetAm: jetzt,
    })
    .returning({ id: versuch.id });
  if (!v) throw new Error("Versuch beim Wiederholen nicht gespeichert");
  await tx.insert(bewertungspunkt).values({ personId, versuchId: v.id, nr: 1, wortlaut: bisher.antwort, pruefergebnis: "unbelegt" });
  await selbstbewertungFesthalten(tx, { id: v.id, lernzielId: bisher.lernzielId, sicherheit }, selbstbewertungFolgen(ergebnis, sicherheit, "karteikarte"));
  return zeile ?? null;
}

export function karteikartenRouten({ db, gateway }: { db: Datenbank; gateway: Gateway }) {
  const routen = new Hono<Angemeldet>();

  routen.get("/themen/:id/karten", async (c) => {
    const themaId = idPflicht(c);
    const liste = await alsPerson(db, c.var.personId, async (tx) => {
      const [t] = await tx.select({ id: thema.id }).from(thema).where(eq(thema.id, themaId));
      return t ? kartenLesen(tx, themaId) : null;
    });
    if (!liste) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Karteikarte[]>(liste);
  });

  // Export nach Anki: alle Karten des Themas nach Lernziel, als Textdatei in UTF-8.
  routen.get("/themen/:id/karten/anki", async (c) => {
    const { personId } = c.var;
    const themaId = idPflicht(c);
    const gelesen = await alsPerson(db, personId, async (tx) => {
      const [t] = await tx.select({ name: thema.name }).from(thema).where(eq(thema.id, themaId));
      if (!t) return null;
      const [p] = await tx.select({ sprache: person.sprache }).from(person).where(eq(person.id, personId));
      const karten = (await kartenLesen(tx, themaId)).sort(
        (a, b) => Number(a.kurznummer.slice(1)) - Number(b.kurznummer.slice(1)),
      );
      return { name: t.name, sprache: p?.sprache ?? "de", karten };
    });
    if (!gelesen) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const dateiname = `${gelesen.name} - ${gelesen.sprache === "en" ? "Flashcards" : "Karteikarten"}.txt`;
    return c.body(ankiText(gelesen.karten, ANKI_SPALTEN[gelesen.sprache]), 200, {
      "content-type": "text/plain; charset=utf-8",
      "content-disposition": `attachment; filename="karteikarten.txt"; filename*=UTF-8''${encodeURIComponent(dateiname)}`,
    });
  });

  // Ticket 673: Karten aus einer Textdatei von Anki, ohne Modellaufruf. Zuerst fragt die Oberfläche ohne `uebernehmen`, was
  // die Datei enthält. Alle Karten kommen unter das Lernziel mit dem gewählten Namen, das bei Bedarf entsteht.
  routen.post("/themen/:id/karten/anki", async (c) => {
    const { personId } = c.var;
    const themaId = idPflicht(c);
    const { text, dateiname, name: gewaehlt, uebernehmen } = await eingabeLesen(c, ankiImportSchema);
    const inhalt = ankiLesen(text);
    if (!inhalt) return c.json<Fehler>({ code: "format_unbekannt" }, 400);
    if (inhalt.karten.length > MEISTE_ANKI_KARTEN) return c.json<Fehler>({ code: "datei_zu_gross" }, 413);
    const name = (gewaehlt ?? inhalt.stapel ?? dateiname).slice(0, 300);
    const antwort = await alsPerson(db, personId, async (tx): Promise<AnkiImportAntwort | null> => {
      // Die Sperre hält zwei gleichzeitige Importe derselben Datei auseinander.
      const [t] = await tx.select({ id: thema.id }).from(thema).where(eq(thema.id, themaId)).for("update");
      if (!t) return null;
      const [ziel] = await tx
        .select({ id: lernziel.id })
        .from(lernziel)
        .where(and(eq(lernziel.themaId, themaId), eq(lernziel.wortlaut, name)))
        .orderBy(asc(lernziel.nr))
        .limit(1);
      const vorhandene = ziel ? await tx.select({ frage: karteikarte.frage }).from(karteikarte).where(eq(karteikarte.lernzielId, ziel.id)) : [];
      const fragen = new Set(vorhandene.map((k) => k.frage));
      const neu = inhalt.karten.filter((k) => !fragen.has(k.frage) && fragen.add(k.frage));
      const { ohneText, zuLang, mitMedien, weitereFelder } = inhalt;
      const uebersicht = { name, anzahl: neu.length, doppelt: inhalt.karten.length - neu.length, ohneText, zuLang, mitMedien, weitereFelder };
      if (!uebernehmen || neu.length === 0) return { ...uebersicht, beispiele: neu.slice(0, 3), karten: [] };
      const lernzielId =
        ziel?.id ?? (await lernzieleAnlegen(tx, personId, themaId, [{ wortlaut: name, denkstufe: "remember", erkennbarAn: "", grundlagen: [] }]))?.[0];
      if (!lernzielId) return null;
      const [l] = await tx.select({ nr: lernziel.nr }).from(lernziel).where(eq(lernziel.id, lernzielId));
      const jetzt = new Date();
      const zeilen = await tx
        .insert(karteikarte)
        .values(neu.map((k) => ({ personId, lernzielId, ...k, gesperrt: true, ...neueKarte(jetzt) })))
        .returning();
      return { ...uebersicht, beispiele: [], karten: zeilen.map((z) => alsKarteikarte(z, l?.nr ?? 0)) };
    });
    if (!antwort) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<AnkiImportAntwort>(antwort, antwort.karten.length > 0 ? 201 : 200);
  });

  // Ticket 490: Die Person schreibt die Karte selbst, ohne Modellaufruf. Passt kein Lernziel, entsteht mit der Karte ein
  // neues, beides in einer Transaktion.
  routen.post("/themen/:id/karten/eigene", async (c) => {
    const { personId } = c.var;
    const themaId = idPflicht(c);
    const { frage, antwort, lernziel: ziel } = await eingabeLesen(c, eigeneKarteSchema);
    const karte = await alsPerson(db, personId, async (tx) => {
      const lernzielId =
        "id" in ziel
          ? ziel.id
          : (await lernzieleAnlegen(tx, personId, themaId, [{ wortlaut: ziel.neu, denkstufe: "understand", erkennbarAn: "", grundlagen: [] }]))?.[0];
      if (!lernzielId) return null;
      const [l] = await tx
        .select({ id: lernziel.id })
        .from(lernziel)
        .where(and(eq(lernziel.id, lernzielId), eq(lernziel.themaId, themaId)));
      if (!l) return null;
      const [zeile] = await tx
        .insert(karteikarte)
        .values({ personId, lernzielId, frage, antwort, gesperrt: true, ...neueKarte(new Date()) })
        .returning();
      return zeile ? karteMitNummer(tx, zeile) : null;
    });
    if (!karte) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Karteikarte>(karte, 201);
  });

  // Turny schreibt zu jedem gewählten Lernziel eine Karte. Karten zu anderen Lernzielen lässt der Code weg,
  // eine zweite zum selben Lernziel auch.
  routen.post("/themen/:id/karten", async (c) => {
    const { personId } = c.var;
    const themaId = idPflicht(c);
    const eingabe = await eingabeLesen(c, kartenErstellenSchema);
    const gelesen = await alsPerson(db, personId, async (tx) => {
      const lage = await lageLesen(tx, personId, themaId);
      if (!lage) return null;
      const ziele = await tx
        .select({ id: lernziel.id, nr: lernziel.nr, wortlaut: lernziel.wortlaut, denkstufe: lernziel.denkstufe })
        .from(lernziel)
        .where(and(eq(lernziel.themaId, themaId), inArray(lernziel.id, eingabe.lernzielIds)))
        .orderBy(asc(lernziel.nr));
      return { lage, ziele };
    });
    if (!gelesen) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const { lage, ziele } = gelesen;
    if (ziele.length !== new Set(eingabe.lernzielIds).size) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    if (lage.liestEin) return c.json<Fehler>({ code: "material_wird_eingelesen" }, 409);
    let antwort: z.infer<typeof kartenAntwortSchema>;
    try {
      antwort = await gateway.geformt(kartenAuftrag(personId, lage, ziele, eingabe), kartenAntwortSchema);
    } catch (fehler) {
      const { code, status, grund } = modellFehler(fehler);
      return c.json<Fehler>({ code, grund }, status);
    }
    const zielVon = new Map(ziele.map((l) => [`L${String(l.nr)}`, l]));
    const gesehen = new Set<string>();
    const neu = antwort.karten.filter((k) => {
      if (!zielVon.has(k.lernziel) || gesehen.has(k.lernziel)) return false;
      gesehen.add(k.lernziel);
      return true;
    });
    if (neu.length === 0) return c.json<Fehler>({ code: "turny_fehler" }, 502);
    const jetzt = new Date();
    const karten = await alsPerson(db, personId, async (tx) => {
      const zeilen = await tx
        .insert(karteikarte)
        .values(
          neu.map((k) => ({
            personId,
            lernzielId: zielVon.get(k.lernziel)?.id ?? "",
            frage: k.frage,
            antwort: k.antwort,
            gesperrt: true,
            ...neueKarte(jetzt),
          })),
        )
        .returning();
      const nrVon = new Map(ziele.map((l) => [l.id, l.nr]));
      return zeilen.map((z) => alsKarteikarte(z, nrVon.get(z.lernzielId) ?? 0));
    });
    return c.json<Karteikarte[]>(karten, 201);
  });

  routen.patch("/karten/:id", async (c) => {
    const id = idPflicht(c);
    const eingabe = await eingabeLesen(c, karteAendernSchema);
    const karte = await alsPerson(db, c.var.personId, async (tx) => {
      const [zeile] =
        Object.keys(eingabe).length === 0
          ? await tx.select().from(karteikarte).where(eq(karteikarte.id, id))
          : await tx.update(karteikarte).set(eingabe).where(eq(karteikarte.id, id)).returning();
      return zeile ? karteMitNummer(tx, zeile) : null;
    });
    if (!karte) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Karteikarte>(karte);
  });

  // Ticket 99: Löschen legt die Karte in den Papierkorb, bis Ticket 127 löschte es endgültig. Eine fremde Karte sieht die
  // Person nicht, die Row-Level Security lässt sie stehen.
  routen.delete("/karten/:id", (c) => loeschenAntwort(c, db, "karteikarte"));

  routen.post("/karten/:id/frage", async (c) => {
    const { personId } = c.var;
    const id = idPflicht(c);
    const gelesen = await alsPerson(db, personId, async (tx) => {
      const [karte] = await tx.select().from(karteikarte).where(eq(karteikarte.id, id));
      const [p] = await tx.select({ sprache: person.sprache, ...ART_SPALTEN }).from(person).where(eq(person.id, personId));
      return karte ? { karte, sprache: p?.sprache ?? "de", art: p ?? SACHLICH } : null;
    });
    if (!gelesen) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const { karte, sprache, art } = gelesen;
    const woertlich: KartenFrage = { frage: karte.frage, umformuliert: false };
    if (karte.gesperrt) return c.json(woertlich);
    try {
      const text = await gateway.antworten(
        {
          personId,
          zweck: "karteikarten",
          regeln: `${REGELN_FUER_ALLE}\n\n${UMFORMULIEREN_REGELN}`,
          rahmen: rahmenDerPerson(sprache, art),
          verlauf: [{ rolle: "person", text: `Frage: ${karte.frage}\nAntwort: ${karte.antwort}\n\nFormuliere die Frage neu.` }],
        },
        () => Promise.resolve(),
      );
      const frage = text.trim().slice(0, 1000);
      return c.json<KartenFrage>(frage === "" ? woertlich : { frage, umformuliert: true });
    } catch (fehler) {
      if (!(fehler instanceof KostenlimitErreicht || fehler instanceof KeinSchluessel)) console.error("Turny konnte die Karte nicht umformulieren:", fehler);
      return c.json(woertlich);
    }
  });

  // Die Selbstbewertung beim Wiederholen.
  routen.post("/karten/:id/wiederholung", async (c) => {
    const id = idPflicht(c);
    const wiederholung = await eingabeLesen(c, wiederholungSchema);
    const karte = await alsPerson(db, c.var.personId, async (tx) => {
      const zeile = await wiederholungFesthalten(tx, c.var.personId, id, wiederholung);
      return zeile ? karteMitNummer(tx, zeile) : null;
    });
    if (!karte) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Karteikarte>(karte);
  });

  return routen;
}
