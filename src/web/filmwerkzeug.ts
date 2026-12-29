import type { Sprache } from "../shared/schemas";
import { ICON_PFADE, type IconName } from "./icon-pfade";
import stellenDe from "./film-bilder/de/stellen.json";
import stellenEn from "./film-bilder/en/stellen.json";

// Tickets 563, 579 und 580: das Werkzeug, aus dem der Erklärfilm und die Abläufe gebaut sind. Es kennt die Bilder der App,
// die Stellen darauf, die Untertitel und den Zeiger. Die Szenen stehen in erklaerfilm-szenen.ts und ablauf-szenen.ts.

/** Wo ein Teil ab einem Zeitpunkt steht. `k`: zusätzliche Klasse aus film-buehne.css, `m`: Vergrösserung. */
interface Lage {
  x: number;
  y: number;
  k?: string;
  m?: number;
}

/** Ein Teil auf der Bühne, sichtbar von `von` bis `bis`. `inhalt` ist HTML und enthält nie eine Eingabe. */
export interface Teil {
  von: number;
  bis: number;
  x: number;
  y: number;
  breite: number;
  hoehe: number;
  klasse: string;
  inhalt: string;
  schritte: [number, Lage][];
}

export interface Film {
  teile: Teil[];
  /** Untertitel: Jeder Satz gilt ab seinem Zeitpunkt bis zum nächsten. */
  saetze: [number, string][];
  /** Name und Beginn jedes Kapitels. */
  kapitel: [number, string][];
  /** Länge in Sekunden. */
  ende: number;
}

/** Masse der Bühne. Breit fehlt vom Bild der App unten ein leerer Streifen, so passt der Film in die Begrüssung. Schmal ist
 *  sie quadratisch, damit die Ausschnitte am Handy gross bleiben. */
export const buehnenmasse = (schmal: boolean) => (schmal ? { breite: 720, hoehe: 720 } : { breite: 1280, hoehe: 612 });
const BILD = { breite: 1280, hoehe: 720 };

export type Bildname = keyof typeof stellenDe;
export type Rechteck = [number, number, number, number];

/** Adressen der Bilder, je Sprache. Geladen wird nur, was der Film auf die Bühne stellt. */
const ADRESSEN = import.meta.glob<string>("./film-bilder/*/*.webp", { eager: true, query: "?url", import: "default" });

export const icon = (n: IconName, g = 28) => `<svg width="${g}" height="${g}" viewBox="0 -960 960 960" fill="currentColor" style="flex:none"><path d="${ICON_PFADE[n]}"/></svg>`;
export const mit = (n: IconName, text: string, g = 28) => `<span class="mit">${icon(n, g)}<span>${text}</span></span>`;
export const turny = (g: number) =>
  `<svg width="${g}" height="${g * 0.6}" viewBox="0 -4 120 68"><path d="M0 0H120A60 60 0 0 1 0 0Z" fill="#00A676"/><circle cx="44" cy="22" r="7" fill="#0F2E27"/><circle cx="76" cy="22" r="7" fill="#0F2E27"/><path d="M51 36Q60 44 69 36" fill="none" stroke="#0F2E27" stroke-width="5" stroke-linecap="round"/></svg>`;

/** So lange steht ein Satz mit so vielen Zeichen: genug, um ihn zu lesen und auf das Bild zu schauen. */
const lesezeit = (zeichen: number) => Math.max(3.4, 1.2 + zeichen / 16);

/** Der Mauszeiger, seine Spitze liegt links oben. */
const ZEIGER = '<svg width="54" height="54" viewBox="0 0 27 27"><path d="M2 1V21L7.5 16L11.5 25L16 23L12 14.5H19.5Z" fill="#1f1d18" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>';

/** Alles, was eine Szene braucht, in einer Sprache. `schmal`: für das Handy, siehe buehnenmasse. `dauer`: wie lange ein Satz steht. */
export function filmwerkzeug(sprache: Sprache, schmal: boolean, dauer: (zeichen: number) => number = lesezeit) {
  const teile: Teil[] = [];
  const saetze: Film["saetze"] = [];
  const kapitelListe: Film["kapitel"] = [];
  const { breite: B, hoehe: H } = buehnenmasse(schmal);
  /** Gezeichnetes liegt in einer Spalte von 720 Punkten in der Mitte, die auch auf die schmale Bühne passt. */
  const rand = (B - 720) / 2;
  const w = (de: string, en: string) => (sprache === "de" ? de : en);
  let uhr = 0;
  /** Wo der Zeiger zuletzt stand, auf der Bühne. */
  let zeiger = { x: B * 0.7, y: H * 0.75 };

  const kapitel = (de: string, en: string) => kapitelListe.push([uhr, w(de, en)]);
  /** Setzt den nächsten Untertitel und stellt die Uhr an sein Ende. */
  const sag = (de: string, en: string): { von: number; bis: number } => {
    const von = uhr;
    saetze.push([von, w(de, en)]);
    // Die längere Sprache zählt, so läuft der Film in beiden gleich.
    uhr += dauer(Math.max(de.length, en.length));
    return { von, bis: uhr };
  };
  const teil = (von: number, bis: number, [x, y, b, h]: Rechteck, klasse: string, inhalt = "", schritte: Teil["schritte"] = []) => teile.push({ von, bis, x, y, breite: b, hoehe: h, klasse, inhalt, schritte });
  /** Ein gezeichnetes Teil in der mittleren Spalte. */
  const el = (von: number, bis: number, [x, y, b, h]: Rechteck, klasse: string, inhalt = "", schritte: Teil["schritte"] = []) =>
    teil(von, bis, [x + rand, y, b, h], klasse, inhalt, schritte.map(([t, l]) => [t, { ...l, x: l.x + rand }]));

  const alleStellen: Record<string, Record<string, number[]>> = sprache === "de" ? stellenDe : stellenEn;
  const stelle = (bild: Bildname, name: string): Rechteck => {
    const r = alleStellen[bild]?.[name];
    if (!r) throw new Error(`Im Bild ${bild} ist die Stelle ${name} nicht gemessen`);
    return r as Rechteck;
  };
  const GANZ: Rechteck = [0, 0, BILD.breite, BILD.hoehe];
  /** Der Ausschnitt eines Rechtecks in Anteilen, etwa die linke Hälfte. */
  const anteil = ([x, y, b, h]: Rechteck, links: number, oben: number, rechts: number, unten: number): Rechteck => [x + b * links, y + h * oben, b * (rechts - links), h * (unten - oben)];

  interface Blick {
    /** Ab wann. */
    ab: number;
    /** Was die Bühne füllt. Ohne Angabe das ganze Bild. */
    ort?: Rechteck;
    /** Dasselbe für die schmale Bühne, wenn `ort` dort zu klein würde. */
    eng?: Rechteck;
    /** Was der grüne Rahmen markiert. */
    rahmen?: Rechteck;
    /** Wohin der Zeiger fährt. Er klickt kurz vor dem nächsten Blick, das Bild danach zeigt die Folge. */
    klick?: Rechteck;
  }
  /** Zeigt ein Bild der App und fährt nacheinander auf seine Stellen. `schild`: die Zeile unten, sie nennt den Ort in der App. */
  const zeig = (bild: Bildname, von: number, bis: number, blicke: Blick[], schild?: string) => {
    const frei = schild ? H - (schmal ? 110 : 84) : H;
    const lage = (b: Blick): Required<Pick<Lage, "x" | "y" | "m">> => {
      const [x, y, br, h] = (schmal ? b.eng : undefined) ?? b.ort ?? GANZ;
      const luft = br === BILD.breite ? 0 : 16;
      const m = br === BILD.breite ? B / br : Math.min(B / (br + 2 * luft), frei / (h + 2 * luft), 3);
      // Der Ausschnitt bleibt im Bild, solange das Bild grösser ist als die Bühne.
      const eng = (mitte: number, bildmass: number, raum: number, buehne: number) => {
        const versatz = raum / 2 - mitte * m;
        return bildmass * m <= buehne ? Math.max(0, (raum - bildmass * m) / 2) : Math.min(0, Math.max(raum - bildmass * m, versatz));
      };
      return { x: eng(x + br / 2, BILD.breite, B, B), y: br === BILD.breite && !schmal ? 0 : eng(y + h / 2, BILD.hoehe, frei, H), m };
    };
    const alle = [{ ab: von }, ...blicke].filter((b, i) => i > 0 || blicke[0]?.ab !== von);
    const schritte = alle.map((b): [number, Lage] => [b.ab, lage(b)]);
    const start = schritte[0]?.[1] ?? { x: 0, y: 0, m: 1 };
    // Der Grund deckt das vorige Bild zu, wenn dieses die Bühne nicht füllt.
    teil(von, bis + 0.4, [0, 0, B, H], "grund");
    teil(von, bis + 0.4, [start.x, start.y, BILD.breite, BILD.hoehe], "aufnahme", `<img src="${ADRESSEN[`./film-bilder/${sprache}/${bild}.webp`] ?? ""}" alt="">`, schritte);
    alle.forEach((b: Blick, i) => {
      const { x, y, m } = lage(b);
      if (b.klick) {
        const [kx, ky, kb, kh] = b.klick;
        const ort = { x: (kx + kb / 2) * m + x, y: (ky + kh / 2) * m + y };
        const ende = alle[i + 1]?.ab ?? bis;
        // Zuerst steht die Kamera, dann fährt der Zeiger.
        teil(b.ab, ende, [zeiger.x, zeiger.y, 54, 54], "zeiger", ZEIGER, [[Math.max(b.ab, Math.min(b.ab + 1, ende - 1.6)), ort]]);
        teil(ende - 0.55, ende, [ort.x - 34, ort.y - 34, 68, 68], "klick");
        zeiger = ort;
      }
      if (!b.rahmen) return;
      const [rx, ry, rb, rh] = b.rahmen;
      const l = Math.max(4, rx * m + x - 8);
      const o = Math.max(4, ry * m + y - 8);
      const r = Math.min(B - 4, (rx + rb) * m + x + 8);
      const u = Math.min(H - 4, (ry + rh) * m + y + 8);
      teil(b.ab + (i === 0 ? 0.6 : 0.9), (alle[i + 1]?.ab ?? bis) - 0.1, [l, o, r - l, u - o], "rahmen");
    });
    if (schild) teil(von + 0.6, bis, [0, H - (schmal ? 96 : 70), B, schmal ? 96 : 70], "schild", `<span>${schild}</span>`);
  };

  const fertig = (): Film => {
    const ende = Math.ceil(uhr);
    // Das letzte Bild bleibt stehen, auch auf der angebrochenen letzten Sekunde.
    return { teile: teile.map((t) => (t.bis >= uhr ? { ...t, bis: ende + 1 } : t)), saetze, kapitel: kapitelListe, ende };
  };

  return { schmal, sprache, B, H, w, kapitel, sag, teil, el, stelle, anteil, zeig, fertig };
}
