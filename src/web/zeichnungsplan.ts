import type { TurnysZeichnung, Zeichnungsform } from "../shared/schemas";

// Ticket 556: rechnet aus Turnys Raster die Lage jeder Form und jedes Pfeils, als Vorlage für
// `convertToExcalidrawElements`. Ohne Excalidraw, damit der Plan prüfbar bleibt.

const SCHRIFT = 20;
const ZEILENHOEHE = 25;
/** Mittlere Breite eines Zeichens in Excalifont bei `SCHRIFT`, eher zu gross geschätzt. */
const ZEICHENBREITE = 11;
const ABSTAND_Y = 100;
/** So weit weicht ein Pfeil seitlich aus, wenn der Gegenpfeil oder, ab ihrem Rand, eine Form im Weg liegt. */
const BOGEN = 45;

/** Fläche und Rand je Farbe, aus der Palette, die Excalidraw im Editor anbietet. */
const FARBEN: Record<Zeichnungsform["farbe"], { flaeche: string; rand: string }> = {
  neutral: { flaeche: "#ffffff", rand: "#1e1e1e" },
  blau: { flaeche: "#a5d8ff", rand: "#1971c2" },
  gruen: { flaeche: "#b2f2bb", rand: "#2f9e44" },
  gelb: { flaeche: "#ffec99", rand: "#f08c00" },
  rot: { flaeche: "#ffc9c9", rand: "#e03131" },
  violett: { flaeche: "#d0bfff", rand: "#6741d9" },
};

const EXCALIDRAW_FORM = { kasten: "rectangle", oval: "ellipse", raute: "diamond" } as const;

/** Übliche Breite je Form und der Anteil von Breite und Höhe, den ihr Text nutzen kann. */
const MASSE: Record<Zeichnungsform["form"], { breite: number; anteil: number }> = {
  kasten: { breite: 230, anteil: 1 },
  oval: { breite: 260, anteil: Math.SQRT1_2 },
  raute: { breite: 320, anteil: 0.5 },
  text: { breite: 230, anteil: 1 },
};

/** Bis zu dieser Breite wächst eine Form mit ihrem längsten Wort. */
const BREITE_HOECHSTENS = 460;

const laengstesWort = (text: string) => Math.max(...text.split(/\s+/).map((w) => w.length));

/** Bricht nach Wörtern um und behält Turnys Zeilen. Ein Wort, das allein zu lang ist, trennt Excalidraw selbst. */
function umbrechen(text: string, zeichen: number): string[] {
  return text.split("\n").flatMap((absatz) => {
    const zeilen: string[] = [];
    for (const wort of absatz.trim().split(/\s+/)) {
      const letzte = zeilen.at(-1);
      if (letzte !== undefined && letzte.length + 1 + wort.length <= zeichen) zeilen[zeilen.length - 1] = `${letzte} ${wort}`;
      else zeilen.push(wort);
    }
    return zeilen;
  });
}

const zeilenAnzahl = (zeilen: string[], zeichen: number) => zeilen.reduce((summe, z) => summe + Math.max(1, Math.ceil(z.length / zeichen)), 0);

interface Kasten {
  form: Zeichnungsform;
  zeilen: string[];
  breite: number;
  hoehe: number;
  /** Mitte. */
  x: number;
  y: number;
}

/** Anteil der Strecke von der Mitte bis zum Rand in Richtung (dx, dy). */
function bisZumRand({ form, breite, hoehe }: Kasten, dx: number, dy: number): number {
  const x = Math.abs(dx) / (breite / 2);
  const y = Math.abs(dy) / (hoehe / 2);
  if (form.form === "oval") return 1 / Math.hypot(x, y);
  if (form.form === "raute") return 1 / (x + y);
  return 1 / Math.max(x, y);
}

/** Ob die gerade Strecke von a nach b durch den Kasten führt. */
function liegtImWeg(k: Kasten, a: Kasten, b: Kasten): boolean {
  const schritte = 40;
  for (let i = 1; i < schritte; i++) {
    const x = a.x + ((b.x - a.x) * i) / schritte;
    const y = a.y + ((b.y - a.y) * i) / schritte;
    if (Math.abs(x - k.x) < k.breite / 2 + 5 && Math.abs(y - k.y) < k.hoehe / 2 + 5) return true;
  }
  return false;
}

/** Die Mitten der belegten Spalten oder Zeilen. Leere fallen weg, so entstehen keine Löcher. */
function mitten(plaetze: { nr: number; mass: number }[], abstand: number): Map<number, number> {
  const groesste = new Map<number, number>();
  for (const { nr, mass } of plaetze) groesste.set(nr, Math.max(groesste.get(nr) ?? 0, mass));
  const ergebnis = new Map<number, number>();
  let rand = 0;
  for (const [nr, mass] of [...groesste].sort(([a], [b]) => a - b)) {
    ergebnis.set(nr, rand + mass / 2);
    rand += mass + abstand;
  }
  return ergebnis;
}

/** Eine Vorlage für `convertToExcalidrawElements`. */
export type Vorlagenelement = { type: string; x: number; y: number } & Record<string, unknown>;

export function zeichnungsplan({ formen, pfeile }: TurnysZeichnung): Vorlagenelement[] {
  const kaesten = new Map<string, Kasten>();
  for (const form of formen) {
    const { breite: normal, anteil } = MASSE[form.form];
    const breite = Math.min(BREITE_HOECHSTENS, Math.max(normal, (laengstesWort(form.text) * ZEICHENBREITE + 20) / anteil));
    const zeichen = Math.floor((breite * anteil - 10) / ZEICHENBREITE);
    const zeilen = umbrechen(form.text, zeichen);
    const text = zeilenAnzahl(zeilen, zeichen) * ZEILENHOEHE;
    kaesten.set(form.id, { form, zeilen, breite, hoehe: form.form === "text" ? text : Math.max(70, (text + 20) / anteil), x: 0, y: 0 });
  }
  // Der Platz zwischen den Spalten trägt das längste Wort einer Beschriftung. Excalidraw gibt ihr 70 % der Pfeillänge.
  const wort = Math.max(0, ...pfeile.map((p) => laengstesWort(p.text)));
  const abstandX = Math.min(240, Math.max(130, (wort * ZEICHENBREITE + 20) / 0.7));
  const alle = [...kaesten.values()];
  const x = mitten(alle.map((k) => ({ nr: k.form.spalte, mass: k.breite })), abstandX);
  const y = mitten(alle.map((k) => ({ nr: k.form.zeile, mass: k.hoehe })), ABSTAND_Y);
  for (const k of alle) {
    k.x = x.get(k.form.spalte) ?? 0;
    k.y = y.get(k.form.zeile) ?? 0;
  }

  const elemente = alle.map((k): Vorlagenelement => {
    const { flaeche, rand } = FARBEN[k.form.farbe];
    const ort = { id: k.form.id, x: k.x - k.breite / 2, y: k.y - k.hoehe / 2, strokeColor: rand };
    if (k.form.form === "text") return { ...ort, type: "text", text: k.zeilen.join("\n"), fontSize: SCHRIFT };
    return {
      ...ort,
      type: EXCALIDRAW_FORM[k.form.form],
      width: k.breite,
      height: k.hoehe,
      backgroundColor: flaeche,
      fillStyle: "solid",
      ...(k.form.form === "kasten" ? { roundness: { type: 3 } } : {}),
      label: { text: k.form.text, fontSize: SCHRIFT, strokeColor: "#1e1e1e" },
    };
  });

  for (const p of pfeile) {
    const a = kaesten.get(p.von);
    const b = kaesten.get(p.nach);
    if (!a || !b) continue;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const laenge = Math.hypot(dx, dy);
    const spalt = 6 / laenge;
    const anfang = bisZumRand(a, dx, dy) + spalt;
    const ende = 1 - bisZumRand(b, dx, dy) - spalt;
    const hindernis = alle.filter((k) => k !== a && k !== b && liegtImWeg(k, a, b));
    const bogen =
      hindernis.length > 0
        ? Math.max(...hindernis.map((k) => (Math.abs(dx) > Math.abs(dy) ? k.hoehe : k.breite))) / 2 + BOGEN
        : pfeile.some((q) => q.von === p.nach && q.nach === p.von)
          ? BOGEN
          : 0;
    const strecke = { x: dx * (ende - anfang), y: dy * (ende - anfang) };
    const punkte: [number, number][] = [[0, 0], [strecke.x, strecke.y]];
    if (bogen > 0) punkte.splice(1, 0, [strecke.x / 2 + (dy / laenge) * bogen, strecke.y / 2 - (dx / laenge) * bogen]);
    elemente.push({
      type: "arrow",
      x: a.x + dx * anfang,
      y: a.y + dy * anfang,
      width: Math.abs(strecke.x),
      height: Math.abs(strecke.y),
      points: punkte,
      strokeColor: "#1e1e1e",
      ...(bogen > 0 ? { roundness: { type: 2 } } : {}),
      start: { id: p.von },
      end: { id: p.nach },
      ...(p.text === "" ? {} : { label: { text: p.text, fontSize: 16 } }),
    });
  }
  return elemente;
}
