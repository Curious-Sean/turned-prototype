import { OBSIDIAN_HEX } from "./hervorheben";
import { glasfenster, holzschnittwelle, knetklumpen, lichtflecken, papierhuegel, seerosenteich, strahlenfaecher } from "./themebilder";

/**
 * Ticket 748, entschieden am 31.12.2026 vom Gründer: Themes, die Lernende in Turnys Laden mit Socken kaufen. Jedes Theme
 * nennt wenige Grundfarben, `themeVariablen` leitet daraus die Farben aus `stil.css` ab. "Turned" ist `stil.css` selbst.
 *
 * `akzent` heisst in Turned auch "richtig" und "Fortschritt". Er ist darum nie rot oder orange, das prüft
 * test/themes.test.ts, ebenso den Kontrast der Schrift.
 */
export const THEME_GRUPPEN = ["ruhig", "kunst", "gemuetlich", "verspielt", "gaming", "technik", "sport", "hobbys", "klassisch"] as const;
export type ThemeGruppe = (typeof THEME_GRUPPEN)[number];

export const THEME_IDS = [
  "turned", "nacht", "weiss", "elfenbein", "salbei", "pflaume", "bergsee",
  "impressionismus", "holzschnitt", "papierschnitt", "artdeco", "buntglas", "milchglas", "knete", "plakat",
  "schnee", "rosengarten", "norwegerpulli", "herbstlaub", "abendrot", "waldhuette", "nordlicht", "kaminfeuer", "mitternachtstee",
  "lavendel", "kaugummi", "limonade", "pfefferminz", "tiefsee", "konfetti",
  "taschenkonsole", "arcade", "pixelwelt", "verlies", "drachenhort", "neonstadt",
  "schiefer", "terminal", "bernstein", "blaupause", "platine", "lochkarte",
  "fussballplatz", "hallenboden", "eisfeld", "laufbahn",
  "notenblatt", "schallplatte", "spielabend", "pfotenspur", "backstube", "weltreise", "sternwarte", "atelier", "formen", "bibliothek",
  "zeitung", "klartext", "schreibmaschine", "porzellan",
] as const;
export type ThemeId = (typeof THEME_IDS)[number];

/**
 * Ticket 762: Form von Kästen, Knöpfen und Titeln. Ohne sie gelten die Formen von "Turned". Alle Werte sind CSS, `ecken`
 * gilt der Reihe nach für kleine Teile, für Knöpfe und Felder und für Kästen.
 */
export interface Form {
  ecken: [klein: string, mittel: string, kasten: string];
  /** Rand der Kästen und Fenster. */
  rahmen: string;
  schatten: string;
  schattenKnopf: string;
  titel: { schrift?: string; staerke: number; weite?: string; gross?: true };
  /** So deckend sind Kästen in Prozent, dahinter scheint das Bild durch. */
  deckend?: number;
}

export interface Theme {
  gruppe: ThemeGruppe;
  /** Preis in Socken. */
  preis: number;
  dunkel?: true;
  /** Hintergrund der Seite, Karten, Felder, Ränder. */
  grund: string;
  flaeche: string;
  feld: string;
  rand: string;
  text: string;
  leise: string;
  akzent: string;
  /** Obere Leiste und Hauptknöpfe, die Schrift darauf ist hell. */
  kopf: string;
  warnung: string;
  fehler: string;
  orange: string;
  blau: string;
  lila: string;
  wolle: string;
  /** CSS-Hintergrund über `grund`. Fehlt er, ist der Hintergrund einfarbig. */
  muster?: string;
  /** `muster` ist ein Bild über die ganze Seite. Es bleibt beim Rollen stehen. */
  bild?: true;
  form?: Form;
  /** Titel in der Schrift mit fester Breite. */
  mono?: true;
}

const svg = (breite: number, hoehe: number, inhalt: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${String(breite)}' height='${String(hoehe)}'>${inhalt}</svg>`)}") 0 0/${String(breite)}px ${String(hoehe)}px`;

const punkte = (c: string) => `radial-gradient(${c} 1px, transparent 1px) 0 0/14px 14px`;
const strick = (c: string) => svg(16, 14, `<path d='M0 1 L8 9 L16 1 M0 8 L8 16 L16 8 M0 -6 L8 2 L16 -6' fill='none' stroke='${c}' stroke-width='2.2'/>`);
const karo = (c: string) => `repeating-linear-gradient(0deg, ${c}55 0 10px, transparent 10px 40px), repeating-linear-gradient(90deg, ${c}55 0 10px, transparent 10px 40px)`;
const gitter = (c: string, weite: number) => `linear-gradient(${c} 1px, transparent 1px) 0 0/${String(weite)}px ${String(weite)}px, linear-gradient(90deg, ${c} 1px, transparent 1px) 0 0/${String(weite)}px ${String(weite)}px`;
const zeilen = (c: string) => `linear-gradient(transparent 27px, ${c} 27px 28px) 0 0/100% 28px`;
const bildzeilen = (c: string) => `repeating-linear-gradient(${c} 0 1px, transparent 1px 4px)`;
const sterne = (c: string) => svg(120, 120, `<g fill='${c}'><circle cx='14' cy='22' r='1.3'/><circle cx='70' cy='12' r='.9'/><circle cx='98' cy='58' r='1.5'/><circle cx='40' cy='74' r='1'/><circle cx='78' cy='100' r='1.2'/><circle cx='18' cy='108' r='.8'/></g>`);
const tannen = (c: string) => svg(72, 64, `<g fill='${c}'><path d='M18 6 L27 20 H22 L30 32 H6 L14 20 H9Z M16.5 32h3v5h-3z'/><path d='M54 34 L61 45 H57 L64 55 H44 L51 45 H47Z M52.5 55h3v5h-3z'/></g>`);
const flocken = (c: string) => svg(80, 80, `<g stroke='${c}' stroke-width='1.3' stroke-linecap='round'><path d='M20 12v16M13 16l14 8M27 16l-14 8'/><path d='M60 53v12M54.8 56l10.4 6M65.2 56l-10.4 6'/></g>`);
const BLUETE = "<circle cy='-4' r='3'/><circle cx='4' cy='-1' r='3'/><circle cx='2.5' cy='3.5' r='3'/><circle cx='-2.5' cy='3.5' r='3'/><circle cx='-4' cy='-1' r='3'/>";
const blueten = (c: string) => svg(76, 76, `<g fill='${c}'><g transform='translate(18 20)'>${BLUETE}</g><g transform='translate(56 56) scale(.7)'>${BLUETE}</g></g>`);
const blasen = (c: string) => svg(90, 110, `<g fill='none' stroke='${c}' stroke-width='1.4'><circle cx='20' cy='28' r='8'/><circle cx='34' cy='52' r='4'/><circle cx='70' cy='74' r='11'/><circle cx='58' cy='20' r='3'/><circle cx='24' cy='94' r='5'/></g>`);
const zitronen = (c: string) => svg(84, 84, `<g fill='none' stroke='${c}' stroke-width='2'><g><circle cx='22' cy='22' r='12'/><path d='M22 12v20M13.5 17l17 10M30.5 17l-17 10'/></g><g transform='translate(42 42)'><circle cx='22' cy='22' r='9'/><path d='M22 14v16M15 18l14 8M29 18l-14 8'/></g></g>`);
const herzen = (c: string) => svg(64, 64, `<g fill='${c}'><path d='M16 24 C4 14 10 6 16 12 C22 6 28 14 16 24Z'/><path d='M48 54 C36 44 42 36 48 42 C54 36 60 44 48 54Z'/></g>`);
const konfetti = (a: string, b: string, c: string) => svg(96, 96, `<g stroke-width='4' stroke-linecap='round'><path d='M12 18l6 5M70 78l7-3' stroke='${a}'/><path d='M50 12l-3 7M24 64l7 2' stroke='${b}'/><path d='M80 34l-6 4M48 48l2 7M10 88l6-3' stroke='${c}'/></g>`);
const bloecke = (c: string) => svg(48, 48, `<g fill='${c}'><path d='M0 0h8v8H0zM16 8h8v8h-8zM32 0h8v8h-8zM8 24h8v8H8zM40 24h8v8h-8zM24 32h8v8h-8zM0 40h8v8H0z'/></g>`);
const mauer = (c: string) => svg(56, 40, `<path d='M0 .5h56M0 20.5h56M14 0v20M42 20v20' fill='none' stroke='${c}' stroke-width='2'/>`);
const leiterbahnen = (c: string) => svg(110, 90, `<g fill='none' stroke='${c}' stroke-width='1.6'><path d='M0 20h30l14 14h40M110 60H78L62 76H20M30 90V62'/><circle cx='87' cy='34' r='3'/><circle cx='17' cy='76' r='3'/><circle cx='30' cy='59' r='3'/></g>`);
const fliesen = (c: string) => svg(56, 56, `<g fill='none' stroke='${c}' stroke-width='1.4'><path d='M0 0h56v56H0z'/><path d='M28 10 L46 28 L28 46 L10 28Z'/><circle cx='28' cy='28' r='5'/></g>`);
const rauten = (c: string) => svg(40, 60, `<path d='M20 0 L40 30 L20 60 L0 30Z' fill='none' stroke='${c}' stroke-width='1.2'/>`);
const norweger = (a: string, b: string) => svg(24, 44, `<g fill='none' stroke='${a}' stroke-width='2'><path d='M0 9 L6 3 L12 9 L18 3 L24 9M0 31 L6 37 L12 31 L18 37 L24 31'/></g><g fill='${b}'><path d='M12 14 L17 20 L12 26 L7 20Z'/><circle cx='0' cy='20' r='1.8'/><circle cx='24' cy='20' r='1.8'/></g>`);
const wellen = (c: string) => svg(120, 60, `<path d='M0 14 Q30 2 60 14 T120 14M0 34 Q30 24 60 34 T120 34M0 52 Q30 45 60 52 T120 52' fill='none' stroke='${c}' stroke-width='1.4'/>`);
const schuppen = (c: string) => svg(32, 32, `<path d='M0 0 A16 16 0 0 0 32 0M-16 16 A16 16 0 0 0 16 16M16 16 A16 16 0 0 0 48 16' fill='none' stroke='${c}' stroke-width='1.6'/>`);
const streifen = (c: string) => `repeating-linear-gradient(135deg, ${c} 0 10px, transparent 10px 28px)`;
const notenlinien = (c: string) => svg(8, 72, `<path d='M0 16.5h8M0 24.5h8M0 32.5h8M0 40.5h8M0 48.5h8' fill='none' stroke='${c}' stroke-width='1'/>`);
const kartenfarben = (c: string) => svg(80, 80, `<g fill='${c}'><path d='M20 28 C8 18 14 10 20 16 C26 10 32 18 20 28Z'/><path d='M60 10 L67 20 L60 30 L53 20Z'/><g transform='translate(20 60)'><path d='M0 -9 C12 1 6 9 0 3 C-6 9 -12 1 0 -9Z M-2 9 L0 2 L2 9Z'/></g><g transform='translate(60 60)'><circle cy='-4' r='3.6'/><circle cx='-4' cy='2' r='3.6'/><circle cx='4' cy='2' r='3.6'/><path d='M-2 9 L0 1 L2 9Z'/></g></g>`);
const lochreihen = (c: string) => svg(36, 40, `<g fill='${c}'><path d='M4 6h5v12H4zM16 6h5v12h-5zM16 26h5v12h-5zM28 26h5v12h-5z'/></g>`);
const PFOTE = "<ellipse cy='4' rx='6' ry='5'/><circle cx='-7' cy='-2' r='2.4'/><circle cx='-2.6' cy='-6' r='2.6'/><circle cx='2.6' cy='-6' r='2.6'/><circle cx='7' cy='-2' r='2.4'/>";
const pfoten = (c: string) => svg(84, 84, `<g fill='${c}'><g transform='translate(22 24) rotate(18)'>${PFOTE}</g><g transform='translate(60 62) rotate(-14)'>${PFOTE}</g></g>`);
const laub = (a: string, b: string) => svg(90, 90, `<g transform='translate(24 26) rotate(35)'><path d='M0 -13 Q11 0 0 13 Q-11 0 0 -13Z' fill='${a}'/><path d='M0 -8V18' stroke='${b}' stroke-width='1.4'/></g><g transform='translate(66 62) rotate(-50)'><path d='M0 -13 Q11 0 0 13 Q-11 0 0 -13Z' fill='${b}'/><path d='M0 -8V18' stroke='${a}' stroke-width='1.4'/></g>`);
/** Gemähte Streifen, Mittellinie und Mittelkreis, das Feld wiederholt sich alle 480 Pixel. */
const fussballfeld = (a: string, b: string) => svg(480, 480, `<path d='M0 0h60v480H0zM120 0h60v480h-60zM240 0h60v480h-60zM360 0h60v480h-60z' fill='${a}'/><g fill='none' stroke='${b}' stroke-width='3'><path d='M0 240H480'/><circle cx='240' cy='240' r='80'/></g><circle cx='240' cy='240' r='5' fill='${b}'/>`);
const dielen = (a: string) => svg(160, 48, `<path d='M0 .5H160M0 16.5H160M0 32.5H160M50 0V16M120 16V32M24 32V48' fill='none' stroke='${a}' stroke-width='1.4'/>`);
const bahnen = (c: string) => `repeating-linear-gradient(90deg, ${c} 0 2px, transparent 2px 56px)`;
const eislinien = (rot: string, blau: string, spur: string) => svg(360, 260, `<path d='M60 0V260' stroke='${blau}' stroke-width='6'/><path d='M240 0V260' stroke='${rot}' stroke-width='4'/><path d='M90 40 Q150 70 210 50M270 190 Q310 150 350 170M100 210 Q140 190 190 220' fill='none' stroke='${spur}' stroke-width='1.6'/>`);
const guetzli = (c: string) => svg(80, 80, `<g fill='none' stroke='${c}' stroke-width='2'><path d='M20 8 L23.5 15 L31 16 L25.5 21.5 L27 29 L20 25.5 L13 29 L14.5 21.5 L9 16 L16.5 15Z'/><circle cx='60' cy='58' r='11'/></g><g fill='${c}'><circle cx='57' cy='55' r='1.8'/><circle cx='64' cy='57' r='1.8'/><circle cx='59' cy='62' r='1.8'/></g>`);
const hoehenlinien = (c: string) => svg(160, 140, `<g fill='none' stroke='${c}' stroke-width='1.4'><path d='M40 70 Q36 40 70 36 Q112 34 116 66 Q118 100 80 104 Q44 106 40 70Z'/><path d='M54 70 Q52 50 72 48 Q100 47 102 68 Q102 90 80 92 Q56 92 54 70Z'/><path d='M68 70 Q68 60 78 60 Q88 61 88 70 Q87 80 78 80 Q69 80 68 70Z'/><path d='M0 20 Q30 6 60 12 T160 20M0 126 Q50 120 90 128 T160 126' /></g>`);
const sternbilder = (c: string, linie: string) => svg(200, 180, `<path d='M24 40 L58 26 L92 48 L128 40 L150 66M40 130 L78 116 L104 140 L80 160Z' fill='none' stroke='${linie}' stroke-width='1'/><g fill='${c}'><circle cx='24' cy='40' r='2'/><circle cx='58' cy='26' r='1.6'/><circle cx='92' cy='48' r='2.2'/><circle cx='128' cy='40' r='1.5'/><circle cx='150' cy='66' r='2'/><circle cx='40' cy='130' r='1.6'/><circle cx='78' cy='116' r='2'/><circle cx='104' cy='140' r='1.6'/><circle cx='80' cy='160' r='2'/><circle cx='176' cy='124' r='1'/><circle cx='168' cy='18' r='1'/></g>`);
const rillen = (c: string) => svg(220, 220, `<g fill='none' stroke='${c}' stroke-width='1.4'><circle cx='110' cy='110' r='100'/><circle cx='110' cy='110' r='88'/><circle cx='110' cy='110' r='76'/><circle cx='110' cy='110' r='64'/><circle cx='110' cy='110' r='52'/></g><circle cx='110' cy='110' r='30' fill='${c}'/>`);
const formen = (a: string, b: string, c: string) => svg(140, 140, `<circle cx='32' cy='34' r='16' fill='${a}'/><path d='M84 48 L102 16 L120 48Z' fill='${b}'/><path d='M18 84h30v30H18z' fill='${c}'/><path d='M84 114 A18 18 0 0 1 120 114Z' fill='${a}'/>`);
const farbtupfer = (a: string, b: string, c: string) => svg(150, 130, `<path d='M20 30 Q30 12 44 24 Q58 34 42 44 Q26 50 20 30Z' fill='${a}'/><path d='M96 20 Q112 14 116 30 Q114 44 100 40 Q88 34 96 20Z' fill='${b}'/><path d='M64 86 Q84 72 92 90 Q94 106 76 106 Q58 104 64 86Z' fill='${c}'/><path d='M14 104 Q26 92 34 104 Q34 116 22 116Z' fill='${b}'/><path d='M124 84 Q138 78 138 92 Q132 102 124 96Z' fill='${a}'/>`);

export const THEMES: Record<ThemeId, Theme> = {
  // Die Farben aus `stil.css`, hier nur für die Miniaturansicht.
  turned: { gruppe: "ruhig", preis: 0, grund: "#e9e5db", flaeche: "#f7f5ef", feld: "#ffffff", rand: "#d2ccbd", text: "#1f1d18", leise: "#6b665a", akzent: "#00a676", kopf: "#0f2e27", warnung: "#d97706", fehler: "#b91c1c", orange: "#e8590c", blau: "#2f6db5", lila: "#9a4377", wolle: "#e07a5f", muster: punkte("#d2ccbd") },
  nacht: { gruppe: "ruhig", preis: 5, dunkel: true, grund: "#15201d", flaeche: "#1e2b27", feld: "#263530", rand: "#40524b", text: "#e8e4d8", leise: "#a9b3a9", akzent: "#3ecf9b", kopf: "#1f5a4b", warnung: "#e5a94e", fehler: "#f08a80", orange: "#f0945c", blau: "#7fb0e6", lila: "#d58fb8", wolle: "#e07a5f" },
  weiss: { gruppe: "ruhig", preis: 15, grund: "#ffffff", flaeche: "#ffffff", feld: "#ffffff", rand: "#d6d6d6", text: "#1a1a1a", leise: "#666666", akzent: "#3b7a57", kopf: "#222222", warnung: "#b26a00", fehler: "#c0322b", orange: "#cf5a14", blau: "#2f6db5", lila: "#87509e", wolle: "#8c8c8c" },
  // Ivory aus LearnHarness.
  elfenbein: { gruppe: "ruhig", preis: 15, grund: "#f0eee6", flaeche: "#faf9f5", feld: "#ffffff", rand: "#d8d4c6", text: "#3d3d3a", leise: "#83827d", akzent: "#3f8f6b", kopf: "#7a4331", warnung: "#b8822a", fehler: "#c43d3d", orange: "#d97757", blau: "#3266c9", lila: "#8a5cb5", wolle: "#d97757" },
  // Pastel aus LearnHarness.
  salbei: { gruppe: "ruhig", preis: 15, grund: "#dfe5d8", flaeche: "#f2f0e8", feld: "#fbfaf5", rand: "#c6ccba", text: "#4a4842", leise: "#77746a", akzent: "#4f8a46", kopf: "#4a6b4a", warnung: "#b8862c", fehler: "#c0533f", orange: "#b8623b", blau: "#3b6790", lila: "#8a5cb5", wolle: "#8fae86" },
  // Nach Rosé Pine, der Grund röter als dort.
  pflaume: { gruppe: "ruhig", preis: 25, dunkel: true, grund: "#26192b", flaeche: "#312138", feld: "#3c2a45", rand: "#5b4366", text: "#e0def4", leise: "#908caa", akzent: "#9ccfd8", kopf: "#6b3f5c", warnung: "#f6c177", fehler: "#eb6f92", orange: "#ea9a97", blau: "#7fb4dc", lila: "#c4a7e7", wolle: "#ebbcba" },
  bergsee: { gruppe: "ruhig", preis: 25, grund: "#cfe9ea", flaeche: "#eef8f8", feld: "#ffffff", rand: "#a9cfd2", text: "#173238", leise: "#4d6a70", akzent: "#1f8a5b", kopf: "#14505c", warnung: "#a86a0a", fehler: "#bf3a30", orange: "#cc5f1f", blau: "#2463a8", lila: "#85509c", wolle: "#3c9aa8", muster: wellen("#bcdfe1") },

  impressionismus: {
    gruppe: "kunst", preis: 60, grund: "#bcd8d6", flaeche: "#fbf8f1", feld: "#fffefb", rand: "#cdd3c6", text: "#23303a", leise: "#56646b", akzent: "#2f7f6a", kopf: "#3d4f86", warnung: "#9a6408", fehler: "#b3323f", orange: "#c4581f", blau: "#3a64a8", lila: "#8a5298", wolle: "#e79ab4", muster: seerosenteich(), bild: true,
    form: { ecken: ["5px", "9px", "16px 20px 15px 22px"], rahmen: "0 solid transparent", schatten: "0 2px 3px #3a4f6b2e, 0 10px 26px #3a4f6b30", schattenKnopf: "0 1px 3px #3a4f6b3d", titel: { schrift: '"Caveat"', staerke: 600 } },
  },
  holzschnitt: {
    gruppe: "kunst", preis: 60, grund: "#efe4cb", flaeche: "#fbf4e2", feld: "#fffbf0", rand: "#b9b29a", text: "#14263c", leise: "#4c5a68", akzent: "#2b7a72", kopf: "#1f3d63", warnung: "#8f5c00", fehler: "#ab2f24", orange: "#bb4c1a", blau: "#28589a", lila: "#7a4782", wolle: "#d8573f", muster: holzschnittwelle(), bild: true,
    form: { ecken: ["1px", "2px", "2px"], rahmen: "2px solid #1f3d63", schatten: "inset 0 0 0 3px #fbf4e2, inset 0 0 0 4px #1f3d6355", schattenKnopf: "none", titel: { staerke: 700, weite: ".03em" } },
  },
  papierschnitt: {
    gruppe: "kunst", preis: 60, grund: "#fdebd6", flaeche: "#fffaf3", feld: "#ffffff", rand: "#e2cdbd", text: "#35263a", leise: "#6a5768", akzent: "#24806f", kopf: "#5a3f73", warnung: "#9a6000", fehler: "#b52f3a", orange: "#c5541c", blau: "#3462a4", lila: "#8b4b93", wolle: "#f08a6c", muster: papierhuegel(), bild: true,
    form: { ecken: ["6px", "10px", "14px"], rahmen: "0 solid transparent", schatten: "0 1px 1px #5b3f5a33, 0 4px 5px #5b3f5a29, 0 12px 14px #5b3f5a26", schattenKnopf: "0 1px 1px #5b3f5a33, 0 3px 4px #5b3f5a2b", titel: { staerke: 800, weite: "-.01em" } },
  },
  artdeco: {
    gruppe: "kunst", preis: 60, dunkel: true, grund: "#111827", flaeche: "#182034", feld: "#202a42", rand: "#5d5233", text: "#f6ecd2", leise: "#c9bd9c", akzent: "#6fd3b4", kopf: "#6d5214", warnung: "#f2c75c", fehler: "#ff958c", orange: "#f5a262", blau: "#90bbf0", lila: "#d9a5e2", wolle: "#d9b04c", muster: strahlenfaecher(), bild: true,
    form: { ecken: ["0", "0", "0"], rahmen: "4px double #c9a24a", schatten: "none", schattenKnopf: "0 0 0 1px #c9a24a", titel: { schrift: '"Josefin Sans"', staerke: 400, weite: ".1em", gross: true } },
  },
  buntglas: {
    gruppe: "kunst", preis: 60, dunkel: true, grund: "#15172a", flaeche: "#1b1d30", feld: "#26293f", rand: "#4f5374", text: "#f5f1e6", leise: "#bdbad0", akzent: "#63dcae", kopf: "#7a2744", warnung: "#ffd166", fehler: "#ff9a94", orange: "#ffab70", blau: "#8fc0ff", lila: "#e0a8f0", wolle: "#ffc145", muster: glasfenster(), bild: true,
    form: { ecken: ["3px", "5px", "26px 26px 4px 4px"], rahmen: "3px solid #0a0b10", schatten: "0 0 0 2px #7d7f97, 0 0 0 5px #0a0b10", schattenKnopf: "0 0 0 2px #0a0b10", titel: { staerke: 600, weite: ".02em" } },
  },
  milchglas: {
    gruppe: "kunst", preis: 60, grund: "#e6ebfb", flaeche: "#f7f8fe", feld: "#ffffff", rand: "#c6cbe6", text: "#1f2140", leise: "#555a7c", akzent: "#14807c", kopf: "#4338a0", warnung: "#956000", fehler: "#b92c48", orange: "#c2511f", blau: "#2c5fc0", lila: "#8a44a8", wolle: "#b79cff", muster: lichtflecken("#c9b8ff", "#a8dcff", "#ffc2de", "#b6f0dc"), bild: true,
    form: { ecken: ["8px", "12px", "22px"], rahmen: "1px solid #ffffff", schatten: "0 10px 34px #4338a026", schattenKnopf: "0 2px 8px #4338a01f", titel: { staerke: 300, weite: "-.02em" }, deckend: 58 },
  },
  knete: {
    gruppe: "kunst", preis: 40, grund: "#e3e6fb", flaeche: "#fafaff", feld: "#ffffff", rand: "#cfd2ee", text: "#2d2a4a", leise: "#615e82", akzent: "#1a8467", kopf: "#5a45b0", warnung: "#9a6200", fehler: "#bd2f4c", orange: "#c8561f", blau: "#2f62bd", lila: "#9046a8", wolle: "#ff9db8", muster: knetklumpen(), bild: true,
    form: { ecken: ["10px", "16px", "30px"], rahmen: "0 solid transparent", schatten: "inset 0 -7px 10px #8f93d433, inset 0 7px 8px #ffffff, 0 12px 22px #6a6fb833", schattenKnopf: "inset 0 -4px 5px #5a5fa82e, inset 0 3px 4px #ffffffb3, 0 4px 7px #6a6fb838", titel: { staerke: 800, weite: "-.02em" } },
  },
  plakat: {
    gruppe: "kunst", preis: 40, grund: "#ffd43b", flaeche: "#ffffff", feld: "#ffffff", rand: "#9a937c", text: "#111111", leise: "#4a4535", akzent: "#0b7a4b", kopf: "#111111", warnung: "#8a5200", fehler: "#b3141c", orange: "#b8430a", blau: "#1c4fc4", lila: "#7a2f9a", wolle: "#ff5a36",
    form: { ecken: ["0", "0", "0"], rahmen: "3px solid #111111", schatten: "7px 7px 0 #111111", schattenKnopf: "3px 3px 0 #111111", titel: { staerke: 800, weite: "-.01em", gross: true } },
  },

  schnee: { gruppe: "gemuetlich", preis: 15, grund: "#eef1f4", flaeche: "#fbfcfd", feld: "#ffffff", rand: "#ccd3da", text: "#22262b", leise: "#626a73", akzent: "#3f7fb5", kopf: "#33414f", warnung: "#a8680f", fehler: "#c03a3a", orange: "#d2601a", blau: "#2f6db5", lila: "#87509e", wolle: "#8fb8d8", muster: flocken("#d8dfe6") },
  // Rosé Pine Dawn.
  rosengarten: { gruppe: "gemuetlich", preis: 25, grund: "#f2e9e1", flaeche: "#faf4ed", feld: "#fffaf3", rand: "#dcd2cd", text: "#575279", leise: "#797593", akzent: "#56949f", kopf: "#8a4b61", warnung: "#ea9d34", fehler: "#b4637a", orange: "#d7827e", blau: "#286983", lila: "#907aa9", wolle: "#d7827e", muster: blueten("#ecd9d3") },
  norwegerpulli: { gruppe: "gemuetlich", preis: 40, grund: "#f6efe2", flaeche: "#fdf9f1", feld: "#ffffff", rand: "#dccdb8", text: "#2e2320", leise: "#6e5d55", akzent: "#2f7d6b", kopf: "#8c2f39", warnung: "#a86a10", fehler: "#b3312b", orange: "#c75a22", blau: "#34618f", lila: "#84507a", wolle: "#b23a48", muster: norweger("#e3b9ae", "#b9c6d3") },
  herbstlaub: { gruppe: "gemuetlich", preis: 25, grund: "#efdcb8", flaeche: "#fbf3e1", feld: "#fffbf2", rand: "#d6ba86", text: "#3a2614", leise: "#735a3e", akzent: "#5d7f1f", kopf: "#7a3b12", warnung: "#a86400", fehler: "#b32a22", orange: "#d2601a", blau: "#33658f", lila: "#8a4a6b", wolle: "#c8591e", muster: laub("#e9c083", "#dfa56f") },
  abendrot: { gruppe: "gemuetlich", preis: 40, grund: "#fbdcc4", flaeche: "#fff3e8", feld: "#fffaf5", rand: "#e9b99a", text: "#40222f", leise: "#7a5560", akzent: "#0f8577", kopf: "#5c2a4f", warnung: "#b06a00", fehler: "#c22b2b", orange: "#d9591c", blau: "#2f68b0", lila: "#93479e", wolle: "#f28f5c", muster: "linear-gradient(#ffe9bf 0%, transparent 40%, #f6b3ad99 100%)" },
  // Everforest.
  waldhuette: { gruppe: "gemuetlich", preis: 40, dunkel: true, grund: "#232a2e", flaeche: "#2d353b", feld: "#343f44", rand: "#4f585e", text: "#d3c6aa", leise: "#9da9a0", akzent: "#a7c080", kopf: "#4d6447", warnung: "#dbbc7f", fehler: "#e67e80", orange: "#e69875", blau: "#7fbbb3", lila: "#d699b6", wolle: "#e69875", muster: tannen("#2b3438") },
  // Nord.
  nordlicht: { gruppe: "gemuetlich", preis: 40, dunkel: true, grund: "#2e3440", flaeche: "#3b4252", feld: "#434c5e", rand: "#5a657b", text: "#eceff4", leise: "#c0c8d6", akzent: "#88c0d0", kopf: "#415e80", warnung: "#ebcb8b", fehler: "#e58a93", orange: "#d08770", blau: "#81a1c1", lila: "#b48ead", wolle: "#88c0d0", muster: `linear-gradient(165deg, #8fbcbb44, transparent 45%, #a3be8c33 70%, transparent), ${sterne("#505c72")}` },
  // Gruvbox.
  kaminfeuer: { gruppe: "gemuetlich", preis: 60, dunkel: true, grund: "#1d2021", flaeche: "#282828", feld: "#32302f", rand: "#504945", text: "#ebdbb2", leise: "#a89984", akzent: "#b8bb26", kopf: "#8a3d14", warnung: "#fabd2f", fehler: "#fb6a55", orange: "#fe8019", blau: "#83a598", lila: "#d3869b", wolle: "#cc4b2c", muster: karo("#45241a") },
  // Catppuccin Mocha.
  mitternachtstee: { gruppe: "gemuetlich", preis: 60, dunkel: true, grund: "#181825", flaeche: "#1e1e2e", feld: "#313244", rand: "#45475a", text: "#cdd6f4", leise: "#a6adc8", akzent: "#94e2d5", kopf: "#5d478c", warnung: "#f9e2af", fehler: "#f38ba8", orange: "#fab387", blau: "#89b4fa", lila: "#cba6f7", wolle: "#cba6f7", muster: sterne("#4b486a") },

  // Catppuccin Latte.
  lavendel: { gruppe: "verspielt", preis: 25, grund: "#e6e9ef", flaeche: "#eff1f5", feld: "#ffffff", rand: "#ccd0da", text: "#4c4f69", leise: "#6c6f85", akzent: "#7a4fd8", kopf: "#5f3f9c", warnung: "#df8e1d", fehler: "#d20f39", orange: "#fe640b", blau: "#1e66f5", lila: "#d65bb5", wolle: "#a98be0", muster: strick("#dadeea") },
  kaugummi: { gruppe: "verspielt", preis: 25, grund: "#ffe3ee", flaeche: "#fff5f9", feld: "#ffffff", rand: "#f2bcd1", text: "#4a2338", leise: "#865a70", akzent: "#129c8c", kopf: "#b02a6b", warnung: "#c77d0a", fehler: "#c4231f", orange: "#e8622a", blau: "#3a70c9", lila: "#9250c4", wolle: "#ff7eb0", muster: herzen("#ffd0e2") },
  limonade: { gruppe: "verspielt", preis: 25, grund: "#fdf3c4", flaeche: "#fffbea", feld: "#ffffff", rand: "#e6d48c", text: "#3d3410", leise: "#75693a", akzent: "#3f9142", kopf: "#2f6b3c", warnung: "#c98a00", fehler: "#c93a2b", orange: "#e8702a", blau: "#2f74b5", lila: "#94549a", wolle: "#f2b81f", muster: zitronen("#f3df8a") },
  pfefferminz: { gruppe: "verspielt", preis: 25, grund: "#d3f1e3", flaeche: "#f1fbf6", feld: "#ffffff", rand: "#a5d6bf", text: "#16352a", leise: "#4b6e60", akzent: "#0b8a63", kopf: "#a82a52", warnung: "#a86f00", fehler: "#c22a2a", orange: "#d9601f", blau: "#2a6cb8", lila: "#8c4fb0", wolle: "#f06a8c", muster: streifen("#c2e9d7") },
  tiefsee: { gruppe: "verspielt", preis: 40, dunkel: true, grund: "#0b2538", flaeche: "#12344d", feld: "#1a4261", rand: "#2f5f82", text: "#e2f1f8", leise: "#a5c4d4", akzent: "#4fd6c4", kopf: "#1b6485", warnung: "#ffd166", fehler: "#ff8f85", orange: "#ff9f6b", blau: "#74b9f2", lila: "#d9a0e6", wolle: "#ff8a70", muster: blasen("#1d4561") },
  konfetti: { gruppe: "verspielt", preis: 40, grund: "#f4f1fb", flaeche: "#ffffff", feld: "#ffffff", rand: "#d5cdea", text: "#2b2440", leise: "#6a6283", akzent: "#0f9b7a", kopf: "#4b3a9e", warnung: "#d08700", fehler: "#cf2f45", orange: "#ec6a2c", blau: "#2f74d0", lila: "#b04cc0", wolle: "#ff9f1c", muster: konfetti("#ffc46b", "#8fd9c4", "#d9a8ee") },

  taschenkonsole: { gruppe: "gaming", preis: 25, grund: "#c3cf9a", flaeche: "#dbe4b8", feld: "#e8efca", rand: "#9dac72", text: "#1c2e14", leise: "#4a5c36", akzent: "#3b7d2b", kopf: "#2c4a22", warnung: "#9a6400", fehler: "#a82a20", orange: "#b8501a", blau: "#2c5f8f", lila: "#7c3f78", wolle: "#5a7a3a", muster: gitter("#b8c58e", 4), mono: true },
  arcade: { gruppe: "gaming", preis: 40, dunkel: true, grund: "#24124d", flaeche: "#1a0d3a", feld: "#2b1a57", rand: "#5b3fa0", text: "#f0ecff", leise: "#bdb2e0", akzent: "#2be3a0", kopf: "#7a1f8f", warnung: "#ffd23f", fehler: "#ff6b7f", orange: "#ff914d", blau: "#5fb4ff", lila: "#ef7fe8", wolle: "#ffd23f", muster: gitter("#3a2170", 32), mono: true },
  pixelwelt: { gruppe: "gaming", preis: 40, grund: "#a9d3ee", flaeche: "#f3ead6", feld: "#fffaf0", rand: "#c6ae86", text: "#33261a", leise: "#6e5a42", akzent: "#4b9a34", kopf: "#6b4a2b", warnung: "#c78500", fehler: "#bf3126", orange: "#d9642a", blau: "#2c6fae", lila: "#8a4fa0", wolle: "#5aa83f", muster: bloecke("#b9dcf2"), mono: true },
  verlies: { gruppe: "gaming", preis: 40, dunkel: true, grund: "#1f1e22", flaeche: "#2a282e", feld: "#35323a", rand: "#544f5c", text: "#e6dfd0", leise: "#aca496", akzent: "#7fc97a", kopf: "#5c3a5e", warnung: "#f0b849", fehler: "#f07a6a", orange: "#f28c4a", blau: "#7fa8dc", lila: "#c994dc", wolle: "#f0b849", muster: mauer("#2a282f") },
  drachenhort: { gruppe: "gaming", preis: 60, dunkel: true, grund: "#241012", flaeche: "#31181b", feld: "#3e2024", rand: "#6b3a3f", text: "#f3e3d3", leise: "#c9aa9c", akzent: "#5fd6a8", kopf: "#7a5a12", warnung: "#f2c94c", fehler: "#ff9d94", orange: "#f5a262", blau: "#8fbdf0", lila: "#dba6e8", wolle: "#e0b040", muster: schuppen("#3d1c20") },
  neonstadt: { gruppe: "gaming", preis: 60, dunkel: true, grund: "#0c0f1e", flaeche: "#141931", feld: "#1d2444", rand: "#3a4478", text: "#e6ecff", leise: "#a3afd9", akzent: "#22d3ee", kopf: "#8c1d62", warnung: "#fcd34d", fehler: "#ff6f86", orange: "#ff9457", blau: "#7aa2ff", lila: "#f58adf", wolle: "#ff4fa3", muster: `linear-gradient(transparent 55%, #3b0f4a88), ${bildzeilen("#ffffff0a")}` },

  // One Dark.
  schiefer: { gruppe: "technik", preis: 25, dunkel: true, grund: "#1e222a", flaeche: "#282c34", feld: "#31363f", rand: "#4a505b", text: "#d3d8e2", leise: "#a0a8b7", akzent: "#98c379", kopf: "#34587d", warnung: "#e7c787", fehler: "#e87f87", orange: "#e59a6a", blau: "#61afef", lila: "#c882e7", wolle: "#61afef" },
  terminal: { gruppe: "technik", preis: 40, dunkel: true, grund: "#050a06", flaeche: "#0b140d", feld: "#122016", rand: "#28452f", text: "#b9f5c4", leise: "#7fb58b", akzent: "#3df06a", kopf: "#145226", warnung: "#ffcf4a", fehler: "#ff7a6b", orange: "#ffa04a", blau: "#6fc3ff", lila: "#dd9cf0", wolle: "#3df06a", muster: bildzeilen("#0c160e"), mono: true },
  bernstein: { gruppe: "technik", preis: 40, dunkel: true, grund: "#0f0a03", flaeche: "#181005", feld: "#22180a", rand: "#4a3716", text: "#ffc266", leise: "#c2924a", akzent: "#b6e354", kopf: "#6b4208", warnung: "#fff07a", fehler: "#ff7a6b", orange: "#ff9a4a", blau: "#7cc4f5", lila: "#e0a0e8", wolle: "#ffb000", muster: bildzeilen("#1a1206"), mono: true },
  blaupause: { gruppe: "technik", preis: 40, dunkel: true, grund: "#123a66", flaeche: "#184779", feld: "#20558c", rand: "#4a7db3", text: "#f0f6fc", leise: "#bdd3e8", akzent: "#8be0f0", kopf: "#0c2a4c", warnung: "#ffd97a", fehler: "#ffb0a8", orange: "#ffb98a", blau: "#a8cdf7", lila: "#e5b8f0", wolle: "#f0f6fc", muster: gitter("#1d497a", 24), mono: true },
  platine: { gruppe: "technik", preis: 40, dunkel: true, grund: "#08281f", flaeche: "#0e362a", feld: "#154536", rand: "#2f6a55", text: "#e4f2ea", leise: "#a3c6b6", akzent: "#5fe0a0", kopf: "#6b5312", warnung: "#f2c94c", fehler: "#ff958a", orange: "#f5a262", blau: "#86c0f0", lila: "#d6a6e8", wolle: "#d9a441", muster: leiterbahnen("#14483a") },
  lochkarte: { gruppe: "technik", preis: 25, grund: "#eedfae", flaeche: "#fbf5df", feld: "#fffdf4", rand: "#cdb878", text: "#2a2413", leise: "#665a35", akzent: "#1f7a6a", kopf: "#2f4654", warnung: "#94600a", fehler: "#ad2f22", orange: "#bd5418", blau: "#2c5f93", lila: "#7f4775", wolle: "#2f7f8c", muster: lochreihen("#dfcd92"), mono: true },

  fussballplatz: { gruppe: "sport", preis: 40, grund: "#a9d48c", flaeche: "#f1f8ea", feld: "#ffffff", rand: "#8fbd72", text: "#17300f", leise: "#48613c", akzent: "#2a7a2f", kopf: "#1c3f6e", warnung: "#9a6000", fehler: "#b3261e", orange: "#c4531a", blau: "#255f9e", lila: "#7d468c", wolle: "#d8433b", muster: fussballfeld("#9fcc81", "#ffffffb0") },
  hallenboden: { gruppe: "sport", preis: 25, grund: "#e5b778", flaeche: "#fdf4e6", feld: "#fffbf4", rand: "#cf9f5f", text: "#33200e", leise: "#6f5335", akzent: "#1f7a68", kopf: "#8f3a0e", warnung: "#985c00", fehler: "#b0261f", orange: "#c4500f", blau: "#2a5f9e", lila: "#7d4489", wolle: "#e0701c", muster: dielen("#d2a261") },
  eisfeld: { gruppe: "sport", preis: 25, grund: "#e2f0f8", flaeche: "#fafdff", feld: "#ffffff", rand: "#b4d0e0", text: "#13263a", leise: "#506678", akzent: "#1c7f94", kopf: "#1a4d8f", warnung: "#9a6200", fehler: "#b8232f", orange: "#c4541a", blau: "#1f5cb0", lila: "#7f489a", wolle: "#d2333f", muster: eislinien("#eba3a8", "#a9c4ec", "#c6dfec") },
  laufbahn: { gruppe: "sport", preis: 25, grund: "#d28774", flaeche: "#fdf2ee", feld: "#fffaf8", rand: "#dba594", text: "#36160f", leise: "#74493e", akzent: "#1d7f5c", kopf: "#4a1f2c", warnung: "#955a00", fehler: "#ab1f1f", orange: "#bf4a14", blau: "#295c9c", lila: "#7f4183", wolle: "#2f6fb5", muster: bahnen("#e9b9ac") },

  notenblatt: { gruppe: "hobbys", preis: 25, grund: "#f8f5ec", flaeche: "#fffdf8", feld: "#ffffff", rand: "#cfc8b8", text: "#1c1a17", leise: "#5e5a52", akzent: "#2e7d5b", kopf: "#5a1f2e", warnung: "#a3680c", fehler: "#b3261e", orange: "#c4581c", blau: "#2c5f9e", lila: "#7d4a8f", wolle: "#8c2f3f", muster: notenlinien("#d6d0c2") },
  schallplatte: { gruppe: "hobbys", preis: 40, dunkel: true, grund: "#17130f", flaeche: "#231d18", feld: "#2f2721", rand: "#54473c", text: "#f4e9d8", leise: "#bcab96", akzent: "#5cc4b4", kopf: "#8a3320", warnung: "#f0b95a", fehler: "#ff8d80", orange: "#f59a5c", blau: "#8fb8e8", lila: "#d3a0dc", wolle: "#e2703a", muster: rillen("#251f19") },
  spielabend: { gruppe: "hobbys", preis: 40, dunkel: true, grund: "#0f3524", flaeche: "#154230", feld: "#1b4f3a", rand: "#3a7a5d", text: "#f4f0e1", leise: "#b9cfc0", akzent: "#8be8b8", kopf: "#5c3a1e", warnung: "#f5cf5a", fehler: "#ff9c8f", orange: "#f7a868", blau: "#93c5f5", lila: "#e0aaea", wolle: "#c9382f", muster: kartenfarben("#184a34") },
  pfotenspur: { gruppe: "hobbys", preis: 25, grund: "#e3d3c4", flaeche: "#f9f1e9", feld: "#fffaf5", rand: "#c9b09a", text: "#35241a", leise: "#6f584a", akzent: "#2f7f86", kopf: "#5a3a28", warnung: "#a3640a", fehler: "#b5302a", orange: "#c85a20", blau: "#33639a", lila: "#87507f", wolle: "#c98a5a", muster: pfoten("#d6c1ae") },
  backstube: { gruppe: "hobbys", preis: 25, grund: "#f3e0cc", flaeche: "#fdf6ed", feld: "#fffcf8", rand: "#dcc0a0", text: "#3f2616", leise: "#765840", akzent: "#3f7f52", kopf: "#8a4a52", warnung: "#9c6206", fehler: "#b22c26", orange: "#c55a1e", blau: "#35629a", lila: "#86487a", wolle: "#e39aa4", muster: guetzli("#e3c5a4") },
  weltreise: { gruppe: "hobbys", preis: 40, grund: "#e8e0c0", flaeche: "#fbf8ea", feld: "#fffef7", rand: "#c8bd90", text: "#2c2b1b", leise: "#625f43", akzent: "#227a72", kopf: "#2c5a5e", warnung: "#966000", fehler: "#b0302a", orange: "#c2571c", blau: "#2a639c", lila: "#7c4884", wolle: "#c9583a", muster: hoehenlinien("#cfc597") },
  sternwarte: { gruppe: "hobbys", preis: 60, dunkel: true, grund: "#070b1f", flaeche: "#101634", feld: "#1a2146", rand: "#35407a", text: "#eceeff", leise: "#a8b0dc", akzent: "#7fe0c8", kopf: "#3c2f86", warnung: "#ffd76a", fehler: "#ff8a94", orange: "#ffa871", blau: "#8bb6ff", lila: "#d4a3ff", wolle: "#ffd76a", muster: sternbilder("#434d85", "#2c3870") },
  atelier: { gruppe: "hobbys", preis: 40, grund: "#f1efe9", flaeche: "#fffefb", feld: "#ffffff", rand: "#cfcabd", text: "#26231e", leise: "#625c51", akzent: "#0f7f78", kopf: "#343a8c", warnung: "#9a6200", fehler: "#bd2a30", orange: "#d0561a", blau: "#2a5fc0", lila: "#94419c", wolle: "#e8b021", muster: farbtupfer("#f6d27f", "#a9cfe8", "#f0b0a6") },
  formen: { gruppe: "hobbys", preis: 40, grund: "#f2ead8", flaeche: "#fffaf0", feld: "#ffffff", rand: "#d0c4a8", text: "#1c1c1c", leise: "#5d574a", akzent: "#1f7a5a", kopf: "#1d3f8f", warnung: "#946000", fehler: "#c0241f", orange: "#cc4f14", blau: "#1f56b0", lila: "#83408f", wolle: "#d8322a", muster: formen("#f0cdbd", "#cbd6e6", "#f3e2b0") },
  bibliothek: { gruppe: "hobbys", preis: 40, dunkel: true, grund: "#2a1d15", flaeche: "#37281e", feld: "#443327", rand: "#6b5341", text: "#f0e4cf", leise: "#c2ae93", akzent: "#8fbf8a", kopf: "#1f4a38", warnung: "#e0b050", fehler: "#ee8a78", orange: "#e8965a", blau: "#8fb4d8", lila: "#d09ac0", wolle: "#b8433a", muster: rauten("#34251b") },

  // Schwarz auf hellem Grau, der stärkste Kontrast im Laden.
  zeitung: { gruppe: "klassisch", preis: 15, grund: "#ececea", flaeche: "#fafaf8", feld: "#ffffff", rand: "#9c9c98", text: "#000000", leise: "#3d3d3b", akzent: "#1f6b3a", kopf: "#111111", warnung: "#8a5200", fehler: "#a80f0f", orange: "#b8430a", blau: "#164f96", lila: "#6f2f80", wolle: "#4a4a4a" },
  // Falsch und richtig in Orange und Blau aus der Okabe-Ito-Palette, für Personen mit Farbfehlsichtigkeit.
  klartext: { gruppe: "klassisch", preis: 15, dunkel: true, grund: "#000000", flaeche: "#0d0d0d", feld: "#1a1a1a", rand: "#9a9a9a", text: "#ffffff", leise: "#d4d4d4", akzent: "#56b4e9", kopf: "#0b4f85", warnung: "#f0e442", fehler: "#f58a42", orange: "#e69f00", blau: "#8fcbf2", lila: "#e39ac3", wolle: "#f0e442" },
  schreibmaschine: { gruppe: "klassisch", preis: 15, grund: "#ece4d0", flaeche: "#f8f3e4", feld: "#fffdf5", rand: "#cfc3a5", text: "#2b2620", leise: "#6d6351", akzent: "#2f7a72", kopf: "#3a332a", warnung: "#a8690f", fehler: "#b03a2a", orange: "#c4571f", blau: "#3b6790", lila: "#86506f", wolle: "#a2432f", muster: zeilen("#d9cdb0"), mono: true },
  porzellan: { gruppe: "klassisch", preis: 25, grund: "#e9eff6", flaeche: "#fcfdff", feld: "#ffffff", rand: "#bccbdf", text: "#1b2a44", leise: "#56657f", akzent: "#2a7f8e", kopf: "#1f3f7a", warnung: "#a86f10", fehler: "#b8322f", orange: "#cc6026", blau: "#2a62b8", lila: "#83509a", wolle: "#3f6fb8", muster: fliesen("#d3dff0") },
};

const rgb = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

/** Mischt zwei Farben, `anteil` ist der Teil von `a`. */
function mischen(a: string, b: string, anteil: number): string {
  const B = rgb(b);
  return `#${rgb(a).map((x, i) => Math.round(x * anteil + (B[i] ?? 0) * (1 - anteil)).toString(16).padStart(2, "0")).join("")}`;
}

function helligkeit(h: string): number {
  const [r, g, b] = rgb(h).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Kontrast nach WCAG 2, von 1 bis 21. */
export function kontrast(a: string, b: string): number {
  const [x, y] = [helligkeit(a), helligkeit(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Schiebt `farbe` zu `ziel`, bis sie auf jedem Grund den Kontrast 4,5 erreicht. */
function lesbar(farbe: string, gruende: string[], ziel: string): string {
  for (let anteil = 1; anteil > 0; anteil -= 0.05) {
    const c = mischen(farbe, ziel, anteil);
    if (gruende.every((g) => kontrast(c, g) >= 4.5)) return c;
  }
  return ziel;
}

const HELL = "#fbf8f0";

/** Die Farben, aus denen ein Muster gezeichnet ist. */
export function musterFarben(muster = ""): string[] {
  return [...new Set(muster.replaceAll("%23", "#").match(/#[0-9a-f]{6}(?![0-9a-f])/gi) ?? [])];
}

/** Textfarben und Leuchtstift in Notizen und Belegen (hervorheben.ts): gleicher Farbton, nur so kräftig, dass Text lesbar bleibt. */
function markerFarben(text: string, gruende: string[], dunkel: boolean): Record<string, string> {
  const farben = Object.entries(OBSIDIAN_HEX);
  const lesbarBei = (kraft: number) => farben.every(([, hex]) => gruende.every((g) => kontrast(text, mischen(hex, g, kraft)) >= 4.6));
  const kraft = [0.28, 0.25, 0.22, 0.19, 0.16, 0.13].find(lesbarBei) ?? 0.1;
  return {
    ...Object.fromEntries(farben.map(([name, hex]) => [`textfarbe-${name}`, lesbar(hex, gruende, dunkel ? "#ffffff" : "#000000")])),
    "marker-kraft": String(kraft),
  };
}

/** Die Formen aus `stil.css`. */
const FORM: Form = { ecken: ["3px", "4px", "6px"], rahmen: "1px solid var(--rand-karte)", schatten: "0 2px 0 var(--kante)", schattenKnopf: "0 2px 0 var(--kante)", titel: { staerke: 400 } };

/** Farben und Formen aus `stil.css` für ein Theme, ohne "--". */
export function themeVariablen(th: Theme): Record<string, string> {
  const { flaeche, text, dunkel, form = FORM } = th;
  const tief = dunkel ? mischen(flaeche, text, 0.92) : mischen(flaeche, th.rand, 0.6);
  /** Getönte Fläche, so blass, dass der Text darauf lesbar bleibt. */
  const ton = (c: string, anteil: number): string => {
    const f = mischen(c, flaeche, dunkel ? anteil : anteil * 0.75);
    return kontrast(text, f) >= 5 || anteil < 0.05 ? f : ton(c, anteil * 0.9);
  };
  const [linie, randKarte] = dunkel ? [ton(th.rand, 0.6), ton(th.rand, 0.8)] : [mischen(th.rand, flaeche, 0.6), mischen(th.rand, flaeche, 0.8)];
  // Auch das Muster zählt: Auf Seiten ohne Karte steht Text direkt darauf.
  const gruende = [th.grund, flaeche, th.feld, tief, linie, ...musterFarben(th.muster)];
  const leise = lesbar(th.leise, [...gruende, ton(th.akzent, 0.2), ton(th.warnung, 0.12)], text);
  const kopfHell = [0.86, 0.9, 0.94, 0.97].map((a) => mischen(th.kopf, "#ffffff", a)).find((c) => kontrast("#ffffff", c) >= 4.6) ?? th.kopf;
  const schrift = (c: string) => lesbar(c, [...gruende, ton(c, 0.32), ton(c, 0.24)], dunkel ? "#ffffff" : "#000000");
  const knopf = kontrast("#10201b", th.akzent) >= 4.5 ? th.akzent : lesbar(th.akzent, ["#ffffff"], "#000000");
  return {
    tinte: text,
    "tinte-leise": leise,
    "tinte-aus": mischen(th.leise, flaeche, 0.72),
    grund: th.grund,
    seitenmuster: th.muster ?? "none",
    "kopf-matt": leise,
    "frist-lang": schrift(th.fehler),
    "frist-kurz": schrift(th.warnung),
    flaeche,
    "flaeche-tief": tief,
    weiss: th.feld,
    rand: th.rand,
    "rand-karte": randKarte,
    linie,
    kante: dunkel ? mischen(th.grund, "#000000", 0.7) : mischen(th.rand, "#000000", 0.95),
    kopf: th.kopf,
    "kopf-hell": kopfHell,
    "kopf-text": lesbar(mischen(HELL, th.kopf, 0.88), [th.kopf, kopfHell], "#ffffff"),
    "kopf-leise": lesbar(mischen(HELL, th.kopf, 0.72), [th.kopf, kopfHell], "#ffffff"),
    "auf-kopf": HELL,
    "kopf-schrift": schrift(dunkel ? th.akzent : th.kopf),
    tipp: dunkel ? "#0d0f12" : text,
    "auf-tipp": dunkel ? HELL : tief,
    ...markerFarben(text, [...gruende, ton(th.warnung, 0.12), ton(th.akzent, 0.2)], dunkel === true),
    gruen: schrift(th.akzent),
    "gruen-hell": knopf,
    "auf-gruen": kontrast("#ffffff", knopf) >= kontrast("#10201b", knopf) ? "#ffffff" : "#10201b",
    "gruen-flaeche": ton(th.akzent, 0.2),
    "gruen-marke": ton(th.akzent, 0.32),
    "gruen-rand": ton(th.akzent, 0.48),
    "gruen-hauch": ton(th.akzent, 0.11),
    warnung: schrift(th.warnung),
    "warnung-hell": th.warnung,
    "warnung-flaeche": ton(th.warnung, 0.22),
    "warnung-hauch": ton(th.warnung, 0.12),
    "warnung-rand": ton(th.warnung, 0.5),
    orange: schrift(th.orange),
    "orange-hell": th.orange,
    "orange-flaeche": ton(th.orange, 0.24),
    "orange-rand": ton(th.orange, 0.45),
    fehler: schrift(th.fehler),
    "fehler-flaeche": ton(th.fehler, 0.2),
    "fehler-rand": ton(th.fehler, 0.5),
    "schiefer-dunkel": mischen(text, flaeche, 0.75),
    "stand-sofort": mischen(th.akzent, flaeche, 0.55),
    "stand-gesagt": th.lila,
    "stand-selbst": `repeating-linear-gradient(135deg, ${th.akzent} 0 3px, ${ton(th.akzent, 0.2)} 3px 6px)`,
    "stand-retained-flaeche": ton(th.akzent, 0.4),
    "stand-retained-schrift": lesbar(th.akzent, [ton(th.akzent, 0.4)], dunkel ? "#ffffff" : "#000000"),
    "stand-told-flaeche": ton(th.lila, 0.28),
    "stand-told-schrift": schrift(th.lila),
    blau: schrift(th.blau),
    "blau-flaeche": ton(th.blau, 0.24),
    "gelb-flaeche": ton(th.warnung, 0.3),
    wolle: th.wolle,
    "wolle-dunkel": mischen(th.wolle, "#000000", 0.75),
    "wolle-hell": mischen(th.wolle, "#ffffff", 0.3),
    "schrift-titel": th.mono ? "var(--schrift-marke)" : form.titel.schrift ? `${form.titel.schrift}, var(--schrift)` : "var(--schrift)",
    "ecke-klein": form.ecken[0],
    ecke: form.ecken[1],
    "ecke-kasten": form.ecken[2],
    rahmen: form.rahmen,
    schatten: form.schatten,
    "schatten-knopf": form.schattenKnopf,
    kasten: form.deckend === undefined ? "var(--flaeche)" : `color-mix(in srgb, var(--flaeche) ${String(form.deckend)}%, transparent)`,
    "titel-staerke": String(form.titel.staerke),
    "titel-weite": form.titel.weite ?? "normal",
    "titel-fall": form.titel.gross ? "uppercase" : "none",
  };
}
