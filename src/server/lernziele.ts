import { Hono } from "hono";
import { and, asc, count, eq, inArray, isNotNull, max, sql } from "drizzle-orm";
import { z } from "zod";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { bildbeschreibung, dokument, lernziel, person, seite, thema, versuch } from "./db/schema";
import { grundlagenIm, themenplanLesen, turnyPlantEin } from "./themenplan";
import { KeinSchluessel, KostenlimitErreicht, type Auftrag, type Gateway, type VerlaufsEintrag, type Werkzeuge } from "./gateway";
import type { Bedeutung } from "./bedeutung";
import { materialWerkzeuge } from "./material-werkzeuge";
import { vonBesitzer } from "./dokumente/besitz";
import { idAusPfad, type Angemeldet } from "./http";
import { schritteNachHaken } from "./kann-ich";
import { themaAusZeile } from "./thema";
import { ART_SPALTEN, REGELN_FUER_ALLE, rahmenDerPerson, SACHLICH, type TurnysArt } from "./turny";
import {
  denkstufeSchema,
  lernzielAendernSchema,
  lernzieleSpeichernSchema,
  RAHMEN_TEXTFELDER,
  type Dokumentart,
  type Fehler,
  type Inhaltseintrag,
  sicherheitSchema,
  type Lernziel,
  type LernzielVorschlag,
  type SicherheitZahl,
  type Materialtreue,
  type RahmenTextfeld,
  type Sprache,
  type Zweck,
  type Thema,
} from "../shared/schemas";
import { seitenAngabe } from "../shared/seitenbereich";

// Schritt 4 von "Neues Thema", siehe 03-lernablauf.md: Turny schlägt aus dem Material Lernziele mit Denkstufe,
// "erkennbar an" und Grundlagen vor. Das Lehrmodell schreibt sie, der Code prüft die Form und die Grundlagen.

/**
 * Bis so viele Seiten geht das Material ganz in den Kontext (ADR 0004). Darüber das Inhaltsverzeichnis, und Turny holt
 * die Seiten mit "Suche" und "Seiten lesen" (Ticket 55). Die Karteikarten bekommen darüber noch den Anfang.
 */
export const SEITEN_GANZ = 30;

/**
 * Regeln für den Vorschlag. Stehen mit den Regeln für alle im ersten Block, gleich für alle Personen. Erklären darum
 * auch die Felder des Rahmens, die im zweiten Block nur mit Namen stehen.
 */
const LERNZIEL_REGELN = `Auftrag: Lernziele vorschlagen.
Wozu: Die Person wählt aus deinem Vorschlag die Lernziele ihres Themas. Danach plant Turny die Sessions, stellt zu jedem Lernziel Fragen auf seiner Denkstufe und ordnet die Schritte nach den Grundlagen. Jedes Lernziel muss darum prüfbar sein.

Ein Lernziel ist eine Fähigkeit: was die Person am Ende mit dem Stoff tun kann. Seine Felder:
- "wortlaut": die Fähigkeit als Tätigkeit, etwa "erklären, warum ..." oder "für einen Fall ... wählen".
- "denkstufe": die Stufe nach Bloom, eine von remember, understand, apply, analyse, evaluate, create.
- "erkennbarAn": ein Satz in der Du-Form, der beschreibt, was die Person sichtbar tut, wenn sie es kann.
- "fundstelle": die Stelle im Material, etwa "S. 3". Leerer Text, wenn es kein Material gibt oder keine einzelne Stelle das Lernziel trägt.
- "grundlagen": die Nummern der Lernziele dieser Liste, die dieses voraussetzt, gezählt ab 1.

Ein Lernziel umfasst einen ganzen Zusammenhang, etwa ein Krankheitsbild, einen Mechanismus oder ein Vorgehen. Sein Wortlaut beschreibt präzis und ausschliesslich, was die Person darin können soll. Zahlen, einzelne Fakten und Details gehören als Teil in das Lernziel, zu dessen Zusammenhang sie gehören.

Der Rahmen des Themas grenzt ab, was ein Lernziel wird. Ein Feld mit "(leer)" gibt nichts vor.
- Hintergrund der Person, Hintergrund fürs Thema und Zweck: wofür die Person lernt. Wähle Lernziele, die sie dafür braucht.
- Setting: wo sie das Gelernte anwendet, etwa in einer mündlichen Prüfung. Formuliere die Tätigkeiten passend dazu.
- Weglassen: was nicht drankommt. Daraus wird kein Lernziel.
- Tiefenfilter: eine Frage, an der du jedes Detail prüfst. Ein Detail, bei dem die Antwort nein ist, wird kein Lernziel.
- Exakt-Werte: Zahlen und Formeln, die wörtlich sitzen müssen. Nenne sie im Wortlaut des Lernziels, zu dessen Zusammenhang sie gehören. Bei anderen Zahlen zielt das Lernziel auf das Konzept dahinter.
- Materialtreue: Bei strikt und normal behandelt jedes Lernziel Inhalt, der im Material steht. Bei flexibel darf ein Lernziel darüber hinausgehen. Ohne Material gilt flexibel.

Das Material steht im Tag <material>, jede Seite hinter ihrer Marke wie [S. 3]. Unter "Bildbeschreibung:" steht, was auf dem Bild der Seite zu sehen ist. Das Bild selbst siehst du nicht. Material über ${String(SEITEN_GANZ)} Seiten: Dann steht im Tag <material> nur das Inhaltsverzeichnis jedes Dokuments, mit Kürzel wie D1. Die Seiten holst du selbst mit dem Werkzeug "seiten_lesen". Geh das Inhaltsverzeichnis Abschnitt für Abschnitt durch, lies die Seiten jedes Abschnitts und prüfe, ob er ein Lernziel trägt. "suche" findet Stellen, die das Verzeichnis nicht zeigt. Du hast höchstens drei Runden mit Werkzeugen, danach antwortest du: Ruf darum in jeder Runde nebeneinander alle Seiten ab, die du als Nächstes brauchst. Die Fundstelle ist eine Seite, die du gelesen hast, ohne Kürzel, etwa "S. 33". Eine Fundstelle auf einer Seite, die du nicht gelesen hast, streicht der Code.

So gehst du vor:
1. Geh die sechs Denkstufen als Checkliste durch und prüfe bei jeder, ob der Stoff ein Lernziel auf ihr trägt. Eine Stufe ohne Lernziel ist normal.
2. Ordne nach Wichtigkeit, die wichtigsten zuerst. Eine Grundlage rückt vor das Lernziel, das sie voraussetzt, denn der Code behält nur Grundlagen, die weiter oben stehen.
3. Schlage 3 bis 12 Lernziele vor.

Fertig ist der Vorschlag, wenn du alle sechs Denkstufen geprüft hast, bei Material über ${String(SEITEN_GANZ)} Seiten jeden Abschnitt des Inhaltsverzeichnisses, jedes Lernziel einen ganzen Zusammenhang umfasst und alle fünf Felder hat und jede Grundlage weiter oben steht.

Der Code liest deine Antwort als JSON. Antworte nur mit JSON ohne Codeblock, in dieser Form:
{"lernziele":[{"wortlaut":"...","denkstufe":"understand","erkennbarAn":"...","fundstelle":"S. 3","grundlagen":[1]}]}`;

/** Regeln für die Kurzbeschreibung. Ein Satz, die Themenseite zeigt ihn unter dem Namen. */
const KURZBESCHREIBUNG_REGELN = `Auftrag: Kurzbeschreibung des Themas.
Wozu: Die Themenseite zeigt deinen Satz unter dem Namen des Themas. Die Person sieht daran auf einen Blick, worum es im Thema geht und wie weit ihre Lernziele reichen.

Schreib einen Satz mit höchstens 25 Wörtern.
Fertig ist der Satz, wenn er den Gegenstand des Themas und die Reichweite der Lernziele nennt.

Der Code übernimmt deine Antwort wörtlich als Kurzbeschreibung. Antworte darum mit dem Satz allein, ohne Anführungszeichen.`;

/** Was das Modell für den Vorschlag liefern muss. Das Gateway prüft es und fordert bei falscher Form einmal neu an. */
const vorschlagAntwortSchema = z.object({
  lernziele: z
    .array(
      z.object({
        wortlaut: z.string().trim().min(1).max(300),
        denkstufe: denkstufeSchema,
        erkennbarAn: z.string().trim().min(1).max(500),
        fundstelle: z.string().trim().max(60),
        grundlagen: z.array(z.number().int()),
      }),
    )
    .min(1)
    .max(20),
});

const ZWECK_TEXT: Record<Zweck, string> = {
  pruefung: "vor allem für eine Prüfung",
  praxis: "vor allem für ein Projekt oder den Beruf",
  beides: "für Prüfung und Praxis gleichermassen",
};

const FELD_TEXT: Record<RahmenTextfeld, string> = {
  hintergrund: "Hintergrund fürs Thema",
  setting: "Setting",
  weglassen: "Weglassen",
  tiefenfilter: "Tiefenfilter",
  exaktWerte: "Exakt-Werte",
};

/** Was der Vorschlag über das Thema weiss: Person, Thema mit Rahmen und das eingelesene Material. */
export interface Lage {
  sprache: Sprache;
  hintergrundPerson: string;
  /** Ticket 90: Turnys Art aus den Einstellungen, Teil des Rahmens der Person. */
  art: TurnysArt;
  thema: typeof thema.$inferSelect;
  material: MaterialDokument[];
  /** Ein Dokument wird noch eingelesen. Dann wartet der Vorschlag. */
  liestEin: boolean;
}

interface MaterialDokument {
  id: string;
  art: Dokumentart;
  dateiname: string;
  seitenzahl: number;
  /** Erste Seite im Original, Ticket 66. */
  ersteSeite: number;
  inhaltsverzeichnis: Inhaltseintrag[];
  /** `bild`: Beschreibung des günstigen Modells, wenn die Seite bildlastig ist (Ticket 08). */
  seiten: { nr: number; text: string; bild: string | null }[];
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
    return t.rahmenAn ? [`- ${FELD_TEXT[feld]}: ${wert(t[feld])}`] : [];
  });
  return [
    rahmenDerPerson(sprache, art),
    `Hintergrund der Person: ${hintergrundPerson === "" ? "(leer)" : hintergrundPerson}`,
    `Thema: ${t.name}`,
    `Zweck: ${ZWECK_TEXT[t.zweck]}`,
    "Rahmen des Themas:",
    ...felder,
    `- Materialtreue: ${session?.materialtreue ?? t.materialtreue ?? "strikt"}`,
  ].join("\n");
}

/** Das Material als Text mit Seitenmarken. Über `SEITEN_GANZ` Seiten: Inhaltsverzeichnis und die ersten Seiten. */
export function materialText(material: MaterialDokument[]): string {
  const gesamt = material.reduce((summe, d) => summe + d.seiten.length, 0);
  let uebrig = SEITEN_GANZ;
  return material
    .map((d) => {
      const teile = [`Dokument: ${d.dateiname}`];
      if (gesamt > SEITEN_GANZ && d.inhaltsverzeichnis.length > 0) {
        teile.push("Inhaltsverzeichnis:", ...d.inhaltsverzeichnis.map((e) => `- ${e.titel} (S. ${String(e.seite)})`));
      }
      const ganz = d.seiten.slice(0, Math.max(0, uebrig));
      uebrig -= ganz.length;
      teile.push(
        ...ganz.map((s) => {
          const bild = s.bild === null ? "" : `\nBildbeschreibung: ${s.bild}`;
          return `[S. ${String(s.nr)}]\n${s.text}${bild}`;
        }),
      );
      if (ganz.length < d.seiten.length) {
        teile.push(`(Die Seiten ab ${String(ganz.length + 1)} fehlen hier. Was sie behandeln, zeigt das Inhaltsverzeichnis.)`);
      }
      return teile.join("\n\n");
    })
    .join("\n\n");
}

/** Das Material als Dokumente mit Kürzel D1, D2 in der Reihenfolge des Hochladens, wie in der Session. */
function mitKuerzel(material: MaterialDokument[]): (MaterialDokument & { kurz: string })[] {
  return material.map((d, i) => ({ ...d, kurz: `D${String(i + 1)}` }));
}

/** Pro Dokument Kürzel, Name, Seitenzahl und das ganze Inhaltsverzeichnis. Für Material über `SEITEN_GANZ` Seiten. */
function verzeichnisText(material: MaterialDokument[]): string {
  return mitKuerzel(material)
    .map((d) =>
      [
        `Dokument ${d.kurz}: ${d.dateiname}, ${seitenAngabe(d)}`,
        "Inhaltsverzeichnis:",
        ...d.inhaltsverzeichnis.map((e) => `${"  ".repeat(e.ebene - 1)}- S. ${String(e.seite)} ${e.titel}`),
      ].join("\n"),
    )
    .join("\n\n");
}

/** Ob Turny das Material selbst holt: über `SEITEN_GANZ` Seiten zusammen. */
function holtSelbst(material: MaterialDokument[]): boolean {
  return material.reduce((summe, d) => summe + d.seiten.length, 0) > SEITEN_GANZ;
}

/**
 * Der Auftrag für den Vorschlag. Material kommt als eigene Nachricht vor die Bitte der Person. Über `SEITEN_GANZ`
 * Seiten nur das Inhaltsverzeichnis, dazu `werkzeuge`.
 */
function vorschlagAuftrag(personId: string, lage: Lage, werkzeuge: Werkzeuge | null): Auftrag {
  const verlauf: VerlaufsEintrag[] =
    lage.material.length > 0
      ? [
          { rolle: "material", text: werkzeuge ? verzeichnisText(lage.material) : materialText(lage.material) },
          { rolle: "person", text: "Schlage die Lernziele für dieses Thema aus dem Material oben vor." },
        ]
      : [
          {
            rolle: "person",
            text: "Zu diesem Thema gibt es kein Material. Schlage Lernziele aus dem Namen des Themas und seinem Rahmen vor, jedes mit leerer Fundstelle.",
          },
        ];
  return {
    personId,
    zweck: "lernziele",
    regeln: `${REGELN_FUER_ALLE}\n\n${LERNZIEL_REGELN}`,
    rahmen: rahmenZumThema(lage.sprache, lage.hintergrundPerson, lage.art, lage.thema),
    verlauf,
    ...(werkzeuge ? { werkzeuge } : {}),
  };
}

/**
 * Über `SEITEN_GANZ` Seiten belegt eine Fundstelle nur eine Seite, die Turny gelesen hat. Nennt sie eine andere Seite,
 * fällt sie weg. Fundstellen ohne Seitenzahl, etwa eine Zeitmarke, bleiben.
 */
function nurGelesene(vorschlaege: LernzielVorschlag[], gelesen: Set<number>): LernzielVorschlag[] {
  return vorschlaege.map((v) => {
    const seiten = [...(v.fundstelle ?? "").matchAll(/S\.\s*(\d+)(?:\s*[-–]\s*(\d+))?/g)].flatMap((m) => {
      const von = Number(m[1]);
      const bis = m[2] === undefined ? von : Number(m[2]);
      return Array.from({ length: Math.max(1, bis - von + 1) }, (_, i) => von + i);
    });
    return seiten.every((nr) => gelesen.has(nr)) ? v : { ...v, fundstelle: null };
  });
}

/**
 * Die Antwort des Modells als Vorschläge der API. Grundlagen zählen ab 0 und zeigen nur nach oben: Verweise auf sich
 * selbst, nach unten oder ausserhalb der Liste lässt der Code weg, doppelte zählen einmal.
 */
function alsVorschlaege(antwort: z.infer<typeof vorschlagAntwortSchema>): LernzielVorschlag[] {
  return antwort.lernziele.map((l, stelle) => ({
    wortlaut: l.wortlaut,
    denkstufe: l.denkstufe,
    erkennbarAn: l.erkennbarAn,
    fundstelle: l.fundstelle === "" ? null : l.fundstelle,
    grundlagen: [...new Set(l.grundlagen.map((nr) => nr - 1))].filter((g) => g >= 0 && g < stelle).sort((a, b) => a - b),
  }));
}

/** Liest Person, Thema und eingelesenes Material. Null, wenn `tx` das Thema nicht sieht. */
export async function lageLesen(tx: AppDb, personId: string, themaId: string): Promise<Lage | null> {
  const [t] = await tx.select().from(thema).where(eq(thema.id, themaId));
  if (!t) return null;
  const [p] = await tx
    .select({ sprache: person.sprache, hintergrund: person.hintergrund, ...ART_SPALTEN })
    .from(person)
    .where(eq(person.id, personId));
  const dokumente = await tx
    .select({
      id: dokument.id,
      art: dokument.art,
      dateiname: dokument.dateiname,
      seitenzahl: dokument.seitenzahl,
      ersteSeite: dokument.ersteSeite,
      status: dokument.status,
      inhaltsverzeichnis: dokument.inhaltsverzeichnis,
    })
    .from(dokument)
    .where(vonBesitzer({ art: "thema", themaId }))
    .orderBy(asc(dokument.hochgeladenAm), asc(dokument.id));
  const bereit = dokumente.filter((d) => d.status === "bereit");
  const seiten =
    bereit.length === 0
      ? []
      : await tx
          .select({ dokumentId: seite.dokumentId, nr: seite.nr, text: seite.text, bild: bildbeschreibung.text })
          .from(seite)
          .leftJoin(
            bildbeschreibung,
            and(eq(bildbeschreibung.dokumentId, seite.dokumentId), eq(bildbeschreibung.nr, seite.nr)),
          )
          .where(
            inArray(
              seite.dokumentId,
              bereit.map((d) => d.id),
            ),
          )
          .orderBy(asc(seite.nr));
  return {
    sprache: p?.sprache ?? "de",
    hintergrundPerson: p?.hintergrund ?? "",
    art: p ?? SACHLICH,
    thema: t,
    liestEin: dokumente.some((d) => d.status === "wird_eingelesen"),
    material: bereit.map((d) => ({
      id: d.id,
      art: d.art,
      dateiname: d.dateiname,
      seitenzahl: d.seitenzahl,
      ersteSeite: d.ersteSeite,
      inhaltsverzeichnis: d.inhaltsverzeichnis,
      seiten: seiten.filter((s) => s.dokumentId === d.id).map(({ nr, text, bild }) => ({ nr, text, bild })),
    })),
  };
}

/** Alle Lernziele eines Themas, die `tx` sieht, nach Kurznummer, mit ihren Grundlagen aus dem Plan des Themas. */
async function lernzieleLesen(tx: AppDb, themaId: string): Promise<Lernziel[]> {
  const zeilen = await tx.select().from(lernziel).where(eq(lernziel.themaId, themaId)).orderBy(asc(lernziel.nr));
  const grundlagen = grundlagenIm((await themenplanLesen(tx, themaId)).plan);
  const nrVon = new Map(zeilen.map((z) => [z.id, z.nr]));
  return zeilen.map((z) => ({
    id: z.id,
    kurznummer: `L${String(z.nr)}`,
    wortlaut: z.wortlaut,
    denkstufe: z.denkstufe,
    erkennbarAn: z.erkennbarAn,
    prioritaet: z.prioritaet,
    stand: z.stand,
    ausKontextEntfernt: z.ausKontextEntfernt,
    aufgabe: z.aufgabe,
    grundlagen: [...(grundlagen.get(z.id) ?? [])].sort((a, b) => (nrVon.get(a) ?? 0) - (nrVon.get(b) ?? 0)),
  }));
}

/** Der Auftrag für die Kurzbeschreibung: Rahmen des Themas und die Lernziele mit Kurznummer. */
function kurzbeschreibungAuftrag(
  personId: string,
  sprache: Sprache,
  hintergrundPerson: string,
  art: TurnysArt,
  t: typeof thema.$inferSelect,
  ziele: Lernziel[],
): Auftrag {
  const liste = ziele.length === 0 ? "(noch keine)" : ziele.map((l) => `${l.kurznummer}: ${l.wortlaut}`).join("\n");
  return {
    personId,
    zweck: "kurzbeschreibung",
    regeln: `${REGELN_FUER_ALLE}\n\n${KURZBESCHREIBUNG_REGELN}`,
    rahmen: rahmenZumThema(sprache, hintergrundPerson, art, t),
    verlauf: [{ rolle: "person", text: `Lernziele:\n${liste}\n\nSchreib die Kurzbeschreibung.` }],
  };
}

/** Fehler eines Modellaufrufs als Antwort der API. */
export function modellFehler(fehler: unknown): { code: Fehler["code"]; status: 429 | 502 | 503 } {
  if (fehler instanceof KostenlimitErreicht) return { code: "kostenlimit_erreicht", status: 429 };
  if (fehler instanceof KeinSchluessel) return { code: "kein_schluessel", status: 503 };
  console.error("Turny konnte nicht antworten:", fehler);
  return { code: "turny_fehler", status: 502 };
}

/** Wege zu den Lernzielen eines Themas. */
export function lernzielRouten({
  db,
  gateway,
  guenstig,
  bedeutung,
}: {
  db: Datenbank;
  gateway: Gateway;
  guenstig: Gateway;
  bedeutung: Bedeutung | null;
}) {
  const routen = new Hono<Angemeldet>();

  // Turny schlägt Lernziele vor. Gespeichert wird nichts: Die Person wählt ab und ergänzt, dann speichert sie.
  routen.post("/themen/:id/lernziele/vorschlag", async (c) => {
    const { personId } = c.var;
    const themaId = idAusPfad(c);
    if (!themaId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const lage = await alsPerson(db, personId, (tx) => lageLesen(tx, personId, themaId));
    if (!lage) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    if (lage.liestEin) return c.json<Fehler>({ code: "material_wird_eingelesen" }, 409);
    // Über 30 Seiten holt Turny die Seiten selbst (Ticket 55). Der Code merkt sich, welche es gelesen hat.
    const gelesen = new Set<number>();
    const werkzeuge = holtSelbst(lage.material)
      ? materialWerkzeuge(db, personId, mitKuerzel(lage.material), bedeutung, {
          wo: "im Material dieses Themas",
          gelesen: (_d, nummern) => {
            for (const nr of nummern) gelesen.add(nr);
          },
        })
      : null;
    try {
      const antwort = await gateway.geformt(vorschlagAuftrag(personId, lage, werkzeuge), vorschlagAntwortSchema);
      const vorschlaege = alsVorschlaege(antwort);
      return c.json<LernzielVorschlag[]>(werkzeuge ? nurGelesene(vorschlaege, gelesen) : vorschlaege);
    } catch (fehler) {
      const { code, status } = modellFehler(fehler);
      return c.json<Fehler>({ code }, status);
    }
  });

  routen.get("/themen/:id/lernziele", async (c) => {
    const themaId = idAusPfad(c);
    if (!themaId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const liste = await alsPerson(db, c.var.personId, async (tx) => {
      const [t] = await tx.select({ id: thema.id }).from(thema).where(eq(thema.id, themaId));
      return t ? lernzieleLesen(tx, themaId) : null;
    });
    if (!liste) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Lernziel[]>(liste);
  });

  // Hängt die gewählten und eigenen Lernziele an die bisherigen an. Kurznummern zählen im Thema weiter,
  // die Priorität startet mit dem Standard der Tabelle: normal.
  routen.post("/themen/:id/lernziele", async (c) => {
    const { personId } = c.var;
    const themaId = idAusPfad(c);
    if (!themaId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const eingabe = lernzieleSpeichernSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const liste = await alsPerson(db, personId, async (tx) => {
      // Sperrt das Thema: Gleichzeitiges Speichern vergibt die Kurznummern nacheinander.
      const [t] = await tx
        .select({ id: thema.id })
        .from(thema)
        .where(eq(thema.id, themaId))
        .for("update");
      if (!t) return null;
      const neu = eingabe.data.lernziele;
      if (neu.length > 0) {
        const [hoechste] = await tx.select({ nr: max(lernziel.nr) }).from(lernziel).where(eq(lernziel.themaId, themaId));
        const erste = (hoechste?.nr ?? 0) + 1;
        const angelegt = await tx
          .insert(lernziel)
          .values(
            neu.map((l, stelle) => ({
              personId,
              themaId,
              nr: erste + stelle,
              wortlaut: l.wortlaut,
              denkstufe: l.denkstufe,
              erkennbarAn: l.erkennbarAn,
            })),
          )
          .returning({ id: lernziel.id, nr: lernziel.nr });
        const idVon = new Map(angelegt.map((a) => [a.nr - erste, a.id]));
        // Ticket 218: Die neuen Lernziele und ihre Grundlagen kommen in den gemeinsamen Plan des Themas.
        const pfeile = neu.flatMap((l, stelle) => l.grundlagen.map((g) => ({ von: idVon.get(g) ?? "", nach: idVon.get(stelle) ?? "" })));
        await turnyPlantEin(tx, personId, themaId, [...angelegt].sort((x, y) => x.nr - y.nr).map((a) => a.id), pfeile);
      }
      return lernzieleLesen(tx, themaId);
    });
    if (!liste) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Lernziel[]>(liste, 201);
  });

  // Ticket 35: Die Person ändert die Priorität in der Spalte "Wichtig" oder hakt das Lernziel selbst ab. Der Haken
  // setzt den Stand "selbst" (03-lernablauf.md) und merkt sich den Stand davor. Nimmt sie ihn weg, gilt dieser wieder,
  // ohne gemerkten Stand "offen", wie im Mockup. Ein fremdes Lernziel sieht sie nicht. Ticket 85: Der Schalter "Aufgabe"
  // setzt, ob Turny zum Lernziel eine Aufgabe stellt.
  // Ticket 173: Der Haken erledigt oder öffnet Schritte im Plan offener Sessions, siehe `schritteNachHaken`.
  // Ticket 224: Die Person ändert Wortlaut und "Daran erkennst du es". Alles andere bleibt an derselben Zeile, und jede
  // Ansicht und Turny lesen den Wortlaut von dort.
  routen.patch("/lernziele/:id", async (c) => {
    const id = idAusPfad(c);
    if (!id) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const eingabe = lernzielAendernSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const aenderung = eingabe.data;
    const geaendert = await alsPerson(db, c.var.personId, async (tx) => {
      const [jetzt] = await tx
        .select({ stand: lernziel.stand, standVorSelbst: lernziel.standVorSelbst })
        .from(lernziel)
        .where(eq(lernziel.id, id))
        .for("update");
      if (!jetzt) return undefined;
      let werte: Partial<typeof lernziel.$inferInsert> = {};
      if ("prioritaet" in aenderung) werte = { prioritaet: aenderung.prioritaet };
      else if ("aufgabe" in aenderung) werte = { aufgabe: aenderung.aufgabe };
      else if ("wortlaut" in aenderung) werte = { wortlaut: aenderung.wortlaut, erkennbarAn: aenderung.erkennbarAn };
      else if (aenderung.selbst && jetzt.stand !== "selbst") werte = { stand: "selbst", standVorSelbst: jetzt.stand };
      else if (!aenderung.selbst && jetzt.stand === "selbst") werte = { stand: jetzt.standVorSelbst ?? "open", standVorSelbst: null };
      const [zeile] = await tx
        .update(lernziel)
        .set(Object.keys(werte).length > 0 ? werte : { stand: jetzt.stand })
        .where(eq(lernziel.id, id))
        .returning({ themaId: lernziel.themaId });
      if (!zeile) return undefined;
      if ("selbst" in aenderung) await schritteNachHaken(tx, id, aenderung.selbst);
      return (await lernzieleLesen(tx, zeile.themaId)).find((l) => l.id === id);
    });
    if (!geaendert) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Lernziel>(geaendert);
  });

  // Ticket 35, Grafik "Sicherheit gegen Ergebnis" (03-lernablauf.md): pro Stufe der Sicherheit die bewerteten Antworten
  // zu Lernzielen des Themas und die richtigen darunter. "Weiss nicht" trägt keine Sicherheit und zählt darum nicht.
  routen.get("/themen/:id/sicherheit", async (c) => {
    const themaId = idAusPfad(c);
    if (!themaId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const zahlen = await alsPerson(db, c.var.personId, async (tx) => {
      const [t] = await tx.select({ id: thema.id }).from(thema).where(eq(thema.id, themaId));
      if (!t) return null;
      return tx
        .select({
          sicherheit: versuch.sicherheit,
          anzahl: count(),
          richtig: sql<number>`count(*) FILTER (WHERE ${versuch.ergebnis} = 'richtig')`.mapWith(Number),
        })
        .from(versuch)
        .innerJoin(lernziel, eq(lernziel.id, versuch.lernzielId))
        .where(and(eq(lernziel.themaId, themaId), isNotNull(versuch.sicherheit), isNotNull(versuch.ergebnis)))
        .groupBy(versuch.sicherheit)
        .orderBy(asc(versuch.sicherheit));
    });
    if (!zahlen) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<SicherheitZahl[]>(
      zahlen.flatMap(({ sicherheit, anzahl, richtig }) => {
        const stufe = sicherheitSchema.safeParse(sicherheit);
        return stufe.success ? [{ sicherheit: stufe.data, anzahl, richtig }] : [];
      }),
    );
  });

  // Das günstige Modell beschreibt das Thema in einem Satz, sobald die Lernziele stehen. Der Browser wartet nicht darauf.
  routen.post("/themen/:id/kurzbeschreibung", async (c) => {
    const { personId } = c.var;
    const themaId = idAusPfad(c);
    if (!themaId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const gelesen = await alsPerson(db, personId, async (tx) => {
      const lage = await lageLesen(tx, personId, themaId);
      return lage ? { lage, ziele: await lernzieleLesen(tx, themaId) } : null;
    });
    if (!gelesen) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const { lage, ziele } = gelesen;
    let text: string;
    try {
      const auftrag = kurzbeschreibungAuftrag(personId, lage.sprache, lage.hintergrundPerson, lage.art, lage.thema, ziele);
      text = (await guenstig.antworten(auftrag, () => Promise.resolve())).trim().slice(0, 500);
    } catch (fehler) {
      const { code, status } = modellFehler(fehler);
      return c.json<Fehler>({ code }, status);
    }
    const neu = await alsPerson(db, personId, async (tx) => {
      const [zeile] = await tx
        .update(thema)
        .set({ kurzbeschreibung: text })
        .where(eq(thema.id, themaId))
        .returning();
      return zeile ? themaAusZeile(zeile) : null;
    });
    if (!neu) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Thema>(neu);
  });

  return routen;
}
