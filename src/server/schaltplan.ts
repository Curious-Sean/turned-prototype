import { createRequire } from "node:module";
import { dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import { schaltplanAnfrageSchema, type Fehler, type Schaltplan } from "../shared/schemas";
import { eingesperrtAusfuehren } from "./eingesperrt";
import { eingabeLesen, type Angemeldet } from "./http";

// Ticket 560: zeichnet Schaltpläne aus CircuiTikZ mit dem Paket node-tikzjax, in einem eigenen Prozess. Der Browser lädt
// das Paket nicht. Alle Zahlen hier sind Startwerte ohne Evidenz.

/** Ein Schaltplan dauert unter Last rund 5 Sekunden. */
const ZEITLIMIT_MS = 20_000;
const SPEICHER_MB = 256;
/** Eine Schrift ist rund 30 KB gross, das SVG eines Schaltplans wenige KB. */
const SVG_MAX_BYTES = 2_000_000;
/** Jeder Prozess braucht rund 400 MB Arbeitsspeicher. */
const GLEICHZEITIG_MAX = 2;
const WARTEND_MAX = 50;
const GEMERKT_MAX = 300;
/** Ein Fehlschlag kann an der Last liegen, darum gilt er nur eine Weile. */
const FEHLSCHLAG_GILT_MS = 10 * 60_000;

// In der Windows-App (Ticket 585) liegt der Server als JavaScript, das Programm also auch.
const PROGRAMM = fileURLToPath(new URL(`./schaltplan-programm${extname(import.meta.url)}`, import.meta.url));

/** Das SVG zum Quelltext. Wirft bei fehlerhaftem Quelltext und am Zeitlimit. */
export function schaltplanZeichnen(quelltext: string, zeitlimitMs = ZEITLIMIT_MS): Promise<string> {
  const pakete = dirname(dirname(createRequire(import.meta.url).resolve("node-tikzjax/package.json")));
  return eingesperrtAusfuehren({ skript: PROGRAMM, eingabe: quelltext, leseordner: [pakete], zeitlimitMs, speicherMb: SPEICHER_MB, ausgabeMaxBytes: SVG_MAX_BYTES });
}

/**
 * Zeichnet der Reihe nach, höchstens `GLEICHZEITIG_MAX` zugleich, und merkt sich die letzten Ergebnisse bis zum Neustart
 * des Servers. null: Der Quelltext ergibt keinen Schaltplan oder zu viele warten.
 */
export function schaltplanzeichnerErstellen(zeichnen: (quelltext: string) => Promise<string> = schaltplanZeichnen) {
  const gemerkt = new Map<string, Promise<string | null>>();
  const wartend: (() => void)[] = [];
  let laufend = 0;

  async function anDerReihe(quelltext: string): Promise<string | null> {
    if (laufend >= GLEICHZEITIG_MAX) await new Promise<void>((weiter) => wartend.push(weiter));
    else laufend++;
    try {
      return await zeichnen(quelltext);
    } catch {
      setTimeout(() => gemerkt.delete(quelltext), FEHLSCHLAG_GILT_MS).unref();
      return null;
    } finally {
      // Der Platz geht an den Nächsten in der Reihe über.
      const naechster = wartend.shift();
      if (naechster) naechster();
      else laufend--;
    }
  }

  return (quelltext: string): Promise<string | null> => {
    const bekannt = gemerkt.get(quelltext);
    if (bekannt) return bekannt;
    if (wartend.length >= WARTEND_MAX) return Promise.resolve(null);
    const neu = anDerReihe(quelltext);
    gemerkt.set(quelltext, neu);
    const [aeltester] = gemerkt.keys();
    if (gemerkt.size > GEMERKT_MAX && aeltester !== undefined) gemerkt.delete(aeltester);
    return neu;
  };
}

export function schaltplanRouten() {
  const zeichner = schaltplanzeichnerErstellen();
  return new Hono<Angemeldet>().post("/schaltplan", async (c) => {
    const { quelltext } = await eingabeLesen(c, schaltplanAnfrageSchema);
    const svg = await zeichner(quelltext);
    if (svg === null) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 422);
    return c.json<Schaltplan>({ svg });
  });
}
