import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import type { Bedeutung } from "./bedeutung";
import { seitenLesenIn } from "./dokumente/seiten";
import { SEITEN_PRO_AUFRUF, type Werkzeuge } from "./gateway";
import { suchen } from "./suche";
import { zeilenNummerieren } from "../shared/seitentext";
import type { Dokumentart } from "../shared/schemas";

// "Suche" und "Seiten lesen" über Material der Person, Ticket 14 und Ticket 55 (ADR 0004, Ergänzung vom 09.12.2026).
// Turny nutzt sie im Schritt einer Session und beim Vorschlag der Lernziele, jeweils über 30 Seiten.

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

/**
 * Eine Seite hinter ihrer Marke wie [D1 S. 3], die Bildbeschreibung dahinter. PDF und Text mit nummerierten Zeilen
 * (Ticket 132), Transkripte mit jeder Zeitmarke an ihrer Stelle im Text, denn dort belegt Turny mit der Zeitmarke.
 */
export function seiteAlsText(
  d: { kurz: string; art: Dokumentart },
  s: { nr: number; text: string; zeitmarken: { zeitmarke: string; stelle: number }[]; bild: string | null },
) {
  const { kurz } = d;
  let text = d.art === "transkript" ? s.text : zeilenNummerieren(s.text);
  for (const z of d.art === "transkript" ? [...s.zeitmarken].reverse() : []) {
    text = `${text.slice(0, z.stelle)}[${kurz} ${z.zeitmarke}] ${text.slice(z.stelle)}`;
  }
  const bild = s.bild === null ? "" : `\nBildbeschreibung: ${s.bild}`;
  return `[${kurz} S. ${String(s.nr)}]\n${text}${bild}`;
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
        const zeilen = treffer.map((t) => {
          const kurz = dokumente.find((d) => d.id === t.dokumentId)?.kurz ?? "";
          return `[${kurz} S. ${String(t.seite)}] ${t.ausschnitt.vor}${t.ausschnitt.treffer}${t.ausschnitt.nach}`;
        });
        const text =
          zeilen.length === 0 ? `Suche nach „${anfrage}“: keine Treffer.` : [`Suche nach „${anfrage}“:`, ...zeilen].join("\n");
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
        const letzte = Math.min(bis, von + SEITEN_PRO_AUFRUF - 1);
        if (letzte < von) throw new Error(`"bis" (${String(bis)}) liegt vor "von" (${String(von)}).`);
        const nummern = Array.from({ length: letzte - von + 1 }, (_, i) => von + i);
        const seiten = await seitenLesenIn(tx, d.id, nummern);
        if (seiten.length === 0) throw new Error(`${d.kurz} hat keine Seite ${String(von)}.`);
        const teile = [
          `Gelesen: ${d.kurz} S. ${String(von)} bis ${String(seiten.at(-1)?.nr ?? von)}`,
          ...seiten.map((s) => seiteAlsText(d, { ...s, bild: s.bildbeschreibung?.text ?? null })),
        ];
        if (letzte < bis) teile.push(`(Höchstens ${String(SEITEN_PRO_AUFRUF)} Seiten pro Aufruf. Weiter ab S. ${String(letzte + 1)}.)`);
        const text = teile.join("\n\n");
        await ablegen(tx, "material", text);
        folgen.gelesen?.(
          d,
          seiten.map((s) => s.nr),
        );
        return { text, schritt: { art: "seiten", dokument: d.kurz, von, bis: seiten.at(-1)?.nr ?? von } };
      }),
  };
}
