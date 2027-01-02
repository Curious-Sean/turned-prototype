import { and, asc, eq } from "drizzle-orm";
import { eigeneAnweisungen } from "./anweisungen";
import type { Bedeutung } from "./bedeutung";
import type { AppDb, Datenbank } from "./db/client";
import { lernhandlung, nachricht, schritt, skizze } from "./db/schema";
import { fachzeichenAnleitung } from "./fachzeichen";
import type { Auftrag, VerlaufsEintrag } from "./gateway";
import { turnyImKontext, type Gespraechseintrag } from "./gespraechsverlauf";
import { rahmenDerSession, type Lage } from "./plan";
import { schrittRegeln, type Vorgabe } from "./schrittregeln";
import { dokumenteLesen, type SessionDokument } from "./session-dokumente";
import { materialNachtragen, werkzeugeDerSession } from "./session-material";
import { lernzieleImLaufendenSchritt, sitzungText, type Lernziel } from "./sitzungstext";
import { skizzenPngs } from "./skizzen";
import { REGELN_FUER_ALLE } from "./turny";
import { versucheIn } from "./versuch";
import type { Arbeitsschritt, Bildangaben, FrageArt, Fundstellenpruefung, Neben, PlanSchritt, VerlaufRolle, Zitat } from "../shared/schemas";
import { mitZitaten } from "../shared/zitat";

// Ticket 739: Jeder Weg, auf dem Turny im Gespräch einer Session antwortet, bereitet seinen Turn hier vor. `turnBeginnen`
// trägt neues Material nach, bevor der Weg die Nachricht der Person speichert. Den Auftrag gibt es nur aus einem
// begonnenen Turn, und er liest den Verlauf erst dann. So fehlt Turny kein Material, und es steht vor der Nachricht.

/** Eine gespeicherte Nachricht der Session, mit Art und Schritt für den Ablauf. */
export interface Eintrag {
  id: string;
  nr: number;
  rolle: VerlaufRolle;
  text: string;
  art: FrageArt | null;
  schrittId: string | null;
  sicherheit: number | null;
  zeitpunkt: Date;
  fundstellen: Fundstellenpruefung[];
  /** Ticket 77: was Turny tat, während er die Nachricht schrieb. Nur für die Person, nie für das Modell. */
  arbeitsschritte: Arbeitsschritt[];
  /** Ticket 24: die Skizze der Person mit ihrem PNG, bei Turny das Bild einer Bildfrage (Ticket 769). null: keine. */
  skizze: { id: string; png: Uint8Array } | null;
  /** Ticket 278: die weiteren eingefügten Bilder der Nachricht, in ihrer Reihenfolge. */
  weitere: { id: string; png: Uint8Array }[];
  /** Ticket 263: Text, den die Person angestrichen hat und mit der Nachricht schickte. */
  zitate: Zitat[];
  /** Ticket 554: Die Nachricht gehört zum Nebenkontext. */
  neben: Neben | null;
  /** Ticket 769: was Turnys Bild zeigt. Die Oberfläche bekommt es erst nach der Antwort der Person. */
  bildangaben: Bildangaben | null;
}

export async function eintraegeLesen(tx: AppDb, sessionId: string): Promise<Eintrag[]> {
  const zeilen = await tx
    .select({
      id: nachricht.id,
      nr: nachricht.nr,
      rolle: nachricht.rolle,
      text: nachricht.text,
      art: nachricht.art,
      schrittId: nachricht.schrittId,
      sicherheit: nachricht.sicherheit,
      zeitpunkt: nachricht.zeitpunkt,
      fundstellen: nachricht.fundstellen,
      arbeitsschritte: nachricht.arbeitsschritte,
      zitate: nachricht.zitate,
      neben: nachricht.neben,
      bildangaben: nachricht.bildangaben,
      skizzeId: skizze.id,
      skizzePng: skizze.vorschau,
      abweichung: lernhandlung.abweichung,
      abweichungStand: lernhandlung.abweichungStand,
      weitereSkizzen: nachricht.weitereSkizzen,
    })
    .from(nachricht)
    .leftJoin(skizze, eq(skizze.id, nachricht.skizzeId))
    .leftJoin(lernhandlung, eq(lernhandlung.nachrichtId, nachricht.id))
    .where(eq(nachricht.sessionId, sessionId))
    .orderBy(asc(nachricht.nr));
  const weitere = await skizzenPngs(tx, zeilen.flatMap((z) => z.weitereSkizzen));
  return zeilen.map(({ skizzeId, skizzePng, weitereSkizzen, abweichung, abweichungStand, ...e }, i) => ({
    ...e,
    // Ticket 554: Die Eingabe hinter einer Grobfrage gehört zum Gespräch über die Motivation, ausser das Kreuz verwarf sie.
    neben: abweichung === "motivational" && abweichungStand !== "verworfen" && abweichungStand !== "antwort" ? ("abweichung" as const) : e.neben,
    // Ticket 297: Die Eingabe hinter einer mit dem Kreuz geschlossenen Grobfrage trägt die Art der Frage, die damals
    // offen war, nach derselben Regel wie `offeneFrage`.
    art:
      abweichungStand === "antwort" && e.art === null
        ? (zeilen.slice(0, i).findLast((z) => z.schrittId === e.schrittId && z.rolle === "turny")?.art ?? "einschaetzung")
        : e.art,
    skizze: skizzeId === null || skizzePng === null ? null : { id: skizzeId, png: skizzePng },
    weitere: weitereSkizzen.flatMap((id) => weitere.filter((w) => w.id === id)),
  }));
}

/**
 * Der Verlauf für das Modell. Eine Skizze steht als Bild in der Nachricht der Person, mit der sie kam (Ticket 24).
 * Ticket 263: Ihre Zitate stehen vor ihrem Text, jedes mit seiner Quelle.
 * Ticket 769: Das Bild einer Bildfrage steht als eigener Eintrag hinter Turnys Nachricht, denn Bilder nimmt ein Modell nur
 * in der Rolle der Person an.
 */
function alsVerlauf(eintraege: Eintrag[]): Gespraechseintrag[] {
  return eintraege.flatMap(({ id, nr, rolle, text: roh, skizze: s, weitere, zitate, bildangaben }) => {
    if (bildangaben) return [{ id, nr, eintrag: { rolle, text: roh } }, ...(s ? [{ id, nr, eintrag: bildEintrag(s.png, bildangaben.zeigt) }] : [])];
    const text = mitZitaten(roh, zitate);
    const bilder = [...(s ? [s] : []), ...weitere].map(({ png }) => ({ png }));
    return { id, nr, eintrag: { rolle, text, ...bilderImEintrag(bilder) } };
  });
}

/**
 * Ticket 554: der Hauptkontext, den Turny beim Lernen liest: das Gespräch ohne den Nebenkontext. Kehrt Turny aus dem
 * Gespräch über die Motivation zur offenen Frage zurück oder ersetzt sie, gehört nur diese Frage dazu.
 */
function hauptkontext(eintraege: Eintrag[]): Eintrag[] {
  return eintraege.flatMap((e) => {
    if (e.neben === null) return [e];
    if (e.rolle !== "turny" || e.schrittId === null) return [];
    const start = /<(?:fragedaten|frage)>/.exec(e.text)?.index;
    return start === undefined ? [] : [{ ...e, text: e.text.slice(start) }];
  });
}

/** Ticket 769: das Bild einer Bildfrage für Turny, mit dem, was es zeigt. */
export function bildEintrag(png: Uint8Array, zeigt: string): VerlaufsEintrag {
  return {
    rolle: "person",
    text: `<bild_zur_frage>Der Code zeigt der Person dieses Bild zu deiner Frage, es ist nicht von ihr. Es zeigt: ${zeigt} Das liest sie erst, nachdem sie geantwortet hat.</bild_zur_frage>`,
    bild: { png },
  };
}

/** Die Bilder einer Nachricht der Person, wie das Gateway sie erwartet: das erste als `bild`, die übrigen dahinter. */
export function bilderImEintrag(bilder: { png: Uint8Array }[]): Pick<VerlaufsEintrag, "bild" | "weitereBilder"> {
  const [erstes, ...weitere] = bilder;
  return { ...(erstes ? { bild: erstes } : {}), ...(weitere.length > 0 ? { weitereBilder: weitere } : {}) };
}

/** Der laufende Schritt mit seiner ID und Einschätzung. null ohne Plan oder wenn kein Schritt läuft. */
export async function laufenderSchritt(tx: AppDb, lage: Lage) {
  const plan = lage.session.plan?.find((s) => s.status === "laeuft");
  if (!plan) return null;
  const [zeile] = await tx
    .select({ id: schritt.id, einschaetzung: schritt.einschaetzung })
    .from(schritt)
    .where(and(eq(schritt.sessionId, lage.session.id), eq(schritt.nr, plan.nr)))
    .for("update");
  return zeile ? { ...zeile, plan } : null;
}

/** Ein begonnener Turn. */
export interface Turn {
  /** Die Dokumente der Session, auch ausgeschaltete. */
  dokumente: SessionDokument[];
  /**
   * Der Text in <sitzung> zur Vorgabe. `zeilen`: was dahinter steht. Ohne `lernziele` nennt er das anstehende Lernziel und
   * die in der Session abgeschlossenen (Ticket 93).
   */
  sitzung: (vorgabe: Vorgabe, zeilen?: string[], lernziele?: Lernziel[]) => Promise<string>;
  /**
   * Der Auftrag an Turny: Regeln und Rahmen stehen hier einmal, jeder Weg gibt nur mit, was bei ihm wechselt. Mit
   * `mitWerkzeugen` holt Turny bei grossem Material selbst Seiten. Turny liest den Hauptkontext. Mit `neben` liest er
   * dahinter das Gespräch über den Plan oder über die Motivation, in dem der Turn steht (Ticket 554). So bleibt der Anfang
   * der Anfrage überall gleich.
   */
  auftrag: (
    teil: Omit<Parameters<typeof turnyImKontext>[4], "personId" | "sessionId" | "zweck" | "regeln" | "rahmen" | "werkzeuge"> & {
      regeln?: string;
      mitWerkzeugen?: boolean;
    },
    kontext?: { zusatz?: VerlaufsEintrag[]; neben?: Neben | null },
  ) => Promise<Auftrag>;
}

/**
 * Beginnt einen Turn. Der Aufrufer hält die Sperre auf dem laufenden Schritt (`laufenderSchritt`), sonst trügen zwei
 * Anfragen dasselbe Material doppelt nach. `nachtragen: false`: Der Verlauf bleibt, wie er ist.
 */
export async function turnBeginnen(
  { db, tx, bedeutung }: { db: Datenbank; tx: AppDb; bedeutung: Bedeutung | null },
  lage: Lage,
  ort: { personId: string; sessionId: string },
  aktuell: { id: string; einschaetzung: string | null; plan: PlanSchritt | null },
  { nachtragen = true }: { nachtragen?: boolean } = {},
): Promise<Turn> {
  if (nachtragen) await materialNachtragen(tx, ort);
  const dokumente = await dokumenteLesen(tx, ort.sessionId);
  return {
    dokumente,
    sitzung: async (vorgabe, zeilen = [], lernziele) => {
      const nennt = lernziele ?? (aktuell.plan ? lernzieleImLaufendenSchritt(lage, aktuell.plan, await versucheIn(tx, ort.sessionId)) : []);
      return sitzungText(lage, aktuell.plan, nennt, aktuell.einschaetzung, vorgabe, zeilen);
    },
    auftrag: async ({ mitWerkzeugen = false, ...teil }, { zusatz = [], neben = null } = {}) => {
      const eintraege = await eintraegeLesen(tx, ort.sessionId);
      const nebenkontext = neben ? alsVerlauf(eintraege.filter((e) => e.neben === neben)).map((e) => e.eintrag) : [];
      return turnyImKontext(
        db,
        tx,
        lage,
        alsVerlauf(hauptkontext(eintraege)),
        {
          ...ort,
          zweck: "gespraech",
          regeln: `${REGELN_FUER_ALLE}\n\n${schrittRegeln(lage.zahlenImZusammenhang, lage.anweisungen)}`,
          rahmen: rahmenDerSession(lage) + fachzeichenAnleitung(lage.thema) + eigeneAnweisungen(lage.anweisungen),
          ...(mitWerkzeugen ? await werkzeugeDerSession(db, tx, { ...ort, schrittId: aktuell.id }, dokumente, bedeutung) : {}),
          ...teil,
        },
        [...nebenkontext, ...zusatz],
      );
    },
  };
}
