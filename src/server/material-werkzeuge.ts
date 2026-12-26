import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import type { Bedeutung } from "./bedeutung";
import { seitenLesenIn } from "./dokumente/seiten";
import { ZEICHEN_PRO_AUFRUF, type Werkzeuge } from "./gateway";
import { suchen } from "./suche";
import { gelesenAlsText, seiteAlsText, suchtrefferAlsText, type Materialtreffer } from "./materialtext";
import { trefferZeilen } from "../shared/seitentext";
import type { Dokumentart } from "../shared/schemas";

// "Suche" und "Seiten lesen" über Material der Person, Ticket 14 und Ticket 55 (ADR 0004, Ergänzung vom 09.12.2026).
// Turny nutzt sie im Schritt einer Session und beim Vorschlag der Lernziele, jeweils über `ZEICHEN_GANZ` Zeichen.

/** Ein Dokument, in dem die Werkzeuge suchen und lesen, mit seinem Kürzel wie D1. */
export interface WerkzeugDokument {
  kurz: string;
  id: string;
  art: Dokumentart;
}

/** Was die Werkzeuge nach jedem Ergebnis tun lassen, in derselben Transaktion als die Person. */
export interface WerkzeugFolgen {
  /** Wo die Dokumente liegen, für die Meldung bei einem unbekannten Kürzel, etwa "in dieser Session". */
  wo: string;
  /** Hält ein Ergebnis fest, etwa als Nachricht im Verlauf. Rolle `suchtreffer` oder `material`. */
  ablegen?: (tx: AppDb, rolle: "suchtreffer" | "material", text: string) => Promise<unknown>;
  /** Die Session, für die Turny sucht. Steht beim Verbrauch der Suche nach Bedeutung (Ticket 158). */
  sessionId?: string;
  /** Meldet die Seiten, die "Seiten lesen" zurückgab. */
  gelesen?: (dokument: WerkzeugDokument, nummern: number[]) => void;
}

/** So viele Seiten lädt ein Aufruf höchstens, bevor das Zeichenbudget schneidet. */
const MAX_SEITEN_GELADEN = 100;

/** Wie viele der Seiten mit diesen Längen in das Zeichenbudget passen, mindestens eine, solange es eine gibt. */
export function seitenImBudget(laengen: number[]) {
  let summe = 0;
  let anzahl = 0;
  for (const l of laengen) {
    if (anzahl > 0 && summe + l > ZEICHEN_PRO_AUFRUF) break;
    summe += l;
    anzahl++;
  }
  return anzahl;
}

/** Führt "Suche" und "Seiten lesen" in `dokumente` aus, unter Row-Level Security als die Person. */
export function materialWerkzeuge(
  db: Datenbank,
  personId: string,
  dokumente: WerkzeugDokument[],
  bedeutung: Bedeutung | null,
  folgen: WerkzeugFolgen,
): Werkzeuge {
  const ablegen = folgen.ablegen ?? (() => Promise.resolve());
  return {
    suche: (anfrage) =>
      alsPerson(db, personId, async (tx) => {
        const sinn = bedeutung && { bedeutung, wer: { personId, sessionId: folgen.sessionId ?? null } };
        const treffer = await suchen(tx, anfrage, { dokumentIds: dokumente.map((d) => d.id) }, sinn);
        // Ticket 410: Ein Treffer in einem PDF oder Text nennt seine Zeilen, nummeriert wie bei "Seiten lesen", und gilt als gelesen.
        const mitZeilen = treffer.filter((t) => t.fundort === "inhalt" && dokumente.find((d) => d.id === t.dokumentId)?.art !== "transkript");
        const seitenTexte = new Map<string, string>();
        for (const dokumentId of new Set(mitZeilen.map((t) => t.dokumentId))) {
          const nummern = mitZeilen.filter((t) => t.dokumentId === dokumentId).map((t) => t.seite);
          for (const s of await seitenLesenIn(tx, dokumentId, nummern)) seitenTexte.set(`${dokumentId}:${String(s.nr)}`, s.text);
        }
        const gefunden = treffer.map((t): Materialtreffer => {
          const kurz = dokumente.find((x) => x.id === t.dokumentId)?.kurz ?? "";
          const seitenText = mitZeilen.includes(t) ? seitenTexte.get(`${t.dokumentId}:${String(t.seite)}`) : undefined;
          if (seitenText === undefined) {
            return { kurz, seite: t.seite, zeilen: null, text: `${t.ausschnitt.vor}${t.ausschnitt.treffer}${t.ausschnitt.nach}` };
          }
          return { kurz, seite: t.seite, ...trefferZeilen(seitenText, t.von, t.bis) };
        });
        for (const d of dokumente) {
          const nummern = mitZeilen.filter((t) => t.dokumentId === d.id).map((t) => t.seite);
          if (nummern.length > 0) folgen.gelesen?.(d, nummern);
        }
        const text = suchtrefferAlsText(anfrage, gefunden);
        await ablegen(tx, "suchtreffer", text);
        return { text, schritt: { art: "suche", anfrage, treffer: treffer.length } };
      }),
    seitenLesen: ({ dokument: kurz, von, bis }) =>
      alsPerson(db, personId, async (tx) => {
        const d = dokumente.find((x) => x.kurz === kurz.trim().toUpperCase());
        if (!d) {
          const kuerzel = dokumente.map((x) => x.kurz).join(", ");
          throw new Error(`Kein Dokument ${kurz} ${folgen.wo}. Die Kürzel sind ${kuerzel}.`);
        }
        if (bis < von) throw new Error(`"bis" (${String(bis)}) liegt vor "von" (${String(von)}).`);
        // Mehr als MAX_SEITEN_GELADEN Seiten passen nie in das Budget, so bleibt der Aufruf klein.
        const geladen = Math.min(bis, von + MAX_SEITEN_GELADEN - 1);
        const alle = await seitenLesenIn(
          tx,
          d.id,
          Array.from({ length: geladen - von + 1 }, (_, i) => von + i),
        );
        if (alle.length === 0) throw new Error(`${d.kurz} hat keine Seite ${String(von)}.`);
        const texte = alle.map((s) => seiteAlsText(d, { ...s, bild: s.bildbeschreibung?.text ?? null }));
        const anzahl = seitenImBudget(texte.map((t) => t.length));
        const seiten = alle.slice(0, anzahl);
        const naechste = alle[anzahl]?.nr ?? (anzahl === alle.length && geladen < bis ? geladen + 1 : null);
        const hinweis =
          naechste !== null && naechste <= bis
            ? `(Höchstens ${String(ZEICHEN_PRO_AUFRUF)} Zeichen pro Aufruf. Weiter ab S. ${String(naechste)}.)`
            : undefined;
        const gelesen = { kurz: d.kurz, von, bis: seiten.at(-1)?.nr ?? von };
        const text = gelesenAlsText(gelesen, texte.slice(0, anzahl), hinweis);
        await ablegen(tx, "material", text);
        folgen.gelesen?.(
          d,
          seiten.map((s) => s.nr),
        );
        return { text, schritt: { art: "seiten", dokument: d.kurz, von, bis: gelesen.bis } };
      }),
  };
}
