import { aufloesen } from "../shared/lernzielplan";
import type { Lernziel, Lernzielplan, Stand } from "../shared/schemas";

// Plan der Lernziele auf der Themenseite (Ticket 35, 04-oberflaeche.md "Plangraph mit Grundlagen"). Der Code zeichnet
// ihn aus den Grundlagen (02-datenmodell.md, "Grundlage von"). Aufbau wie im Mockup: Kästen mit Schrittnummer, ein
// Lernziel eine Spalte rechts von seiner am weitesten rechts stehenden Grundlage, darin untereinander nach Nummer.
// Ticket 168: Die Person setzt Pfeile und Schritte selbst. Ticket 218: Es ist der gemeinsame Plan von Person und Turny,
// der Server liefert ihn aufgelöst, und Turny plant neue Sessions danach.

/** Masse der Kästen und Abstände in Pixeln, aus dem Mockup. */
export const KASTEN = { breite: 150, hoehe: 54, spalte: 40, zeile: 26 } as const;

/** Sitzt: braucht keine Arbeit mehr, wie `SITZT` in `src/server/plan.ts`. */
const SITZT: Stand[] = ["unaided", "selbst"];

export interface PlanKasten {
  id: string;
  kurznummer: string;
  /** Schritt im Plan, ab 1. `null` in der Zwischenablage. */
  nr: number | null;
  /** Die ersten vier Wörter des Wortlauts, wie im Mockup ohne Session-Schritt. */
  name: string;
  wortlaut: string;
  status: "erledigt" | "offen";
  x: number;
  y: number;
}

export interface LernzielPlan {
  /** Die Lernziele mit Schritt, nach Schritt. */
  kaesten: PlanKasten[];
  /** Die Lernziele ohne Schritt, nach Kurznummer. */
  zwischenablage: PlanKasten[];
  /** Von der Grundlage zum Lernziel, das auf ihr aufbaut. Rückwärts, wenn das Lernziel einen früheren Schritt hat. */
  pfeile: { von: string; nach: string; rueckwaerts: boolean }[];
  breite: number;
  hoehe: number;
  /** Der Plan weicht von Turnys letztem Vorschlag ab. Dann gibt es "Vorschlag von Turny" zum Zurücksetzen. */
  bearbeitet: boolean;
}

/**
 * Der Plan, den die Person sieht und bearbeitet, nur mit den Lernzielen in `ziele`. Ohne `plan` der aus den Grundlagen,
 * wie der Server ihn für ein Thema ohne gesetzte Reihenfolge auflöst. Ein Lernziel ohne Schritt liegt in der
 * Zwischenablage.
 */
export function planStand(ziele: Lernziel[], plan: Lernzielplan | null): Lernzielplan {
  return aufloesen(
    ziele.map((z) => z.id),
    plan ?? { schritte: null, pfeile: ziele.flatMap((z) => z.grundlagen.map((g) => ({ von: g, nach: z.id }))) },
  );
}

/** Setzt den Schritt eines Lernziels. Hat ein anderes diesen Schritt, kommt es in die Zwischenablage, wie im Mockup. */
export function schrittSetzen(stand: Lernzielplan, id: string, schritt: number | null): Lernzielplan {
  const schritte = Object.fromEntries(
    Object.entries(stand.schritte).map(([z, s]) => [z, z === id ? schritt : schritt !== null && s === schritt ? null : s]),
  );
  return { ...stand, schritte };
}

/** Setzt den Pfeil von `von` nach `nach` oder entfernt ihn, wenn es ihn schon gibt. Auf sich selbst ändert nichts. */
export function pfeilUmschalten(stand: Lernzielplan, von: string, nach: string): Lernzielplan {
  if (von === nach) return stand;
  const gibt = stand.pfeile.some((p) => p.von === von && p.nach === nach);
  return {
    ...stand,
    pfeile: gibt ? stand.pfeile.filter((p) => !(p.von === von && p.nach === nach)) : [...stand.pfeile, { von, nach }],
  };
}

/**
 * Plan der Lernziele eines Themas, in der Reihenfolge der Kurznummer übergeben. `plan` ist der gemeinsame Plan vom
 * Server, fehlend heisst: aus den Grundlagen. `bearbeitet`: Er weicht von Turnys letztem Vorschlag ab. Ein Lernziel steht
 * eine Spalte rechts von seiner am weitesten rechts stehenden Grundlage mit früherem Schritt. Ein Pfeil zu einem früheren
 * Schritt zeigt rückwärts.
 */
export function lernzielPlan(ziele: Lernziel[], plan: Lernzielplan | null = null, bearbeitet = false): LernzielPlan {
  const { schritte, pfeile } = planStand(ziele, plan);
  const nrVon = (id: string) => schritte[id] ?? null;
  const kasten = (z: Lernziel, x: number, y: number): PlanKasten => ({
    id: z.id,
    kurznummer: z.kurznummer,
    nr: nrVon(z.id),
    name: z.wortlaut.split(/\s+/).slice(0, 4).join(" "),
    wortlaut: z.wortlaut,
    status: SITZT.includes(z.stand) ? "erledigt" : "offen",
    x,
    y,
  });
  const geplant = ziele.filter((z) => nrVon(z.id) !== null).sort((a, b) => (nrVon(a.id) ?? 0) - (nrVon(b.id) ?? 0));
  const spalteVon = new Map<string, number>();
  const zeilenJeSpalte = new Map<number, number>();
  const kaesten = geplant.map((z) => {
    const nr = nrVon(z.id) ?? 0;
    const davor = pfeile.filter((p) => p.nach === z.id && (nrVon(p.von) ?? Infinity) < nr).map((p) => spalteVon.get(p.von) ?? -1);
    const spalte = Math.max(-1, ...davor) + 1;
    const zeile = zeilenJeSpalte.get(spalte) ?? 0;
    spalteVon.set(z.id, spalte);
    zeilenJeSpalte.set(spalte, zeile + 1);
    return kasten(z, spalte * (KASTEN.breite + KASTEN.spalte), zeile * (KASTEN.hoehe + KASTEN.zeile));
  });
  const spalten = Math.max(1, ...[...spalteVon.values()].map((s) => s + 1));
  const zeilen = Math.max(1, ...zeilenJeSpalte.values());
  return {
    kaesten,
    zwischenablage: ziele.filter((z) => nrVon(z.id) === null).map((z) => kasten(z, 0, 0)),
    pfeile: pfeile
      .filter((p) => spalteVon.has(p.von) && spalteVon.has(p.nach))
      .map((p) => ({ ...p, rueckwaerts: (nrVon(p.nach) ?? 0) < (nrVon(p.von) ?? 0) })),
    breite: spalten * (KASTEN.breite + KASTEN.spalte) - KASTEN.spalte,
    hoehe: zeilen * (KASTEN.hoehe + KASTEN.zeile) - KASTEN.zeile,
    bearbeitet,
  };
}
