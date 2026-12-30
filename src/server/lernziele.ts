import { fachzeichenVorschlagSpeichern } from "./fachzeichen";
import { Hono } from "hono";
import { and, asc, count, eq, inArray, isNotNull, max, sql } from "drizzle-orm";
import { gefestigtNachfuehren } from "./gefestigt";
import { z } from "zod";
import { anweisung, type Anweisungen } from "./anweisungen";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { dokument, lernziel, thema, versuch } from "./db/schema";
import { gehoert, type Besitzer } from "./lernziel-besitz";
import { grundlagenIm, themenplanLesen, turnyPlantEin } from "./themenplan";
import type { Auftrag, Gateway, VerlaufsEintrag, Werkzeuge } from "./gateway";
import type { Bedeutung } from "./bedeutung";
import { holtSelbst, materialLesen, materialText, mitKuerzel, type MaterialDokument } from "./material";
import { verzeichnisAlsText } from "./materialtext";
import { modellFehler } from "./modellfehler";
import { lageLesen, personLesen, rahmenZumThema } from "./themenlage";
import { materialWerkzeuge } from "./material-werkzeuge";
import { herkunftPruefen, waehlbareDokumente } from "./dokumente/besitz";
import { type Angemeldet, eingabeLesen, idPflicht } from "./http";
import { loeschenAntwort, mitPapierkorb } from "./papierkorb";
import { schritteNachHaken } from "./kann-ich";
import { themaAusZeile } from "./thema";
import { auszuegeIm, probeLernziele } from "./probe-pdfs";
import { REGELN_FUER_ALLE, rahmenDerPerson, type TurnysArt } from "./turny";
import {
  denkstufeSchema,
  lernzielAendernSchema,
  lernzieleSpeichernSchema,
  vorschlagImThemaSchema,
  vorschlagOhneThemaSchema,
  type Fehler,
  sicherheitSchema,
  type Lernziel,
  type LernzielVorschlag,
  type SicherheitZahl,
  type Sprache,
  type Thema,
} from "../shared/schemas";

// Schritt 4 von "Neues Thema", siehe 03-lernablauf.md: Turny schlägt aus dem Material Lernziele mit Denkstufe,
// "erkennbar an" und Grundlagen vor. Das Lehrmodell schreibt sie, der Code prüft die Form und die Grundlagen.

/** Nur mit Werkzeugen: Turny holt die Seiten selbst (Ticket 530). */
const GROSSES_MATERIAL = ` Im Tag <material> steht von jedem Dokument nur das Inhaltsverzeichnis. Die Seiten holst du selbst mit dem Werkzeug "seiten_lesen". Geh das Inhaltsverzeichnis Abschnitt für Abschnitt durch, lies die Seiten jedes Abschnitts und prüfe, ob er ein Lernziel trägt. "suche" findet Stellen, die das Verzeichnis nicht zeigt. Du hast höchstens drei Runden mit Werkzeugen, danach antwortest du: Ruf darum in jeder Runde nebeneinander alle Seiten ab, die du als Nächstes brauchst. Die Fundstelle ist eine Seite, die du gelesen hast, etwa "D2 S. 33". Eine Fundstelle auf einer Seite, die du nicht gelesen hast, streicht der Code.`;

/** Nur wenn das Thema schon Lernziele hat (Ticket 274, 530). */
const VORHANDENE_LERNZIELE = `

Das Thema hat schon Lernziele, sie stehen im Tag <vorhandene_lernziele>. Die Person ergänzt ihr Thema und braucht von dir nur, was dort fehlt: Schlage die Lernziele vor, deren Zusammenhang kein vorhandenes Lernziel abdeckt. Ein Zusammenhang gilt als abgedeckt, auch wenn das vorhandene Lernziel ihn anders formuliert. Fehlt weniger, dürfen es weniger als 3 sein, und fehlt nichts, bleibt "lernziele" leer. Grundlagen zählen nur in deiner Liste.`;

/** Ticket 555: Nur ein Thema hat Fachzeichen, eine Session ohne Thema nicht. */
const FACHZEICHEN = `

Neben "lernziele" nennt "fachzeichen", womit Turny dieses Thema zeichnen soll: "strukturformeln", wenn die Person den Bau von Molekülen verstehen muss, "noten", wenn sie notierte Musik lesen muss, "schaltplaene", wenn sie elektrische Schaltungen lesen oder entwerfen muss. Trifft nichts davon zu, bleibt die Liste leer.`;

/**
 * Regeln für den Vorschlag. Stehen mit den Regeln für alle im ersten Block, gleich für alle Personen im selben Fall.
 * Erklären darum auch die Felder des Rahmens, die im zweiten Block nur mit Namen stehen.
 */
const lernzielRegeln = (grossesMaterial: boolean, ergaenzen: boolean, ohneThema: boolean, anweisungen: Anweisungen) => `Auftrag: Lernziele vorschlagen.
Wozu: Die Person wählt aus deinem Vorschlag die Lernziele ihres Themas, ohne Thema die ihrer Session. Danach plant Turny die Sessions, stellt zu jedem Lernziel Fragen auf seiner Denkstufe und ordnet die Lernzielgruppen nach den Grundlagen. Jedes Lernziel muss darum prüfbar sein.

Ein Lernziel ist eine Fähigkeit: was die Person am Ende mit dem Stoff tun kann. Seine Felder:
- "wortlaut": die Fähigkeit als Tätigkeit, etwa "erklären, warum ..." oder "für einen Fall ... wählen".
- "denkstufe": die Stufe nach Bloom, eine von remember, understand, apply, analyse, evaluate, create.
- "erkennbarAn": ein Satz in der Du-Form, der beschreibt, was die Person sichtbar tut, wenn sie es kann.
- "fundstelle": die Stelle im Material mit dem Kürzel ihres Dokuments, etwa "D1 S. 3". Leerer Text, wenn es kein Material gibt oder keine einzelne Stelle das Lernziel trägt.
- "grundlagen": die Nummern der Lernziele dieser Liste, die dieses voraussetzt, gezählt ab 1.
- "gruppe": der Name der Lernzielgruppe, in 2 bis 5 Wörtern. Eine Lernzielgruppe fasst Lernziele zusammen, die die Person in einer Session gemeinsam lernt, weil sie zu einem Zusammenhang gehören. Lernziele derselben Gruppe tragen denselben Namen.${ergaenzen ? ` Nennt der Tag <vorhandene_lernziele> unter "Lernzielgruppen:" eine passende Gruppe, nimm ihren Namen.` : ""}

Der Rahmen des Themas grenzt ab, was ein Lernziel wird. Ein Feld mit "(leer)" gibt nichts vor.
- Hintergrund der Person, Hintergrund fürs Thema und Zweck: wofür die Person lernt. Wähle Lernziele, die sie dafür braucht.
- Setting: wo sie das Gelernte anwendet, etwa in einer mündlichen Prüfung. Formuliere die Tätigkeiten passend dazu.
- Weglassen: was nicht drankommt. Daraus wird kein Lernziel.
- Tiefenfilter: eine Frage, an der du jedes Detail prüfst. Ein Detail, bei dem die Antwort nein ist, wird kein Lernziel.
- Exakt-Werte: Zahlen und Formeln, die wörtlich sitzen müssen. Nenne sie im Wortlaut des Lernziels, zu dessen Zusammenhang sie gehören. Bei anderen Zahlen zielt das Lernziel auf das Konzept dahinter.
- Materialtreue: Bei strikt und normal behandelt jedes Lernziel Inhalt, der im Material steht. Bei flexibel darf ein Lernziel darüber hinausgehen. Ohne Material gilt flexibel.
- Schwerpunkt der Session: steht ohne Thema anstelle von Thema und Zweck. Wähle Lernziele, die ihn abdecken.

Das Material steht im Tag <material>, jedes Dokument mit Kürzel wie D1, jede Seite hinter ihrer Marke wie [S. 3]. Unter "Bildbeschreibung:" steht, was auf dem Bild der Seite zu sehen ist.${grossesMaterial ? GROSSES_MATERIAL : ""}

${anweisung(anweisungen, "lernziele")}

Eine Grundlage rückt vor das Lernziel, das sie voraussetzt, denn der Code behält nur Grundlagen, die weiter oben stehen.${ohneThema ? "" : FACHZEICHEN}${ergaenzen ? VORHANDENE_LERNZIELE : ""}

Fertig ist der Vorschlag, wenn ${grossesMaterial ? "du jeden Abschnitt des Inhaltsverzeichnisses gelesen hast, " : ""}jedes Lernziel alle sechs Felder hat und jede Grundlage weiter oben steht.`;

/** Die Form der Antwort als Beispiel, für Modelle ohne Schema (Ticket 530). */
const LERNZIEL_FORM = `{"lernziele":[{"wortlaut":"...","denkstufe":"understand","erkennbarAn":"...","fundstelle":"D1 S. 3","grundlagen":[1],"gruppe":"..."}]}`;
const LERNZIEL_FORM_IM_THEMA = `${LERNZIEL_FORM.slice(0, -1)},"fachzeichen":[]}`;

/** Regeln für die Kurzbeschreibung. Ein Satz, die Themenseite zeigt ihn unter dem Namen. */
const KURZBESCHREIBUNG_REGELN = `Auftrag: Kurzbeschreibung des Themas.
Wozu: Die Themenseite zeigt deinen Satz unter dem Namen des Themas. Die Person sieht daran auf einen Blick, worum es im Thema geht und wie weit ihre Lernziele reichen.

Schreib einen Satz mit höchstens 25 Wörtern.
Fertig ist der Satz, wenn er den Gegenstand des Themas und die Reichweite der Lernziele nennt.

Der Code übernimmt deine Antwort wörtlich als Kurzbeschreibung. Antworte darum mit dem Satz allein, ohne Anführungszeichen.`;

/** Was das Modell für den Vorschlag liefern muss. Das Gateway prüft es und fordert bei falscher Form einmal neu an. */
const vorschlagZielSchema = z.object({
  wortlaut: z.string().trim().min(1).max(300),
  denkstufe: denkstufeSchema,
  erkennbarAn: z.string().trim().min(1).max(500),
  fundstelle: z.string().trim().max(60),
  grundlagen: z.array(z.number().int()),
  // Ticket 298: freiwillig, damit eine Antwort ohne Gruppe nicht den ganzen Vorschlag kostet. Das Lernziel bleibt dann
  // ohne Gruppe, bis Turny die nächste Session plant.
  gruppe: z.string().trim().min(1).max(100).optional(),
});
// Ticket 555: freiwillig und ohne Werteliste, damit ein falsches Fachzeichen nicht den ganzen Vorschlag kostet.
const fachzeichenSchema = z.array(z.string()).optional();
const vorschlagAntwortSchema = z.object({ lernziele: z.array(vorschlagZielSchema).min(1).max(20), fachzeichen: fachzeichenSchema });
/** Ticket 274: Hat das Thema schon Lernziele, darf der Vorschlag leer sein. Dann fehlt nichts. */
const weitereAntwortSchema = z.object({ lernziele: z.array(vorschlagZielSchema).max(20), fachzeichen: fachzeichenSchema });

/**
 * Was der Vorschlag braucht: den Rahmen als Text und das Material, mit Thema das des Themas, ohne Thema das gewählte der
 * neuen Session (Ticket 294).
 */
interface Vorlage {
  rahmen: string;
  /** Ticket 531: Abschnitte, die die Person ersetzt hat. */
  anweisungen: Anweisungen;
  ohneThema: boolean;
  material: MaterialDokument[];
  liestEin: boolean;
}

/**
 * Der Auftrag für den Vorschlag. Material kommt als eigene Nachricht vor die Bitte der Person. Über `ZEICHEN_GANZ`
 * Zeichen nur das Inhaltsverzeichnis, dazu `werkzeuge`.
 */
function vorschlagAuftrag(
  personId: string,
  lage: Vorlage,
  werkzeuge: Werkzeuge | null,
  vorhanden: string[],
  gruppen: string[],
): Auftrag {
  // Ticket 274: Mit vorhandenen Lernzielen ergänzt die Person ihr Thema. Was der Tag bedeutet, steht in den Regeln.
  // Ticket 298: dazu die Namen der Lernzielgruppen des Themas.
  const gruppenZeile = gruppen.length === 0 ? "" : `\nLernzielgruppen: ${gruppen.join("; ")}`;
  const schon =
    vorhanden.length === 0
      ? ""
      : `\n\n<vorhandene_lernziele>\n${vorhanden.map((w) => `- ${w}`).join("\n")}${gruppenZeile}\n</vorhandene_lernziele>`;
  const verlauf: VerlaufsEintrag[] =
    lage.material.length > 0
      ? [
          { rolle: "material", text: werkzeuge ? verzeichnisAlsText(mitKuerzel(lage.material)) : materialText(lage.material, true) },
          {
            rolle: "person",
            text: `Schlage die Lernziele für ${lage.ohneThema ? "diese Session" : "dieses Thema"} aus dem Material oben vor.${schon}`,
          },
        ]
      : [
          {
            rolle: "person",
            text: lage.ohneThema
              ? "Zu dieser Session gibt es kein Material. Schlage Lernziele aus ihrem Schwerpunkt vor, jedes mit leerer Fundstelle."
              : `Zu diesem Thema gibt es kein Material. Schlage Lernziele aus dem Namen des Themas und seinem Rahmen vor, jedes mit leerer Fundstelle.${schon}`,
          },
        ];
  return {
    personId,
    zweck: "lernziele",
    regeln: `${REGELN_FUER_ALLE}\n\n${lernzielRegeln(werkzeuge !== null, vorhanden.length > 0, lage.ohneThema, lage.anweisungen)}`,
    form: lage.ohneThema ? LERNZIEL_FORM : LERNZIEL_FORM_IM_THEMA,
    rahmen: lage.rahmen,
    verlauf,
    ...(werkzeuge ? { werkzeuge } : {}),
  };
}

/**
 * Über `ZEICHEN_GANZ` Zeichen belegt eine Fundstelle nur eine Seite, die Turny gelesen hat, `gelesen` je Kürzel. Nennt sie
 * eine andere Seite, fällt sie weg. Ohne erkanntes Dokument zählen die gelesenen Seiten aller Dokumente.
 * Fundstellen ohne Seitenzahl, etwa eine Zeitmarke, bleiben.
 */
function nurGelesene(vorschlaege: Vorschlag[], gelesen: Map<string, Set<number>>): LernzielVorschlag[] {
  const alle = new Set([...gelesen.values()].flatMap((nummern) => [...nummern]));
  return vorschlaege.map((vorschlag) => {
    const { kurz } = vorschlag;
    const v = ohneKurz(vorschlag);
    const imDokument = (kurz === null ? undefined : gelesen.get(kurz)) ?? alle;
    const seiten = [...(v.fundstelle ?? "").matchAll(/S\.\s*(\d+)(?:\s*[-–]\s*(\d+))?/g)].flatMap((m) => {
      const von = Number(m[1]);
      const bis = m[2] === undefined ? von : Number(m[2]);
      return Array.from({ length: Math.max(1, bis - von + 1) }, (_, i) => von + i);
    });
    if (seiten.every((nr) => imDokument.has(nr))) return v;
    const { wortlaut, denkstufe, erkennbarAn, grundlagen, gruppe, dokument: stelle, dokumentId } = v;
    // Bei mehreren Dokumenten ist mit der Seite auch das Dokument unbelegt.
    return { wortlaut, denkstufe, erkennbarAn, fundstelle: null, ...(stelle === undefined && dokumentId ? { dokumentId } : {}), grundlagen, ...(gruppe ? { gruppe } : {}) };
  });
}

/** Wortlaut zum Vergleichen: ohne Gross- und Kleinschreibung, mehrfache Leerzeichen und Satzzeichen am Ende. */
function vergleichbar(wortlaut: string): string {
  return wortlaut.trim().toLowerCase().replace(/\s+/g, " ").replace(/[.!?…]+$/, "");
}

/**
 * Ticket 274: Lässt Vorschläge weg, deren Wortlaut ein vorhandenes Lernziel wiederholt. Gleiches mit anderem Wortlaut
 * erkennt nur Turny, das regeln die `LERNZIEL_REGELN`. Grundlagen zählen danach unter den übrigen Vorschlägen.
 */
function ohneVorhandene<V extends { wortlaut: string; grundlagen: number[] }>(vorschlaege: V[], vorhanden: string[]): V[] {
  const schon = new Set(vorhanden.map(vergleichbar));
  const neueStelle = new Map<number, number>();
  vorschlaege.forEach((v, stelle) => {
    if (!schon.has(vergleichbar(v.wortlaut))) neueStelle.set(stelle, neueStelle.size);
  });
  return vorschlaege.flatMap((v, stelle) => {
    if (!neueStelle.has(stelle)) return [];
    const grundlagen = v.grundlagen.flatMap((g) => {
      const neu = neueStelle.get(g);
      return neu === undefined ? [] : [neu];
    });
    return [{ ...v, grundlagen }];
  });
}

/** Ein Vorschlag mit dem Kürzel, das Turny vor die Fundstelle schrieb, null ohne Kürzel. */
type Vorschlag = LernzielVorschlag & { kurz: string | null };

function ohneGruppe(v: LernzielVorschlag): LernzielVorschlag {
  const kopie = { ...v };
  delete kopie.gruppe;
  return kopie;
}

/** Der Vorschlag, wie ihn die API zurückgibt: ohne Kürzel. */
function ohneKurz(v: Vorschlag): LernzielVorschlag {
  const { wortlaut, denkstufe, erkennbarAn, fundstelle, dokument, dokumentId, grundlagen, gruppe } = v;
  return { wortlaut, denkstufe, erkennbarAn, fundstelle, ...(dokument === undefined ? {} : { dokument }), ...(dokumentId ? { dokumentId } : {}), grundlagen, ...(gruppe ? { gruppe } : {}) };
}

/**
 * Die Antwort des Modells als Vorschläge der API. Grundlagen zählen ab 0 und zeigen nur nach oben: Verweise auf sich
 * selbst, nach unten oder ausserhalb der Liste lässt der Code weg, doppelte zählen einmal.
 * Die Fundstelle verliert ihr Kürzel, die Person sieht "S. 33". Bei mehreren Dokumenten trägt der Vorschlag die Stelle
 * des Dokuments in `material` unter `dokument`, die Lernzielwahl färbt die Marke danach (Ticket 196).
 */
function alsVorschlaege(antwort: z.infer<typeof vorschlagAntwortSchema>, material: MaterialDokument[]): Vorschlag[] {
  return antwort.lernziele.map((l, stelle) => {
    const treffer = /^(D\d+)\s+(.+)$/i.exec(l.fundstelle);
    const kurz = treffer?.[1]?.toUpperCase() ?? null;
    const dokument = kurz === null ? -1 : Number(kurz.slice(1)) - 1;
    const dokumentId = material[material.length === 1 ? 0 : dokument]?.id;
    return {
      wortlaut: l.wortlaut,
      denkstufe: l.denkstufe,
      erkennbarAn: l.erkennbarAn,
      fundstelle: l.fundstelle === "" ? null : (treffer?.[2] ?? l.fundstelle),
      ...(material.length > 1 && dokument >= 0 && dokument < material.length ? { dokument } : {}),
      ...(dokumentId ? { dokumentId } : {}),
      grundlagen: [...new Set(l.grundlagen.map((nr) => nr - 1))].filter((g) => g >= 0 && g < stelle).sort((a, b) => a - b),
      ...(l.gruppe === undefined ? {} : { gruppe: l.gruppe }),
      kurz,
    };
  });
}

/**
 * Alle Lernziele eines Themas, die `tx` sieht, nach Kurznummer, mit ihren Grundlagen aus dem Plan des Themas. Ticket 292,
 * ADR 0011: mit `{ sessionId }` die Lernziele einer Session ohne Thema, ohne Grundlagen, weil nur ein Thema einen Plan hat.
 */
export async function lernzieleLesen(tx: AppDb, besitzer: Besitzer): Promise<Lernziel[]> {
  const zeilen = await tx
    .select()
    .from(lernziel)
    .where(gehoert(lernziel, besitzer))
    .orderBy(asc(lernziel.nr));
  const grundlagen = "themaId" in besitzer ? grundlagenIm((await themenplanLesen(tx, besitzer.themaId)).plan) : new Map<string, string[]>();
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
    ...(z.dokumentId === null ? {} : { dokumentId: z.dokumentId, ...(z.fundstelle === null ? {} : { fundstelle: z.fundstelle }) }),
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

/**
 * Legt Lernziele im Thema an und plant sie ein. Gibt ihre Ids in der Reihenfolge der Eingabe zurück, null ohne Thema.
 * Auch für das Lernziel, das die Person mit einer eigenen Karteikarte anlegt (Ticket 490).
 */
export async function lernzieleAnlegen(
  tx: AppDb,
  personId: string,
  themaId: string,
  neu: z.output<typeof lernzieleSpeichernSchema>["lernziele"],
): Promise<string[] | null> {
  // Sperrt das Thema: Gleichzeitiges Speichern vergibt die Kurznummern nacheinander.
  const [t] = await tx
    .select({ id: thema.id })
    .from(thema)
    .where(eq(thema.id, themaId))
    .for("update");
  if (!t) return null;
  if (neu.length === 0) return [];
  // Ticket 304: auch Nummern von Lernzielen im Papierkorb sind belegt, sonst scheiterte ihr Wiederherstellen.
  const [hoechste] = await mitPapierkorb(tx, () => tx.select({ nr: max(lernziel.nr) }).from(lernziel).where(eq(lernziel.themaId, themaId)));
  const erste = (hoechste?.nr ?? 0) + 1;
  const herkunft = await herkunftPruefen(tx, themaId, neu);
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
        ...(l.prioritaet ? { prioritaet: l.prioritaet } : {}),
        ...(l.aufgabe === undefined ? {} : { aufgabe: l.aufgabe }),
        ...herkunft[stelle],
      })),
    )
    .returning({ id: lernziel.id, nr: lernziel.nr });
  const idVon = new Map(angelegt.map((a) => [a.nr - erste, a.id]));
  // Ticket 218: Die neuen Lernziele und ihre Grundlagen kommen in den gemeinsamen Plan des Themas.
  const pfeile = neu.flatMap((l, stelle) => l.grundlagen.map((g) => ({ von: idVon.get(g) ?? "", nach: idVon.get(stelle) ?? "" })));
  const gruppeVon = new Map(neu.flatMap((l, stelle) => (l.gruppe ? [[idVon.get(stelle) ?? "", l.gruppe] as const] : [])));
  await turnyPlantEin(tx, personId, themaId, [...angelegt].sort((x, y) => x.nr - y.nr).map((a) => a.id), pfeile, gruppeVon);
  return neu.map((_, stelle) => idVon.get(stelle) ?? "");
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

  /**
   * Turny schlägt Lernziele vor. Gespeichert wird nichts: Die Person wählt ab und ergänzt, dann speichert sie.
   * Über `ZEICHEN_GANZ` Zeichen holt Turny die Seiten selbst (Ticket 55). Der Code merkt sich, welche es gelesen hat.
   */
  async function vorschlagen(
    personId: string,
    vorlage: Vorlage,
    vorhanden: string[],
    gruppen: string[],
    abbruch: AbortSignal | undefined,
  ): Promise<{ ok: true; vorschlaege: LernzielVorschlag[]; fachzeichen: string[] } | { ok: false; fehler: Fehler; status: 409 | 429 | 502 | 503 }> {
    if (vorlage.liestEin) return { ok: false, fehler: { code: "material_wird_eingelesen" }, status: 409 };
    const gelesen = new Map<string, Set<number>>();
    const werkzeuge = holtSelbst(vorlage.material)
      ? materialWerkzeuge(db, personId, mitKuerzel(vorlage.material), bedeutung, {
          wo: vorlage.ohneThema ? "im Material dieser Session" : "im Material dieses Themas",
          gelesen: (d, nummern) => {
            const seiten = gelesen.get(d.kurz) ?? new Set<number>();
            for (const nr of nummern) seiten.add(nr);
            gelesen.set(d.kurz, seiten);
          },
        })
      : null;
    try {
      const antwort = await gateway.geformt(
        { ...vorschlagAuftrag(personId, vorlage, werkzeuge, vorhanden, gruppen), ...(abbruch ? { abbruch } : {}) },
        vorhanden.length === 0 ? vorschlagAntwortSchema : weitereAntwortSchema,
      );
      const vorschlaege = ohneVorhandene(alsVorschlaege(antwort, vorlage.material), vorhanden);
      return { ok: true, fachzeichen: antwort.fachzeichen ?? [], vorschlaege: werkzeuge ? nurGelesene(vorschlaege, gelesen) : vorschlaege.map(ohneKurz) };
    } catch (fehler) {
      // Ticket 681: Die Person brach ab. Niemand wartet auf die Antwort, und es ist keine Störung fürs Protokoll.
      if (abbruch?.aborted) return { ok: false, fehler: { code: "turny_fehler" }, status: 409 };
      const { code, status, grund } = modellFehler(fehler);
      return { ok: false, fehler: { code, grund }, status };
    }
  }

  routen.post("/themen/:id/lernziele/vorschlag", async (c) => {
    const { personId } = c.var;
    const themaId = idPflicht(c);
    const { entwuerfe, dokumentIds } = await eingabeLesen(c, vorschlagImThemaSchema);
    const gelesenes = await alsPerson(db, personId, async (tx) => {
      const nur = dokumentIds && [...new Set(dokumentIds)];
      if (nur && (await waehlbareDokumente(tx, themaId, nur)).length !== nur.length) return null;
      const l = await lageLesen(tx, personId, themaId, nur);
      if (!l) return null;
      const ziele = await tx
        .select({ wortlaut: lernziel.wortlaut })
        .from(lernziel)
        .where(eq(lernziel.themaId, themaId))
        .orderBy(asc(lernziel.nr));
      const { plan } = await themenplanLesen(tx, themaId);
      // Ticket 493: Hat das Thema nur Probe-PDFs und noch keine Lernziele, liegen sie fertig bei. "Weitere Lernziele
      // vorschlagen" bleibt bei Turny.
      const mitgeliefert = ziele.length === 0 ? await probeLernziele(await auszuegeIm(tx, themaId, nur), l.sprache) : null;
      return { lage: l, vorhanden: [...ziele.map((z) => z.wortlaut), ...entwuerfe], gruppen: plan.gruppen.map((g) => g.name), mitgeliefert };
    });
    if (!gelesenes) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const { lage, vorhanden, gruppen, mitgeliefert } = gelesenes;
    if (mitgeliefert) return c.json<LernzielVorschlag[]>(ohneVorhandene(mitgeliefert, entwuerfe));
    // Ohne lesbaren Text schlüge Turny sonst aus Name, Zweck und Rahmen vor, als käme es aus den gewählten Dokumenten.
    if (dokumentIds && !lage.liestEin && lage.material.length === 0) return c.json<Fehler>({ code: "datei_unlesbar" }, 409);
    const rahmen = rahmenZumThema(lage.sprache, lage.hintergrundPerson, lage.art, lage.thema);
    const e = await vorschlagen(personId, { rahmen, anweisungen: lage.anweisungen, ohneThema: false, material: lage.material, liestEin: lage.liestEin }, vorhanden, gruppen, c.var.abbruch);
    if (!e.ok) return c.json<Fehler>(e.fehler, e.status);
    if (e.fachzeichen.length > 0) await alsPerson(db, personId, (tx) => fachzeichenVorschlagSpeichern(tx, themaId, e.fachzeichen));
    return c.json<LernzielVorschlag[]>(e.vorschlaege);
  });

  // Ticket 294, ADR 0011: Vorschlag für eine neue Session ohne Thema aus dem Material, das die Person in "Neue Session"
  // gewählt hat, und ihrem Schwerpunkt. Die Session gibt es noch nicht, darum kommen Dokumente und Schwerpunkt mit.
  routen.post("/lernziele/vorschlag", async (c) => {
    const { personId } = c.var;
    const eingabe = await eingabeLesen(c, vorschlagOhneThemaSchema);
    const ids = [...new Set(eingabe.dokumentIds)];
    const vorlage = await alsPerson(db, personId, async (tx): Promise<(Vorlage & { mitgeliefert: LernzielVorschlag[] | null }) | null> => {
      if ((await waehlbareDokumente(tx, null, ids)).length !== ids.length) return null;
      const p = await personLesen(tx, personId);
      const leerOder = (text: string) => (text === "" ? "(leer)" : text);
      const rahmen = [
        rahmenDerPerson(p.sprache, p.art),
        `Hintergrund der Person: ${leerOder(p.hintergrundPerson)}`,
        "Thema: (ohne Thema)",
        `Schwerpunkt der Session: ${leerOder(eingabe.schwerpunkt)}`,
      ].join("\n");
      const material = ids.length === 0 ? { material: [], liestEin: false } : await materialLesen(tx, inArray(dokument.id, ids));
      // Ticket 681: Nur Probe-PDFs ohne Schwerpunkt, dann liegen die Lernziele fertig bei wie in einem Thema.
      const auszuege = await tx.select({ id: dokument.id, probeAuszug: dokument.probeAuszug }).from(dokument).where(inArray(dokument.id, ids)).orderBy(asc(dokument.hochgeladenAm), asc(dokument.id));
      const mitgeliefert = eingabe.schwerpunkt === "" ? await probeLernziele(auszuege, p.sprache) : null;
      return { rahmen, anweisungen: p.anweisungen, ohneThema: true, ...material, mitgeliefert };
    });
    if (!vorlage) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    // Eine Session ohne Thema hat keine Lernzielgruppen.
    if (vorlage.mitgeliefert) return c.json<LernzielVorschlag[]>(vorlage.mitgeliefert.map(ohneGruppe));
    const e = await vorschlagen(personId, vorlage, [], [], c.var.abbruch);
    if (!e.ok) return c.json<Fehler>(e.fehler, e.status);
    return c.json<LernzielVorschlag[]>(e.vorschlaege.map(ohneGruppe));
  });

  routen.get("/themen/:id/lernziele", async (c) => {
    const themaId = idPflicht(c);
    const liste = await alsPerson(db, c.var.personId, async (tx) => {
      const [t] = await tx.select({ id: thema.id }).from(thema).where(eq(thema.id, themaId));
      return t ? lernzieleLesen(tx, { themaId }) : null;
    });
    if (!liste) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Lernziel[]>(liste);
  });

  // Hängt die gewählten und eigenen Lernziele an die bisherigen an. Kurznummern zählen im Thema weiter,
  // die Priorität startet mit dem Standard der Tabelle: normal.
  routen.post("/themen/:id/lernziele", async (c) => {
    const { personId } = c.var;
    const themaId = idPflicht(c);
    const eingabe = await eingabeLesen(c, lernzieleSpeichernSchema);
    const liste = await alsPerson(db, personId, async (tx) => {
      if (!(await lernzieleAnlegen(tx, personId, themaId, eingabe.lernziele))) return null;
      return lernzieleLesen(tx, { themaId });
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
    const id = idPflicht(c);
    const eingabe = await eingabeLesen(c, lernzielAendernSchema);
    const aenderung = eingabe;
    const geaendert = await alsPerson(db, c.var.personId, async (tx) => {
      const [jetzt] = await tx
        .select({ stand: lernziel.stand, standVorSelbst: lernziel.standVorSelbst })
        .from(lernziel)
        .where(eq(lernziel.id, id))
        .for("update");
      if (!jetzt) return undefined;
      let werte: Partial<typeof lernziel.$inferInsert> = {};
      if ("prioritaet" in aenderung) werte = { prioritaet: aenderung.prioritaet };
      else if ("wortlaut" in aenderung) {
        const { wortlaut, erkennbarAn, aufgabe } = aenderung;
        werte = aufgabe === undefined ? { wortlaut, erkennbarAn } : { wortlaut, erkennbarAn, aufgabe };
      } else if ("aufgabe" in aenderung) werte = { aufgabe: aenderung.aufgabe };
      else if (aenderung.selbst && jetzt.stand !== "selbst") werte = { stand: "selbst", standVorSelbst: jetzt.stand };
      else if (!aenderung.selbst && jetzt.stand === "selbst") werte = { stand: jetzt.standVorSelbst ?? "open", standVorSelbst: null };
      const [zeile] = await tx
        .update(lernziel)
        .set(Object.keys(werte).length > 0 ? werte : { stand: jetzt.stand })
        .where(eq(lernziel.id, id))
        .returning({ themaId: lernziel.themaId, sessionId: lernziel.sessionId });
      if (!zeile) return undefined;
      if ("selbst" in aenderung) await schritteNachHaken(tx, id, aenderung.selbst);
      // Ticket 271: Der Stand vor dem Haken kann seither gefestigt sein oder nicht mehr.
      if ("selbst" in aenderung && !aenderung.selbst) await gefestigtNachfuehren(tx, id);
      const besitzer = zeile.themaId !== null ? { themaId: zeile.themaId } : zeile.sessionId !== null ? { sessionId: zeile.sessionId } : null;
      return besitzer === null ? undefined : (await lernzieleLesen(tx, besitzer)).find((l) => l.id === id);
    });
    if (!geaendert) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Lernziel>(geaendert);
  });

  // Ticket 304: "Ganz löschen" in der Themenansicht oder der Session legt das Lernziel in den Papierkorb. Die Rückfrage
  // zeigt die Oberfläche vorher.
  routen.delete("/lernziele/:id", (c) => loeschenAntwort(c, db, "lernziel"));

  // Ticket 35, Grafik "Sicherheit gegen Ergebnis" (03-lernablauf.md): pro Stufe der Sicherheit die bewerteten Antworten
  // zu Lernzielen des Themas und die richtigen darunter. "Weiss nicht" trägt keine Sicherheit und zählt darum nicht.
  routen.get("/themen/:id/sicherheit", async (c) => {
    const themaId = idPflicht(c);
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
    const themaId = idPflicht(c);
    const gelesen = await alsPerson(db, personId, async (tx) => {
      const lage = await lageLesen(tx, personId, themaId);
      return lage ? { lage, ziele: await lernzieleLesen(tx, { themaId }) } : null;
    });
    if (!gelesen) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const { lage, ziele } = gelesen;
    let text: string;
    try {
      const auftrag = kurzbeschreibungAuftrag(personId, lage.sprache, lage.hintergrundPerson, lage.art, lage.thema, ziele);
      text = (await guenstig.antworten(auftrag, () => Promise.resolve())).trim().slice(0, 500);
    } catch (fehler) {
      const { code, status, grund } = modellFehler(fehler);
      return c.json<Fehler>({ code, grund }, status);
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
