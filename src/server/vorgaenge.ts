import { Hono, type MiddlewareHandler } from "hono";
import type { Angemeldet } from "./http";
import type { Fehler, Vorgangsliste, Vorgangsstand } from "../shared/schemas";

/**
 * Ticket 650, gewünscht am 29.12.2026 vom Gründer: Wer ein Fenster schliesst, während Turny Karten, Lernziele oder einen
 * Plan erstellt, bricht nichts ab. Der Server merkt sich je Person und Weg den laufenden Vorgang. Eine zweite gleiche
 * Anfrage nach Karten oder Plan wartet auf ihn, statt das Modell ein zweites Mal zu bezahlen. Bricht die Verbindung ab, etwa weil die Seite neu
 * lädt, hebt er das Ergebnis auf, bis es abgeholt ist. Alles liegt im Arbeitsspeicher, ein Neustart beendet es wie bisher.
 * Ticket 681: Einen Vorschlag für Lernziele kann die Person abbrechen, das beendet auch den Aufruf beim Modell.
 * Ticket 708: Ebenso die Suche nach externer Evidenz.
 */

/** Die POST-Wege mit langem Modellaufruf, relativ zu /api. */
export const LANGE_WEGE = ["/themen/:id/karten", "/themen/:id/lernziele/vorschlag", "/lernziele/vorschlag", "/sessions/:id/plan", "/evidenz/suche"];

/** Diese Wege achten auf `abbruch`. Karten und Plan speichern selbst, sie laufen immer zu Ende. */
const abbrechbar = (weg: string) => weg.endsWith("/lernziele/vorschlag") || weg.endsWith("/evidenz/suche");

/** So lange liegt ein nicht abgeholtes Ergebnis bereit. */
const AUFBEWAHREN_MS = 30 * 60_000;

interface Antwort {
  status: number;
  text: string;
  typ: string;
}
type Eintrag = { art: "laeuft"; antwort: Promise<Antwort>; abgeholt: boolean; abbruch: AbortController } | { art: "fertig"; antwort: Antwort; bis: number };

export function vorgaenge(jetzt: () => number = Date.now) {
  const liste = new Map<string, Eintrag>();
  const schluessel = (personId: string, weg: string) => `${personId} ${weg}`;
  const aufraeumen = () => {
    for (const [k, e] of liste) if (e.art === "fertig" && e.bis < jetzt()) liste.delete(k);
  };
  const alsResponse = (a: Antwort) => new Response(a.text, { status: a.status, headers: { "content-type": a.typ } });

  /** Für die Wege aus LANGE_WEGE, nur POST. */
  const imHintergrund: MiddlewareHandler<Angemeldet> = async (c, next) => {
    if (c.req.method !== "POST") {
      await next();
      return;
    }
    aufraeumen();
    const k = schluessel(c.var.personId, c.req.path.replace(/^\/api/, ""));
    const vorhanden = liste.get(k);
    // Ein neuer Vorschlag für Lernziele ersetzt den alten: Inzwischen kann Material dazu- oder weggekommen sein.
    if (vorhanden?.art === "laeuft" && !abbrechbar(k)) {
      vorhanden.abgeholt = true;
      return alsResponse(await vorhanden.antwort);
    }
    const abbruch = new AbortController();
    c.set("abbruch", abbruch.signal);
    const antwort = (async (): Promise<Antwort> => {
      await next();
      const res = c.res;
      return { status: res.status, text: await res.clone().text(), typ: res.headers.get("content-type") ?? "application/json" };
    })();
    const eintrag: Eintrag = { art: "laeuft", antwort, abgeholt: false, abbruch };
    liste.set(k, eintrag);
    try {
      const fertig = await antwort;
      // Ohne Abbruch hat das Fenster die Antwort bekommen. Sonst liegt sie bereit.
      if (liste.get(k) !== eintrag) return undefined;
      if (c.req.raw.signal.aborted && !eintrag.abgeholt) liste.set(k, { art: "fertig", antwort: fertig, bis: jetzt() + AUFBEWAHREN_MS });
      else liste.delete(k);
    } catch (fehler) {
      if (liste.get(k) === eintrag) liste.delete(k);
      throw fehler;
    }
    return undefined;
  };

  const routen = new Hono<Angemeldet>();
  // Der Stand eines Weges. Ein fertiges Ergebnis gibt es genau einmal.
  routen.get("/vorgaenge", (c) => {
    aufraeumen();
    const weg = c.req.query("weg");
    if (weg === undefined) {
      const anfang = schluessel(c.var.personId, "");
      return c.json<Vorgangsliste>(
        [...liste].flatMap(([k, e]) =>
          k.startsWith(anfang) ? [{ weg: k.slice(anfang.length), stand: e.art === "laeuft" ? e.art : e.antwort.status < 400 ? "fertig" : "fehler" }] : [],
        ),
      );
    }
    const k = schluessel(c.var.personId, weg);
    const e = liste.get(k);
    if (!e) return c.json<Vorgangsstand>({ art: "keiner" });
    if (e.art === "laeuft") return c.json<Vorgangsstand>({ art: "laeuft" });
    liste.delete(k);
    return c.json<Vorgangsstand>({ art: "fertig", status: e.antwort.status, antwort: JSON.parse(e.antwort.text) as unknown });
  });

  // Bricht einen laufenden Vorschlag ab oder vergisst ein fertiges Ergebnis.
  routen.delete("/vorgaenge", (c) => {
    const weg = c.req.query("weg") ?? "";
    const k = schluessel(c.var.personId, weg);
    const e = liste.get(k);
    if (e?.art === "laeuft") {
      if (!abbrechbar(weg)) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 409);
      e.abbruch.abort();
    }
    liste.delete(k);
    return c.body(null, 204);
  });

  return { imHintergrund, routen };
}
