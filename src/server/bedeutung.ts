import { and, eq } from "drizzle-orm";
import pg from "pg";
import { z } from "zod";
import { alsPerson, type Datenbank } from "./db/client";
import { abrechnungErstellen } from "./abrechnung";
import { KostenlimitErreicht, type Verbrauchsprotokoll } from "./gateway";
import { kostenBerechnen, type Preis } from "./gateway/katalog";
import type { Kostenlimit } from "./gateway/kostenlimit";
import { abschnitt, bildbeschreibung, seite } from "./db/schema";
import type { EinleseAuftrag } from "./dokumente/warteschlange";
import { schluesselSchwaerzen } from "./verschluesselung";

// Suche nach Bedeutung über die API von Cohere, Ticket 30 (ADR 0004, Ergänzung vom 11.12.2026). Cohere ist nicht im
// Gateway der Sprachmodelle und hat einen eigenen Schlüssel, `COHERE_API_KEY` (01-architektur.md, "Modelle").
// Embeddings: jede Seite beim Upload, die Anfrage bei jeder Suche. Reranker: ordnet die besten Treffer neu.

/**
 * Feste Modellversionen, Fast statt Pro seit Ticket 158 (ADR 0004, Ergänzung vom 14.12.2026). Namen laut
 * docs.cohere.com/docs/models, gelesen am 16.12.2026. Pro und Fast teilen laut docs.cohere.com/docs/cohere-embed
 * denselben Vektorraum: Abschnitte, die noch mit Pro eingebettet sind, bleiben gültig. Ein Wechsel zu einem Modell
 * mit anderem Vektorraum heisst dagegen: alle Abschnitte neu einbetten.
 */
export const EMBEDDING_MODELL = "embed-v5.0-fast";
export const RERANK_MODELL = "rerank-v5.0-fast";

/**
 * Preise je Million Eingabe-Tokens, Ticket 158. models.dev führt die beiden Modelle ohne Preis, und cohere.com/pricing
 * nennt keinen. Die Beträge stehen gleich bei Vercel AI Gateway und OpenRouter, gelesen am 16.12.2026. Ändert Cohere
 * den Preis, muss jemand die Konstanten von Hand nachführen, wie bei `JEV_PREIS`. Ticket 143 prüft sie an der Quelle.
 */
export const EMBEDDING_PREIS: Preis = { eingabe: 0.08, ausgabe: 0, cacheGelesen: 0.08, cacheGeschrieben: 0.08, stufen: [] };
export const RERANK_PREIS: Preis = { eingabe: 0.02, ausgabe: 0, cacheGelesen: 0.02, cacheGeschrieben: 0.02, stufen: [] };

/**
 * Länge jedes Embeddings. Embed 5 erlaubt 256 bis 2048, Standard 2048. 1024 halbiert die Rechnung der Suche, und
 * pgvector indexiert den Typ `vector` nur bis 2000 Dimensionen. Startwert ohne Evidenz, die Messung am Testsatz prüft ihn.
 */
export const DIMENSION = 1024;

const COHERE_URL = "https://api.cohere.com";

/** Höchstens so viele Texte pro Aufruf von /v2/embed, laut Referenz von Cohere. */
const TEXTE_PRO_AUFRUF = 96;

/** Wartezeit bei einer Suche. Antwortet Cohere nicht rechtzeitig, sucht die Suche ohne. Startwert ohne Evidenz. */
const WARTEN_SUCHE_MS = 10_000;
/** Wartezeit pro Aufruf beim Einbetten eines Dokuments. */
const WARTEN_EINBETTEN_MS = 60_000;

/** Für wen Cohere rechnet. Jeder Aufruf steht im Verbrauch dieser Person und zählt zu ihrem Kostenlimit (Ticket 158). */
export interface Auftraggeber {
  personId: string;
  sessionId: string | null;
}

/** Embeddings und Reranker, wie die Suche und der Worker sie brauchen. */
export interface Bedeutung {
  /** Ein Embedding je Text, auf Länge 1 gebracht. "dokument" für Seiten, "anfrage" für Suchanfragen. */
  einbetten(texte: string[], art: "dokument" | "anfrage", wer: Auftraggeber): Promise<number[][]>;
  /** Indizes von `texte`, der zur Anfrage passendste zuerst. */
  neuOrdnen(anfrage: string, texte: string[], wer: Auftraggeber): Promise<number[]>;
  /** Name des Embedding-Modells, steht bei jedem Abschnitt. */
  modell: string;
  /**
   * Ob jetzt ein Schlüssel für Cohere eingerichtet ist (Ticket 261). Ohne sucht die Suche nur nach Wortlaut, und der
   * Upload bettet nichts ein. Der Administrator kann ihn jederzeit eintragen oder löschen. Mit `personId` zählt auch
   * der eigene Schlüssel dieser Person (Ticket 332).
   */
  eingerichtet(personId?: string): Promise<boolean>;
}

/**
 * Cohere hat nicht oder mit einem Fehler geantwortet. Auch wenn die Person ihr Kostenlimit der Woche erreicht hat und
 * darum kein Aufruf an Cohere ging: Wie bei einem Ausfall sucht die Suche nach Wortlaut, und ein Dokument bleibt ohne
 * Abschnitte, bis `embeddingsNachholen` es einbettet.
 */
export class CohereFehler extends Error {}

/** Abgerechnete Tokens, gelesen getrennt von der eigentlichen Antwort. Fehlen sie, bleiben Tokens und Kosten leer. */
const verbrauchSchema = z.object({
  meta: z
    .object({ billed_units: z.object({ input_tokens: z.number().nullish().catch(null) }).nullish().catch(null) })
    .nullish()
    .catch(null),
});

const embedAntwort = z.object({ embeddings: z.object({ float: z.array(z.array(z.number())) }) });
const rerankAntwort = z.object({ results: z.array(z.object({ index: z.number().int().nonnegative() })) });

/** Bringt einen Vektor auf Länge 1. Dann ist das Skalarprodukt zweier Vektoren ihre Kosinus-Ähnlichkeit. */
function normiert(v: number[]): number[] {
  const laenge = Math.hypot(...v);
  return laenge === 0 ? v : v.map((x) => x / laenge);
}

/**
 * Embeddings und Reranker über die API von Cohere. `fetch` ersetzen Tests durch eine Attrappe. Mit `kostenlimit` geht
 * kein Aufruf an Cohere, wenn die Person ihr Limit erreicht hat. `protokoll` schreibt jeden beantworteten Aufruf in
 * `tokenverbrauch`, als Anbieter "cohere". Über den Schlüssel von turned im Modus "turned", er zählt zum Kostenlimit.
 * Seit Ticket 332 (entschieden am 21.12.2026 vom Gründer) kann die Person einen eigenen Cohere-Schlüssel speichern:
 * Dann laufen ihre Aufrufe darüber, im Modus "eigenerSchluessel" und ohne Kostenlimit, wie bei Jev und Deepgram.
 */
export function cohereErstellen({
  schluessel,
  eigenerSchluessel,
  fetch: holen = fetch,
  protokoll,
  kostenlimit,
  jetzt = () => new Date(),
}: {
  /** Der Schlüssel von turned, fest oder bei jedem Aufruf neu gelesen (Ticket 261). null: keiner eingerichtet. */
  schluessel: string | (() => Promise<string | null>);
  /**
   * Ticket 332: der eigene Cohere-Schlüssel der Person oder null. Wirft, wenn einer gespeichert, aber nicht lesbar ist:
   * Dann läuft der Aufruf nicht still über turned.
   */
  eigenerSchluessel?: (personId: string) => Promise<string | null>;
  fetch?: typeof fetch;
  protokoll?: Verbrauchsprotokoll;
  kostenlimit?: Kostenlimit;
  jetzt?: () => Date;
}): Bedeutung {
  const schluesselJetzt = typeof schluessel === "string" ? () => Promise.resolve(schluessel) : schluessel;
  const abrechnung = abrechnungErstellen({ protokoll, kostenlimit, jetzt });
  async function senden(
    pfad: string,
    koerper: { model: string } & Record<string, unknown>,
    wartenMs: number,
    wer: Auftraggeber,
    zweck: "einbetten" | "suche",
    preis: Preis,
  ): Promise<unknown> {
    const eigener = eigenerSchluessel
      ? await eigenerSchluessel(wer.personId).catch((fehler: unknown) => {
          throw new CohereFehler(`Cohere ${pfad}: eigener Schlüssel nicht lesbar: ${fehler instanceof Error ? fehler.message : String(fehler)}`);
        })
      : null;
    try {
      return await abrechnung.aufrufen(
        { personId: wer.personId, eigen: eigener !== null },
        async (): Promise<unknown> => {
          const zugang = eigener ?? (await schluesselJetzt());
          if (zugang === null) throw new CohereFehler(`Cohere ${pfad}: kein Schlüssel eingerichtet`);
          let antwort: Response;
          try {
            antwort = await holen(`${COHERE_URL}${pfad}`, {
              method: "POST",
              headers: { authorization: `Bearer ${zugang}`, "content-type": "application/json", accept: "application/json" },
              body: JSON.stringify(koerper),
              signal: AbortSignal.timeout(wartenMs),
            });
          } catch (fehler) {
            throw new CohereFehler(`Cohere ${pfad} nicht erreichbar: ${schluesselSchwaerzen(fehler instanceof Error ? fehler.message : String(fehler), zugang)}`);
          }
          if (!antwort.ok) {
            throw new CohereFehler(`Cohere ${pfad} antwortete ${String(antwort.status)}: ${schluesselSchwaerzen(await antwort.text(), zugang).slice(0, 300)}`);
          }
          return antwort.json();
        },
        (roh) => {
          const eingabeTokens = verbrauchSchema.parse(roh).meta?.billed_units?.input_tokens ?? null;
          const tokens = { eingabeTokens, cacheGelesenTokens: null, cacheGeschriebenTokens: null, ausgabeTokens: null };
          return { anbieter: "cohere", modell: koerper.model, zweck, sessionId: wer.sessionId, ...tokens, kostenDollar: eingabeTokens === null ? null : kostenBerechnen(tokens, preis) };
        },
      );
    } catch (fehler) {
      if (fehler instanceof KostenlimitErreicht) throw new CohereFehler(`Cohere ${pfad}: Kostenlimit der Woche erreicht`);
      throw fehler;
    }
  }

  return {
    modell: EMBEDDING_MODELL,
    eingerichtet: async (personId) => {
      if ((await schluesselJetzt()) !== null) return true;
      if (personId === undefined || !eigenerSchluessel) return false;
      // Ein nicht lesbarer eigener Schlüssel zählt mit: Der Aufruf scheitert dann laut, statt still nach Wortlaut zu suchen.
      return (await eigenerSchluessel(personId).catch(() => "")) !== null;
    },
    async einbetten(texte, art, wer) {
      const ergebnis: number[][] = [];
      for (let i = 0; i < texte.length; i += TEXTE_PRO_AUFRUF) {
        const teil = texte.slice(i, i + TEXTE_PRO_AUFRUF);
        const roh = await senden(
          "/v2/embed",
          {
            model: EMBEDDING_MODELL,
            input_type: art === "dokument" ? "search_document" : "search_query",
            texts: teil,
            embedding_types: ["float"],
            output_dimension: DIMENSION,
          },
          art === "dokument" ? WARTEN_EINBETTEN_MS : WARTEN_SUCHE_MS,
          wer,
          art === "dokument" ? "einbetten" : "suche",
          EMBEDDING_PREIS,
        );
        const geprueft = embedAntwort.safeParse(roh);
        if (!geprueft.success || geprueft.data.embeddings.float.length !== teil.length) {
          throw new CohereFehler("Cohere /v2/embed: Antwort ohne ein Embedding je Text");
        }
        ergebnis.push(...geprueft.data.embeddings.float.map(normiert));
      }
      return ergebnis;
    },
    async neuOrdnen(anfrage, texte, wer) {
      if (texte.length === 0) return [];
      const roh = await senden(
        "/v2/rerank",
        { model: RERANK_MODELL, query: anfrage, documents: texte },
        WARTEN_SUCHE_MS,
        wer,
        "suche",
        RERANK_PREIS,
      );
      const geprueft = rerankAntwort.safeParse(roh);
      if (!geprueft.success) throw new CohereFehler("Cohere /v2/rerank: Antwort ohne Rangfolge");
      const indizes = geprueft.data.results.map((r) => r.index).filter((i) => i < texte.length);
      // Fehlt ein Text in der Antwort, kommt er in alter Reihenfolge ans Ende.
      return [...new Set([...indizes, ...texte.map((_, i) => i)])];
    },
  };
}

/**
 * Der Prüfaufruf beim Eintragen des Cohere-Schlüssels (Ticket 261): bettet einen festen Satz ein, keine Daten über
 * Personen. Er prüft genau das Recht, das die Suche braucht, und steht nicht in `tokenverbrauch`. Wirft mit dem Grund,
 * wenn Cohere den Schlüssel ablehnt.
 */
export async function coherePruefen(schluessel: string, holen: typeof fetch = fetch): Promise<void> {
  let antwort: Response;
  try {
    antwort = await holen(`${COHERE_URL}/v2/embed`, {
      method: "POST",
      headers: { authorization: `Bearer ${schluessel}`, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        model: EMBEDDING_MODELL,
        input_type: "search_query",
        texts: ["Prüfaufruf von turned."],
        embedding_types: ["float"],
        output_dimension: DIMENSION,
      }),
      signal: AbortSignal.timeout(WARTEN_SUCHE_MS),
    });
  } catch (fehler) {
    throw new CohereFehler(`Cohere nicht erreichbar: ${schluesselSchwaerzen(fehler instanceof Error ? fehler.message : String(fehler), schluessel)}`);
  }
  if (!antwort.ok) {
    throw new CohereFehler(`Cohere antwortete mit HTTP ${String(antwort.status)}: ${schluesselSchwaerzen(await antwort.text(), schluessel).slice(0, 300)}`);
  }
}

/** Der Text, den Embedding und Reranker von einer Seite sehen: ihr Text, dazu die Bildbeschreibung, wenn es eine gibt. */
export function abschnittText(text: string, beschreibung: string | null | undefined): string {
  return [text.trim(), beschreibung?.trim() ? `Bild: ${beschreibung.trim()}` : ""].filter(Boolean).join("\n\n");
}

/**
 * Bettet jede Seite eines Dokuments ein und ersetzt seine Abschnitte. Ein Abschnitt ist zum Start eine ganze Seite.
 * Läuft unter Row-Level Security als die Person. Wirft `CohereFehler`, wenn Cohere ausfällt: Dann bleibt das Dokument
 * ohne Abschnitte, und die Suche zeigt "wird vorbereitet", bis `embeddingsNachholen` es nachholt.
 */
export async function dokumentEinbetten(db: Datenbank, bedeutung: Bedeutung, { dokumentId, personId }: EinleseAuftrag): Promise<void> {
  const seiten = await alsPerson(db, personId, (tx) =>
    tx
      .select({ nr: seite.nr, text: seite.text, beschreibung: bildbeschreibung.text })
      .from(seite)
      .leftJoin(bildbeschreibung, and(eq(bildbeschreibung.dokumentId, seite.dokumentId), eq(bildbeschreibung.nr, seite.nr)))
      .where(eq(seite.dokumentId, dokumentId))
      .orderBy(seite.nr),
  );
  const texte = seiten.map((s) => abschnittText(s.text, s.beschreibung));
  const mitText = texte.flatMap((t, i) => (t === "" ? [] : [i]));
  const vektoren = await bedeutung.einbetten(
    mitText.map((i) => texte[i] ?? ""),
    "dokument",
    { personId, sessionId: null },
  );
  const embeddingJeSeite = new Map(mitText.map((i, k) => [i, vektoren[k] ?? null]));
  await alsPerson(db, personId, async (tx) => {
    await tx.delete(abschnitt).where(eq(abschnitt.dokumentId, dokumentId));
    const zeilen = seiten.map((s, i) => ({
      personId,
      dokumentId,
      nr: s.nr,
      von: 0,
      bis: s.text.length,
      embedding: embeddingJeSeite.get(i) ?? null,
      modell: bedeutung.modell,
    }));
    for (let i = 0; i < zeilen.length; i += 200) await tx.insert(abschnitt).values(zeilen.slice(i, i + 200));
  });
}

/**
 * Bettet jedes eingelesene Dokument ohne Abschnitte ein, über alle Personen. Für Dokumente von vor Ticket 30 und für
 * solche, bei denen Cohere beim Upload ausfiel. Die Liste liest sie als Superuser über `verwaltungUrl`, eingebettet wird
 * unter Row-Level Security als die Person. Ein Fehler bei einem Dokument hält die anderen nicht auf.
 * Gibt die Zahl der eingebetteten und der noch offenen Dokumente zurück. Mit `nurZaehlen` bettet sie nichts ein.
 */
export async function embeddingsNachholen(
  { db, bedeutung, verwaltungUrl }: { db: Datenbank; bedeutung: Bedeutung | null; verwaltungUrl: string },
  { nurZaehlen = false, beiJedem }: { nurZaehlen?: boolean; beiJedem?: () => void } = {},
): Promise<{ eingebettet: number; offen: number }> {
  const verwaltung = new pg.Client({ connectionString: verwaltungUrl });
  await verwaltung.connect();
  let auftraege: EinleseAuftrag[];
  try {
    const { rows } = await verwaltung.query<EinleseAuftrag>(
      `SELECT d.id AS "dokumentId", d.person_id AS "personId" FROM dokument d
       WHERE d.status = 'bereit' AND NOT EXISTS (SELECT 1 FROM abschnitt a WHERE a.dokument_id = d.id)
       ORDER BY d.hochgeladen_am`,
    );
    auftraege = rows;
  } finally {
    await verwaltung.end();
  }
  if (nurZaehlen || bedeutung === null) return { eingebettet: 0, offen: auftraege.length };
  let eingebettet = 0;
  for (const auftrag of auftraege) {
    try {
      await dokumentEinbetten(db, bedeutung, auftrag);
      eingebettet++;
      beiJedem?.();
    } catch (fehler) {
      console.error(`Dokument ${auftrag.dokumentId} nicht eingebettet:`, fehler instanceof Error ? fehler.message : fehler);
    }
  }
  return { eingebettet, offen: auftraege.length - eingebettet };
}

