import type { Lernziel, Lernzielplan } from "../shared/schemas";

// Ticket 300: der Plan der Lernziele als Netz, wie im Prototyp `work/prototyp-plan/netz.html`. Lernziele liegen in
// Ebenen nach ihren Grundlagen: jede Grundlage eine Ebene vor dem Lernziel, das auf ihr aufbaut. In der Ebene stehen
// Lernziele mit wenig Kreuzungen und möglichst nach Lernzielgruppe beisammen. Der Pfad, also die Abfolge der Schritte,
// ist davon getrennt und kommt aus `schritte` des Plans (Ticket 298).

/** Masse eines Kastens und Abstände in Pixeln, aus dem Prototyp. */
export const NETZ = { breite: 142, hoehe: 62, quer: 20, ebene: 58, rand: 30 } as const;

/**
 * Ticket 586: je Lernzielgruppe ein heller Ton für die Fläche und ein kräftiger für die gewählte Gruppe. Berechnet auf
 * grössten Abstand, auch bei Farbsehschwäche. Kontrast: `--tinte` auf hell mindestens 7:1, Weiss auf kräftig 5:1.
 * Die Reihenfolge stellt die am besten unterscheidbaren Farben nach vorn. Ab der 17. Gruppe kommen Streifen dazu.
 */
export const GRUPPEN_FARBEN = [
  ["#8ea6f2", "#233184"],
  ["#f9e287", "#725f01"],
  ["#e29678", "#6a2400"],
  ["#bef3f7", "#0f7178"],
  ["#5fd3bc", "#045448"],
  ["#e4bbf9", "#6e3587"],
  ["#adae97", "#40410d"],
  ["#acbada", "#35456e"],
  ["#dad5ed", "#5d527d"],
  ["#f6c57e", "#704b03"],
  ["#8ef7d5", "#0a6f57"],
  ["#4fbeb7", "#044643"],
  ["#daf3b5", "#527009"],
  ["#96deb4", "#06613b"],
  ["#fcab80", "#783504"],
  ["#cfad5a", "#523e02"],
] as const;

export type Richtung = "unten" | "rechts";

export interface NetzKasten {
  id: string;
  kurznummer: string;
  wortlaut: string;
  /** Links oben. */
  x: number;
  y: number;
  /** Platz im Pfad ab 1, `null` ohne Schritt. */
  schritt: number | null;
  /** Stelle der Lernzielgruppe in `plan.gruppen`, `null` ohne Gruppe. */
  gruppe: number | null;
  /** Stand "gefestigt" (Ticket 271): blasse Wolke. */
  gefestigt: boolean;
}

export interface NetzPfeil {
  von: string;
  nach: string;
  /** SVG-Pfad von der Grundlage zum Lernziel, um Kästen dazwischen herum. */
  d: string;
}

export interface NetzLage {
  kaesten: NetzKasten[];
  pfeile: NetzPfeil[];
  breite: number;
  hoehe: number;
  /** Die Lernziel-IDs des Pfads in seiner Reihenfolge. */
  folge: string[];
  /** Stelle des aktuellen Schritts in `folge`: das erste nicht gefestigte Lernziel. -1, wenn alle gefestigt sind. */
  aktuell: number;
  richtung: Richtung;
}

interface Knoten {
  id: string;
  ebene: number;
  /** Ausdehnung quer zur Ebene. */
  mass: number;
  gruppe: number;
  platzhalter: boolean;
}

/** Ebene je Lernziel: eine nach der tiefsten Grundlage. Ein Kreis bricht nichts, er endet beim ersten Besuch. */
function ebenen(ids: string[], pfeile: { von: string; nach: string }[]): Map<string, number> {
  const tief = new Map<string, number>();
  const unterwegs = new Set<string>();
  const t = (id: string): number => {
    const da = tief.get(id);
    if (da !== undefined) return da;
    if (unterwegs.has(id)) return 0;
    unterwegs.add(id);
    const e = Math.max(-1, ...pfeile.filter((p) => p.nach === id).map((p) => t(p.von))) + 1;
    unterwegs.delete(id);
    tief.set(id, e);
    return e;
  };
  ids.forEach(t);
  // Eine Grundlage ohne eigene Grundlage rückt direkt vor ihr frühestes Lernziel, so werden ihre Pfeile kurz.
  for (const id of ids) {
    const kinder = pfeile.filter((p) => p.von === id).map((p) => tief.get(p.nach) ?? 0);
    if (kinder.length > 0 && !pfeile.some((p) => p.nach === id)) tief.set(id, Math.max(0, Math.min(...kinder) - 1));
  }
  return tief;
}

/** Die Reihenfolge des Pfads: Lernziele mit Schritt nach Schritt, bei gleichem Schritt nach Kurznummer. */
export function pfadFolge(ziele: Lernziel[], plan: Lernzielplan): string[] {
  return ziele
    .filter((z) => (plan.schritte[z.id] ?? null) !== null)
    .sort((a, b) => (plan.schritte[a.id] ?? 0) - (plan.schritte[b.id] ?? 0))
    .map((z) => z.id);
}

/**
 * Das Netz eines Plans. `ziele` nach Kurznummer. Die Rechnung läuft für "unten", Ebenen untereinander; für "rechts" tauscht
 * sie am Ende die Achsen.
 */
export function netzLage(ziele: Lernziel[], plan: Lernzielplan, richtung: Richtung = "unten"): NetzLage {
  const ids = ziele.map((z) => z.id);
  const da = new Set(ids);
  const pfeile = plan.pfeile.filter((p) => da.has(p.von) && da.has(p.nach) && p.von !== p.nach);
  const gruppeVon = new Map<string, number>();
  plan.gruppen.forEach((g, i) => { g.lernziele.forEach((id) => gruppeVon.set(id, i)); });
  const tief = ebenen(ids, pfeile);
  const quer = richtung === "unten" ? NETZ.breite : NETZ.hoehe;
  const laengs = richtung === "unten" ? NETZ.hoehe : NETZ.breite;

  const knoten = new Map<string, Knoten>();
  for (const id of ids) {
    knoten.set(id, { id, ebene: tief.get(id) ?? 0, mass: quer, gruppe: gruppeVon.get(id) ?? 99, platzhalter: false });
  }
  // Ein langer Pfeil bekommt in jeder Ebene dazwischen einen eigenen Platz, damit er nie hinter einem Kasten verläuft.
  const kanten: [string, string][] = [];
  const umweg = new Map<string, string[]>();
  for (const p of pfeile) {
    let vor = p.von;
    const stationen: string[] = [];
    const [a, b] = [tief.get(p.von) ?? 0, tief.get(p.nach) ?? 0];
    for (let e = a + 1; e < b; e++) {
      const d = `d:${p.von}:${p.nach}:${String(e)}`;
      knoten.set(d, { id: d, ebene: e, mass: 6, gruppe: gruppeVon.get(p.von) ?? 99, platzhalter: true });
      kanten.push([vor, d]);
      stationen.push(d);
      vor = d;
    }
    kanten.push([vor, p.nach]);
    umweg.set(`${p.von}>${p.nach}`, stationen);
  }
  const n = Math.max(0, ...[...knoten.values()].map((k) => k.ebene)) + 1;
  const auf = new Map<string, string[]>();
  const ab = new Map<string, string[]>();
  for (const k of knoten.keys()) {
    auf.set(k, []);
    ab.set(k, []);
  }
  for (const [a, b] of kanten) {
    ab.get(a)?.push(b);
    auf.get(b)?.push(a);
  }
  const kn = (k: string): Knoten => knoten.get(k) ?? { id: k, ebene: 0, mass: 0, gruppe: 99, platzhalter: true };

  // Reihenfolge je Ebene: Gruppen beisammen, dann Schwerpunkt der Nachbarn, dann Nachbarn tauschen, solange es hilft.
  const kosten = (eb: string[][]): number => {
    const pos = new Map<string, number>();
    eb.forEach((l) => { l.forEach((k, i) => pos.set(k, i)); });
    let c = 0;
    for (let e = 0; e < n - 1; e++) {
      const ks = kanten.filter(([a]) => kn(a).ebene === e);
      for (let i = 0; i < ks.length; i++) {
        for (let j = i + 1; j < ks.length; j++) {
          const [x, y] = [ks[i], ks[j]];
          if (!x || !y) continue;
          if (((pos.get(x[0]) ?? 0) - (pos.get(y[0]) ?? 0)) * ((pos.get(x[1]) ?? 0) - (pos.get(y[1]) ?? 0)) < 0) c += 1;
        }
      }
    }
    for (const l of eb) for (let i = 1; i < l.length; i++) if (kn(l[i] ?? "").gruppe !== kn(l[i - 1] ?? "").gruppe) c += 0.45;
    return c;
  };
  const eb: string[][] = Array.from({ length: n }, (_, e) =>
    [...knoten.values()].filter((k) => k.ebene === e).sort((a, b) => a.gruppe - b.gruppe).map((k) => k.id),
  );
  for (let r = 0; r < 8; r++) {
    const vorwaerts = r % 2 === 0;
    for (let i = 1; i < n; i++) {
      const e = vorwaerts ? i : n - 1 - i;
      const nachbarn = vorwaerts ? auf : ab;
      const ref = new Map((eb[vorwaerts ? e - 1 : e + 1] ?? []).map((k, j) => [k, j]));
      const alt = new Map((eb[e] ?? []).map((k, j) => [k, j]));
      const w = (k: string) => {
        const nb = (nachbarn.get(k) ?? []).filter((x) => ref.has(x));
        return nb.length > 0 ? nb.reduce((s, x) => s + (ref.get(x) ?? 0), 0) / nb.length : (alt.get(k) ?? 0);
      };
      eb[e]?.sort((a, b) => w(a) - w(b) || (alt.get(a) ?? 0) - (alt.get(b) ?? 0));
    }
  }
  if (knoten.size <= 120) {
    let c = kosten(eb);
    for (let runde = 0, besser = true; besser && runde < 20; runde++) {
      besser = false;
      for (const l of eb) {
        for (let i = 1; i < l.length; i++) {
          [l[i - 1], l[i]] = [l[i] ?? "", l[i - 1] ?? ""];
          const c2 = kosten(eb);
          if (c2 < c - 1e-9) {
            c = c2;
            besser = true;
          } else [l[i - 1], l[i]] = [l[i] ?? "", l[i - 1] ?? ""];
        }
      }
    }
  }

  // Lage quer zur Ebene: jeder Kasten möglichst bei seinen Nachbarn, die Reihenfolge in der Ebene bleibt.
  const mitte = new Map<string, number>();
  for (const l of eb) {
    let h = 0;
    for (const k of l) {
      mitte.set(k, h + kn(k).mass / 2);
      h += kn(k).mass + NETZ.quer;
    }
    for (const k of l) mitte.set(k, (mitte.get(k) ?? 0) - h / 2);
  }
  for (let r = 0; r < 40; r++) {
    for (let i = 0; i < n; i++) {
      const l = eb[r % 2 ? n - 1 - i : i] ?? [];
      let versatz = 0;
      const bloecke: { s: number; n: number; ks: [string, number][] }[] = [];
      l.forEach((k, j) => {
        if (j > 0) versatz += (kn(l[j - 1] ?? "").mass + kn(k).mass) / 2 + NETZ.quer;
        const nb = [...(auf.get(k) ?? []), ...(ab.get(k) ?? [])];
        const w = nb.length > 0 ? nb.reduce((s, q) => s + (mitte.get(q) ?? 0), 0) / nb.length : (mitte.get(k) ?? 0);
        bloecke.push({ s: w - versatz, n: 1, ks: [[k, versatz]] });
        for (;;) {
          const b = bloecke.at(-1);
          const a = bloecke.at(-2);
          if (!a || !b || a.s / a.n <= b.s / b.n) break;
          bloecke.pop();
          a.s += b.s;
          a.n += b.n;
          a.ks.push(...b.ks);
        }
      });
      for (const b of bloecke) for (const [k, o] of b.ks) mitte.set(k, b.s / b.n + o);
    }
  }
  const alle = [...knoten.keys()];
  const min = Math.min(0, ...alle.map((k) => (mitte.get(k) ?? 0) - kn(k).mass / 2));
  const max = Math.max(0, ...alle.map((k) => (mitte.get(k) ?? 0) + kn(k).mass / 2));
  const querAus = (k: string) => (mitte.get(k) ?? 0) - min + NETZ.rand;
  const laengsAus = (k: string) => NETZ.rand + kn(k).ebene * (laengs + NETZ.ebene);
  const breiteQuer = ids.length === 0 ? 0 : max - min + 2 * NETZ.rand;
  const breiteLaengs = ids.length === 0 ? 0 : n * laengs + (n - 1) * NETZ.ebene + 2 * NETZ.rand;
  // Punkt in Bildschirmkoordinaten aus (quer, längs).
  const punkt = (q: number, l: number): [number, number] => (richtung === "unten" ? [q, l] : [l, q]);

  const folge = pfadFolge(ziele, plan);
  const platz = new Map(folge.map((id, i) => [id, i + 1]));
  const gefestigt = new Set(ziele.filter((z) => z.stand === "retained").map((z) => z.id));
  const kaesten: NetzKasten[] = ziele.map((z) => {
    const [x, y] = punkt(querAus(z.id) - quer / 2, laengsAus(z.id));
    return {
      id: z.id,
      kurznummer: z.kurznummer,
      wortlaut: z.wortlaut,
      x,
      y,
      schritt: platz.get(z.id) ?? null,
      gruppe: gruppeVon.get(z.id) ?? null,
      gefestigt: gefestigt.has(z.id),
    };
  });

  const zahl = (v: number) => String(Math.round(v * 10) / 10);
  const netzPfeile: NetzPfeil[] = pfeile.map((p) => {
    const stationen = umweg.get(`${p.von}>${p.nach}`) ?? [];
    // Ticket 424: Zeigen zwei Lernziele aufeinander, verschiebt sich jeder der beiden Pfeile quer um 7 Pixel zur Seite.
    const gegen = pfeile.some((o) => o.von === p.nach && o.nach === p.von);
    const seite = gegen ? (p.von < p.nach ? -7 : 7) : 0;
    // Der Pfeil zurück läuft im Spalt zwischen den Ebenen vom oberen Rand des Ausgangs zum unteren Rand des Ziels.
    const zurueck = gegen && stationen.length === 0 && (tief.get(p.von) ?? 0) > (tief.get(p.nach) ?? 0);
    const m: [number, number][] = [[querAus(p.von) + seite, laengsAus(p.von) + (zurueck ? -2 : laengs)]];
    for (const s of stationen) m.push([querAus(s), laengsAus(s)], [querAus(s), laengsAus(s) + laengs]);
    m.push([querAus(p.nach) + seite, laengsAus(p.nach) + (zurueck ? laengs + 2 : -2)]);
    // Rückwärts: Ein Lernziel auf derselben oder früheren Ebene, etwa bei einem Kreis, bekommt einen geraden Pfeil.
    let d = "";
    m.forEach(([q, l], i) => {
      const [x, y] = punkt(q, l);
      if (i === 0) d += `M${zahl(x)} ${zahl(y)}`;
      else if (i % 2 === 1) {
        const [q0, l0] = m[i - 1] ?? [q, l];
        const lm = (l0 + l) / 2;
        const [x1, y1] = punkt(q0, lm);
        const [x2, y2] = punkt(q, lm);
        d += `C${zahl(x1)} ${zahl(y1)} ${zahl(x2)} ${zahl(y2)} ${zahl(x)} ${zahl(y)}`;
      } else d += `L${zahl(x)} ${zahl(y)}`;
    });
    return { von: p.von, nach: p.nach, d };
  });

  const [breite, hoehe] = richtung === "unten" ? [breiteQuer, breiteLaengs] : [breiteLaengs, breiteQuer];
  return {
    kaesten,
    pfeile: netzPfeile,
    breite,
    hoehe,
    folge,
    aktuell: folge.findIndex((id) => !gefestigt.has(id)),
    richtung,
  };
}

export interface Rechteck {
  l: number;
  o: number;
  r: number;
  u: number;
}

/**
 * Rahmen um die Lernziele einer Gruppe: benachbarte zusammen, entfernte einzeln. Zwei Teile verschmelzen nur, wenn der
 * gemeinsame Rahmen kein Lernziel einer anderen Gruppe umschliesst oder schneidet.
 */
export function gruppenRahmen(lage: NetzLage, gruppe: number): Rechteck[] {
  const P = 8;
  const kasten = (k: NetzKasten): Rechteck => ({ l: k.x - P, r: k.x + NETZ.breite + P, o: k.y - P, u: k.y + NETZ.hoehe + P });
  const teile = lage.kaesten.filter((k) => k.gruppe === gruppe).map(kasten);
  const fremd = lage.kaesten.filter((k) => k.gruppe !== gruppe).map(kasten);
  const [nahQuer, nahLaengs] = lage.richtung === "unten" ? [60, NETZ.ebene] : [NETZ.ebene, 60];
  for (let neu = true; neu; ) {
    neu = false;
    suche: for (let i = 0; i < teile.length; i++) {
      for (let j = i + 1; j < teile.length; j++) {
        const a = teile[i];
        const b = teile[j];
        if (!a || !b) continue;
        if (Math.max(a.l, b.l) - Math.min(a.r, b.r) > nahQuer || Math.max(a.o, b.o) - Math.min(a.u, b.u) > nahLaengs) continue;
        const v = { l: Math.min(a.l, b.l), r: Math.max(a.r, b.r), o: Math.min(a.o, b.o), u: Math.max(a.u, b.u) };
        const quer = (f: Rechteck) => f.l < v.r && f.r > v.l && f.o < v.u && f.u > v.o;
        const innen = (f: Rechteck) => f.l >= v.l && f.r <= v.r && f.o >= v.o && f.u <= v.u;
        if (fremd.some(quer) || teile.some((f, k) => k !== i && k !== j && quer(f) && !innen(f))) continue;
        teile.splice(j, 1);
        teile[i] = v;
        neu = true;
        break suche;
      }
    }
  }
  return teile;
}

type Punkt = readonly [number, number];

/** Abstand, den ein Pfad-Abschnitt zu einem fremden Kasten hält (Ticket 434). */
const PFAD_ABSTAND = 18;

/** Schneidet die Strecke a-b das Innere des Rechtecks? Prüft die Strecke gegen vier Kanten und den Mittelpunkt. */
function schneidet(a: Punkt, b: Punkt, r: { x0: number; y0: number; x1: number; y1: number }): boolean {
  // Liang-Barsky: Anteil t der Strecke, der innerhalb des Rechtecks liegt.
  let [t0, t1] = [0, 1];
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const grenzen: [number, number][] = [
    [-dx, a[0] - r.x0],
    [dx, r.x1 - a[0]],
    [-dy, a[1] - r.y0],
    [dy, r.y1 - a[1]],
  ];
  for (const [p, q] of grenzen) {
    if (p === 0) {
      if (q <= 0) return false;
    } else {
      const t = q / p;
      if (p < 0) t0 = Math.max(t0, t);
      else t1 = Math.min(t1, t);
    }
  }
  return t1 - t0 > 1e-6;
}

/** Kürzester Weg von p nach q um die Rechtecke herum, über deren Ecken. Gerade, wenn nichts im Weg steht. */
function umwegUm(p: Punkt, q: Punkt, huellen: { x0: number; y0: number; x1: number; y1: number }[]): Punkt[] {
  const frei = (a: Punkt, b: Punkt) => !huellen.some((h) => schneidet(a, b, h));
  if (frei(p, q)) return [p, q];
  const knoten: Punkt[] = [p, q, ...huellen.flatMap((h) => [[h.x0, h.y0], [h.x1, h.y0], [h.x0, h.y1], [h.x1, h.y1]] as Punkt[])];
  const weg = knoten.map(() => Infinity);
  const vor = knoten.map(() => -1);
  const fertig = knoten.map(() => false);
  weg[0] = 0;
  for (;;) {
    let i = -1;
    knoten.forEach((_, k) => {
      if (!fertig[k] && Number.isFinite(weg[k] ?? Infinity) && (i < 0 || (weg[k] ?? 0) < (weg[i] ?? 0))) i = k;
    });
    if (i < 0 || i === 1) break;
    fertig[i] = true;
    const a = knoten[i] as Punkt;
    knoten.forEach((b, k) => {
      if (fertig[k] || !frei(a, b)) return;
      const l = (weg[i] ?? 0) + Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l < (weg[k] ?? Infinity)) {
        weg[k] = l;
        vor[k] = i;
      }
    });
  }
  if (vor[1] === -1) return [p, q];
  const punkte: Punkt[] = [];
  for (let k = 1; k >= 0; k = vor[k] ?? -1) punkte.unshift(knoten[k] as Punkt);
  return punkte;
}

/**
 * Der ganze Pfad als Linien mit Richtung, eine je Abschnitt zwischen zwei Lernzielen: von der Mitte des einen Kastens zur
 * Mitte des nächsten, an den Kanten gekürzt. Steht ein fremder Kasten im Weg, knickt der Abschnitt um dessen Ecken (Ticket 434).
 */
export function pfadStrecken(lage: NetzLage): string[] {
  const mitte = (k: NetzKasten): Punkt => [k.x + NETZ.breite / 2, k.y + NETZ.hoehe / 2];
  const kasten = new Map(lage.kaesten.map((k) => [k.id, k]));
  const strecken: string[] = [];
  for (let i = 1; i < lage.folge.length; i++) {
    const [von, nach] = [kasten.get(lage.folge[i - 1] ?? ""), kasten.get(lage.folge[i] ?? "")];
    if (!von || !nach) continue;
    const huellen = lage.kaesten
      .filter((k) => k.id !== von.id && k.id !== nach.id)
      .map((k) => ({ x0: k.x - PFAD_ABSTAND, y0: k.y - PFAD_ABSTAND, x1: k.x + NETZ.breite + PFAD_ABSTAND, y1: k.y + NETZ.hoehe + PFAD_ABSTAND }));
    const punkte = umwegUm(mitte(von), mitte(nach), huellen);
    // Anfang und Ende rücken an die Kante des eigenen Kastens, gemessen zum jeweils nächsten Punkt der Linie.
    const kuerzen = (a: Punkt, b: Punkt): Punkt => {
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const k = Math.min(1, (NETZ.breite / 2 + 4) / Math.abs(dx || 1), (NETZ.hoehe / 2 + 4) / Math.abs(dy || 1));
      return [a[0] + dx * k, a[1] + dy * k];
    };
    const [p0, p1] = [punkte[0] as Punkt, punkte[1] as Punkt];
    const [q1, q0] = [punkte[punkte.length - 2] as Punkt, punkte[punkte.length - 1] as Punkt];
    // Anliegende Kästen: Bleibt nichts übrig, fehlt der Platz für eine Spitze.
    if (punkte.length === 2) {
      const [dx, dy] = [q0[0] - p0[0], q0[1] - p0[1]];
      const k = Math.min(1, (NETZ.breite / 2 + 4) / Math.abs(dx || 1), (NETZ.hoehe / 2 + 4) / Math.abs(dy || 1));
      if (k * 2 > 0.98) continue;
    }
    const innen = punkte.slice(1, -1);
    const kette = [kuerzen(p0, p1), ...innen, kuerzen(q0, q1)];
    const r = (v: number) => String(Math.round(v));
    strecken.push(`M${kette.map((q) => `${r(q[0])} ${r(q[1])}`).join("L")}`);
  }
  return strecken;
}
