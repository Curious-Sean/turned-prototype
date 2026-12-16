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
}

/** Beantwortet die n-te Anfrage mit der n-ten Aufnahme. Eine Anfrage zu viel scheitert. */
export function wiedergabe(aufnahmen: (string | Aufnahme)[]): Wiedergabe {
  const anfragen: unknown[] = [];
  const roh: string[] = [];
  const kopfzeilen: Headers[] = [];
  const offen = aufnahmen.map((a) => (typeof a === "string" ? { datei: a } : a));
  return {
    anfragen,
    roh,
    kopfzeilen,
    fetch: (_eingabe, init) => {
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
        new Response(ereignisStrom(aufnahme), { status: 200, headers: { "content-type": "text/event-stream" } }),
      );
    },
  };
}

function ereignisStrom(aufnahme: Aufnahme): ReadableStream<Uint8Array> {
  const text = readFileSync(ORDNER + aufnahme.datei, "utf8");
  const ereignisse = (aufnahme.ersetzen ? text.replaceAll(aufnahme.ersetzen.von, aufnahme.ersetzen.durch) : text)
    .split(/\n\n+/)
    .filter((e) => e.trim() !== "")
    .map((e) => new TextEncoder().encode(`${e}\n\n`));
  return new ReadableStream({
    async start(steuerung) {
      for (const [i, ereignis] of ereignisse.entries()) {
        if (aufnahme.halt && i === aufnahme.halt.nachEreignissen) await aufnahme.halt.weiter;
        steuerung.enqueue(ereignis);
      }
      steuerung.close();
    },
  });
}
