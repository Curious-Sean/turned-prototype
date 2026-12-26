import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Spielt aufgezeichnete Antworten der Messages-API ab, statt die echte API zu rufen.
// Tests und die RLS-Prüfung geben `wiedergabe(...).fetch` dem Anthropic-SDK, siehe 01-architektur.md,
// "Ein wackelnder Test ist ein kaputter Test".

const ORDNER = fileURLToPath(new URL("../test/aufnahmen/", import.meta.url));

/** Eine Aufnahme im SSE-Format der API, aus `test/aufnahmen/`. */
export interface Aufnahme {
  datei: string;
  /** Hält den Stream nach so vielen Ereignissen an, bis `weiter` erfüllt ist. */
  halt?: { nachEreignissen: number; weiter: Promise<unknown> };
  /** Ersetzt vor dem Abspielen jedes Vorkommen von `von` durch `durch`, etwa andere Eigenschaften einer Frage (Ticket 18). */
  ersetzen?: { von: string; durch: string };
  /**
   * Antwortet mit diesem HTTP-Status statt 200 und gibt die Datei als JSON-Fehler zurück, nicht als SSE (Ticket 34:
   * die Meldung "Kontext zu lang" je Anbieter).
   */
  status?: number;
}

export interface Wiedergabe {
  fetch: (eingabe: string | URL | Request, init?: RequestInit) => Promise<Response>;
  /** Body jeder Anfrage an die API, in der Reihenfolge der Anfragen. */
  anfragen: unknown[];
  /** Body jeder Anfrage, so wie er über die Leitung ginge, Byte für Byte. */
  roh: string[];
  /** Kopfzeilen jeder Anfrage, etwa der Schlüssel des Anbieters (Ticket 51). */
  kopfzeilen: Headers[];
  /** Ticket 379: das Abbruchsignal jeder Anfrage, in der Reihenfolge der Anfragen. Ohne Signal `undefined`. */
  signale: (AbortSignal | undefined)[];
}

/** Beantwortet die n-te Anfrage mit der n-ten Aufnahme. Eine Anfrage zu viel scheitert. */
export function wiedergabe(aufnahmen: (string | Aufnahme)[]): Wiedergabe {
  const anfragen: unknown[] = [];
  const roh: string[] = [];
  const kopfzeilen: Headers[] = [];
  const signale: (AbortSignal | undefined)[] = [];
  const offen = aufnahmen.map((a) => (typeof a === "string" ? { datei: a } : a));
  return {
    anfragen,
    roh,
    kopfzeilen,
    signale,
    fetch: (_eingabe, init) => {
      signale.push(init?.signal ?? undefined);
      kopfzeilen.push(new Headers(init?.headers));
      const body = typeof init?.body === "string" ? init.body : "null";
      roh.push(body);
      anfragen.push(JSON.parse(body));
      const aufnahme = offen.shift();
      if (!aufnahme) return Promise.reject(new Error(`Keine Aufnahme für Anfrage ${String(anfragen.length)}`));
      if (aufnahme.status !== undefined && aufnahme.status !== 200) {
        const fehler = readFileSync(ORDNER + aufnahme.datei, "utf8");
        return Promise.resolve(new Response(fehler, { status: aufnahme.status, headers: { "content-type": "application/json" } }));
      }
      return Promise.resolve(
        new Response(ereignisStrom(aufnahme, init?.signal ?? undefined), { status: 200, headers: { "content-type": "text/event-stream" } }),
      );
    },
  };
}

function ereignisStrom(aufnahme: Aufnahme, signal?: AbortSignal): ReadableStream<Uint8Array> {
  const text = readFileSync(ORDNER + aufnahme.datei, "utf8");
  const ereignisse = (aufnahme.ersetzen ? text.replaceAll(aufnahme.ersetzen.von, aufnahme.ersetzen.durch) : text)
    .split(/\n\n+/)
    .filter((e) => e.trim() !== "")
    .map((e) => new TextEncoder().encode(`${e}\n\n`));
  return new ReadableStream({
    async start(steuerung) {
      // Ticket 379: Wie bei der echten API endet der Strom mit einem Abbruchfehler, sobald die Anfrage abgebrochen wird.
      const abgebrochen = new Promise<"abbruch">((aufloesen) => {
        if (signal?.aborted) aufloesen("abbruch");
        signal?.addEventListener("abort", () => {
          aufloesen("abbruch");
        });
      });
      for (const [i, ereignis] of ereignisse.entries()) {
        if (aufnahme.halt && i === aufnahme.halt.nachEreignissen) {
          if ((await Promise.race([aufnahme.halt.weiter, abgebrochen])) === "abbruch") break;
        }
        if (signal?.aborted) break;
        steuerung.enqueue(ereignis);
      }
      if (signal?.aborted) steuerung.error(new DOMException("This operation was aborted", "AbortError"));
      else steuerung.close();
    },
  });
}
