/**
 * Ticket 762, gewünscht am 01.01.2027 vom Gründer: Bilder über die ganze Seite statt wiederholter kleiner Symbole. Jedes
 * ist gerechnet und bei jedem Aufruf gleich. Text steht zum Teil direkt darauf: Jede Farbe muss darum zur Schrift den
 * Kontrast 4,5 erreichen, test/themes.test.ts liest sie aus dem Bild. Nur Schatten tragen acht Stellen, sie sind fast durchsichtig.
 */
const BREITE = 1600;
const HOEHE = 1000;

const bild = (inhalt: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${String(BREITE)} ${String(HOEHE)}' width='${String(BREITE)}' height='${String(HOEHE)}' preserveAspectRatio='xMidYMid slice'>${inhalt}</svg>`).replaceAll("%20", " ")}") center/cover no-repeat`;

/** Zufall mit festem Anfang (mulberry32), damit das Bild immer gleich aussieht. */
function zufall(start: number): () => number {
  let a = start;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const n = (x: number) => String(Math.round(x));

/** Ein Seerosenteich aus kurzen Pinselstrichen: Himmel und Ufer spiegeln sich im Wasser, darauf Blätter und Blüten. */
export function seerosenteich(): string {
  const z = zufall(7);
  const zwischen = (a: number, b: number) => a + z() * (b - a);
  /** `anzahl` Striche in einem Feld, in vier Lagen je Farbe, damit sich die Farben gegenseitig überdecken. */
  const striche = (farben: string[], anzahl: number, feld: [number, number, number, number], laenge: [number, number], dicke: number, neigung = 0) => {
    const [x0, y0, x1, y1] = feld;
    let aus = "";
    for (let lage = 0; lage < 4; lage++)
      for (const farbe of farben) {
        let d = "";
        for (let i = 0; i < anzahl / farben.length / 4; i++) {
          const l = zwischen(...laenge);
          const w = neigung + zwischen(-0.16, 0.16);
          const [dx, dy] = [Math.cos(w) * l, Math.sin(w) * l];
          // Zwei Bögen hin und zurück: in der Mitte dick, an den Enden spitz, wie ein Pinsel, der aufsetzt und abhebt.
          const dick = dicke * zwischen(0.5, 1.15);
          const [mx, my, bogen] = [dx / 2, dy / 2, zwischen(-7, 7)];
          const [qx, qy] = [(-dy / l) * dick, (dx / l) * dick];
          d += `M${n(zwischen(x0, x1) - mx)} ${n(zwischen(y0, y1) - my)}q${n(mx * zwischen(0.4, 1) + qx)} ${n(my + bogen + qy)} ${n(dx)} ${n(dy)}q${n(-mx * zwischen(0.6, 1.5) - qx)} ${n(-my + bogen - qy)} ${n(-dx)} ${n(-dy)}`;
        }
        aus += `<path d='${d}' fill='${farbe}' stroke='${farbe}'/>`;
      }
    return aus;
  };
  const baender = [
    striche(["#b7d3a6", "#a5c99f", "#c9dba8", "#9fc6b2", "#dfe3b4", "#8fbf9a"], 620, [-40, -20, 1640, 210], [40, 90], 20, 0.25),
    striche(["#a9cfcf", "#b8cfe6", "#9fc8c0", "#c8cdea", "#bfe0d6", "#93bcd0"], 820, [-40, 190, 1640, 520], [60, 130], 17),
    striche(["#c3d3ee", "#d6cbea", "#efd3de", "#f7e2c8", "#b9d6e4", "#a9c0e6"], 900, [-40, 470, 1640, 800], [70, 150], 18),
    striche(["#a8c8e0", "#b3c4e6", "#a4ccc8", "#c4c3e6", "#b6dccb", "#94b9d6"], 720, [-40, 760, 1640, 1020], [70, 150], 20),
  ].join("");
  const weide = [60, 150, 230, 1330, 1420, 1500, 1570].map((x) => striche(["#a3c893", "#bcd79b", "#98c2a0"], 80, [x - 34, -30, x + 34, zwischen(260, 480)], [70, 130], 9, 1.52)).join("");
  let inseln = "";
  for (const [x, y, g] of [[250, 620, 1], [560, 420, 0.7], [1180, 560, 0.95], [900, 830, 1.25], [1440, 800, 1.1], [380, 890, 1.2], [820, 330, 0.5]] as const) {
    inseln += striche(["#9ccb97", "#b4d69a", "#8fc4a5", "#c9e0a6"], 110, [x - 130 * g, y - 26 * g, x + 130 * g, y + 30 * g], [44 * g, 84 * g], 15 * g);
    for (let b = 0; b < 4; b++) {
      const [bx, by] = [x + zwischen(-95, 95) * g, y + zwischen(-24, 14) * g];
      inseln += striche(["#eeb0c6", "#fbe6ee", "#f4c4d4", "#fbe3b2"], 20, [bx - 15 * g, by - 11 * g, bx + 15 * g, by + 8 * g], [10 * g, 22 * g], 9 * g, zwischen(-0.6, 0.6));
    }
  }
  return bild(`<rect width='1600' height='1000' fill='#bcd8d6'/><g stroke-width='3' stroke-linejoin='round'>${baender}${weide}${inseln}</g>`);
}

/** Strahlen aus der Mitte unten, davor Fächer in Stufen wie an einem Kino der 1920er-Jahre. */
export function strahlenfaecher(): string {
  const punkt = (x: number, y: number, r: number, w: number) => `${n(x + Math.cos(w) * r)} ${n(y - Math.sin(w) * r)}`;
  let strahlen = "";
  for (let i = 0; i < 24; i += 2) strahlen += `M800 1000L${punkt(800, 1000, 1500, (i * Math.PI) / 24)}L${punkt(800, 1000, 1500, ((i + 1) * Math.PI) / 24)}Z`;
  let linien = "";
  for (let i = 0; i <= 24; i++) linien += `M${punkt(800, 1000, 330, (i * Math.PI) / 24)}L${punkt(800, 1000, 1500, (i * Math.PI) / 24)}`;
  const faecher = (x: number, y: number, r: number) => {
    let d = "";
    for (let i = 1; i < 10; i++) d += `M${punkt(x, y, r * 0.34, (i * Math.PI) / 10)}L${punkt(x, y, r * 0.9, (i * Math.PI) / 10)}`;
    return `<circle cx='${n(x)}' cy='${n(y)}' r='${n(r)}' fill='#182238'/><g fill='none' stroke='#6a5527'><circle cx='${n(x)}' cy='${n(y)}' r='${n(r)}' stroke-width='5'/><circle cx='${n(x)}' cy='${n(y)}' r='${n(r * 0.9)}' stroke-width='2'/><circle cx='${n(x)}' cy='${n(y)}' r='${n(r * 0.34)}' stroke-width='4'/><path d='${d}' stroke-width='3'/></g>`;
  };
  let reihe = "";
  for (const x of [0, 400, 1200, 1600]) reihe += faecher(x, 1000, 210);
  return bild(`<rect width='1600' height='1000' fill='#111827'/><path d='${strahlen}' fill='#1a2540'/><path d='${linien}' stroke='#4d4023' stroke-width='2'/>${reihe}${faecher(800, 1000, 330)}`);
}

/** Hügel aus Papierbögen hintereinander, jeder wirft einen Schatten auf den nächsten. */
export function papierhuegel(): string {
  const z = zufall(23);
  const boegen = ["#fbd3b4", "#f5bda6", "#e6b0b4", "#c9b0cc", "#a9b6d6", "#9cc3cf"].map((farbe, i) => {
    const y = 360 + i * 112;
    let d = `M-60 1100V${n(y)}`;
    for (let x = -60; x < 1660; x += 430) {
      const h = 50 + z() * 90;
      d += `C${n(x + 110)} ${n(y - h)} ${n(x + 190)} ${n(y - h)} ${n(x + 225)} ${n(y - h / 3)}S${n(x + 350)} ${n(y + h / 2)} ${n(x + 430)} ${n(y)}`;
    }
    d += "V1100Z";
    const schatten = [26, 18, 11, 5].map((w) => `<path d='${d}' fill='none' stroke='#5b3f5a14' stroke-width='${String(w * 2)}'/>`).join("");
    return `${schatten}<path d='${d}' fill='${farbe}'/>`;
  }).join("");
  const sonne = [150, 138, 129].map((r) => `<circle cx='1180' cy='254' r='${String(r)}' fill='#5b3f5a12'/>`).join("");
  return bild(`<rect width='1600' height='1000' fill='#fdebd6'/>${sonne}<circle cx='1180' cy='246' r='126' fill='#ffd98f'/>${boegen}`);
}

/** Grosse Wellen mit Gischt vor einer Sonne, mit Konturen wie in einem japanischen Farbholzschnitt. */
export function holzschnittwelle(): string {
  const welle = (x: number, y: number, g: number, fuellung: string) => {
    const koerper = "M-420 900V340C-260 320 -150 200 -60 60C0 -40 110 -110 210 -84C280 -66 306 -8 270 34C262 4 228 -10 196 4C140 30 130 110 200 180C270 246 380 300 560 340V900Z";
    const rippen = "M-330 340C-190 300 -90 190 -14 74C36 2 110 -62 196 -58M-240 340C-120 300 -40 210 22 110C62 50 112 -8 176 -24M-150 340C-50 300 20 230 64 150C90 104 112 60 140 34M-60 340C20 310 70 260 104 200M40 340C90 320 130 290 152 250";
    const gischt = [[210, -86, 24], [248, -70, 22], [276, -42, 21], [288, -8, 20], [276, 26, 18], [250, 14, 15], [222, 0, 14], [170, -90, 21], [132, -78, 18], [304, 40, 10], [320, 4, 9], [314, -50, 9], [286, -88, 8], [300, 74, 7], [336, 40, 6]].map(([a, b, r]) => `<circle cx='${String(a)}' cy='${String(b)}' r='${String(r)}'/>`).join("");
    return `<g transform='translate(${n(x)} ${n(y)}) scale(${String(g)})' stroke='#7f9cb6' stroke-width='${(4 / g).toFixed(1)}' stroke-linejoin='round'><path d='${koerper}' fill='${fuellung}'/><path d='${rippen}' fill='none' stroke='#dfe8e6' stroke-width='${(9 / g).toFixed(1)}'/><g fill='#7f9cb6' stroke-width='${(8 / g).toFixed(1)}'>${gischt}</g><g fill='#f8f2e2' stroke='none'>${gischt}</g></g>`;
  };
  const wolken = "<g fill='#f6ecd4'><path d='M120 250h420a22 22 0 0 0 0 -44h-90a20 20 0 0 0 0 -40h-210a20 20 0 0 0 0 40h-120a22 22 0 0 0 0 44Z'/><path d='M1060 190h360a19 19 0 0 0 0 -38h-120a18 18 0 0 0 0 -36h-150a18 18 0 0 0 0 36h-90a19 19 0 0 0 0 38Z'/></g>";
  return bild(
    `<defs><linearGradient id='h' x2='0' y2='1'><stop stop-color='#a9c0cf'/><stop offset='.3' stop-color='#eadfc6'/><stop offset='1' stop-color='#efe4cb'/></linearGradient></defs>` +
      `<rect width='1600' height='1000' fill='url(#h)'/><circle cx='830' cy='360' r='150' fill='#eda793'/>${wolken}` +
      `${welle(1360, 640, 1, "#b7cddb")}${welle(620, 720, 1.05, "#a9c3d6")}${welle(-20, 700, 1.3, "#9ab8cf")}${welle(1180, 840, 1.25, "#9ab8cf")}${welle(420, 940, 1.1, "#8fb0ca")}`,
  );
}

/** Farbiges Glas in Bleifassung: ein verschobenes Gitter, jede Zelle in zwei Scheiben geteilt. */
export function glasfenster(): string {
  const z = zufall(41);
  const [spalten, zeilen] = [9, 6];
  const ecken = Array.from({ length: zeilen + 1 }, (_, y) =>
    Array.from({ length: spalten + 1 }, (_leer, x) => [
      (x / spalten) * BREITE + (x % spalten === 0 ? 0 : (z() - 0.5) * 120),
      (y / zeilen) * HOEHE + (y % zeilen === 0 ? 0 : (z() - 0.5) * 110),
    ] as const),
  );
  const farben = ["#1d3f6b", "#54245c", "#1b5148", "#64401a", "#6b2436", "#2b3377", "#245a68"];
  const glas = new Map<string, string>();
  let letzte = "";
  for (let y = 0; y < zeilen; y++)
    for (let x = 0; x < spalten; x++) {
      const [a, b, c, d] = [ecken[y]?.[x], ecken[y]?.[x + 1], ecken[y + 1]?.[x + 1], ecken[y + 1]?.[x]];
      if (!a || !b || !c || !d) continue;
      for (const scheibe of z() < 0.5 ? [[a, b, c], [a, c, d]] : [[a, b, d], [b, c, d]]) {
        const frei = farben.filter((f) => f !== letzte);
        letzte = frei[Math.floor(z() * frei.length)] ?? "";
        glas.set(letzte, `${glas.get(letzte) ?? ""}M${scheibe.map(([px, py]) => `${n(px)} ${n(py)}`).join("L")}Z`);
      }
    }
  const scheiben = [...glas].map(([farbe, d]) => `<path d='${d}' fill='${farbe}'/>`).join("");
  return bild(`<defs><radialGradient id='l' cx='.5' cy='.35' r='.75'><stop stop-color='#00000000'/><stop offset='1' stop-color='#00000073'/></radialGradient></defs><g stroke='#0a0b10' stroke-width='9' stroke-linejoin='round'>${scheiben}</g><rect width='1600' height='1000' fill='url(#l)'/>`);
}

/** Weiche Lichtflecken, die ineinander laufen. */
export const lichtflecken = (a: string, b: string, c: string, d: string) =>
  `radial-gradient(60% 70% at 12% 18%, ${a}, transparent), radial-gradient(55% 65% at 88% 12%, ${b}, transparent), radial-gradient(60% 70% at 80% 88%, ${c}, transparent), radial-gradient(60% 70% at 18% 90%, ${d}, transparent)`;

/** Wenige grosse, weich gedrückte Klumpen mit Licht oben und Schatten unten. */
export function knetklumpen(): string {
  const klumpen = (d: string, farbe: string, hell: string, tief: string) => {
    const id = `k${farbe.slice(1)}`;
    return `<radialGradient id='${id}' cx='.38' cy='.25' r='.7'><stop stop-color='${hell}'/><stop offset='1' stop-color='${farbe}'/></radialGradient><path d='${d}' fill='${tief}' transform='translate(0 20)'/><path d='${d}' fill='url(#${id})'/>`;
  };
  return bild(
    `<rect width='1600' height='1000' fill='#e3e6fb'/>` +
      klumpen("M-80 120C-40 -60 260 -110 400 20C520 130 440 330 280 350C90 380 -130 320 -80 120Z", "#ffc9d8", "#ffe2ea", "#f0b3c5") +
      klumpen("M1230 60C1330 -80 1640 -60 1690 120C1740 320 1560 420 1400 380C1230 340 1130 210 1230 60Z", "#bfe8d3", "#daf5e7", "#a5d6be") +
      klumpen("M1120 760C1220 620 1480 640 1560 780C1640 940 1500 1100 1320 1080C1130 1060 1030 900 1120 760Z", "#ffdf9e", "#ffeec9", "#efca82") +
      klumpen("M60 720C170 580 430 620 500 760C570 920 420 1060 240 1040C50 1020 -40 860 60 720Z", "#c5cdfb", "#dfe3fe", "#aeb7ee") +
      klumpen("M700 330C770 250 920 270 950 360C980 460 880 530 780 510C680 490 640 400 700 330Z", "#dcc6f5", "#ecdffb", "#c8afe6"),
  );
}
