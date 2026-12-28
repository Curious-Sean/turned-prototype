import { Chess } from "chess.js";
import { schachzugSchema, type Botstaerke, type Schachzug } from "../shared/schach-formen";

// Der Bot der Schachpartie. chess.js liefert seine erlaubten Züge. Die Suche dahinter rechnet auf einem eigenen Brett aus
// 120 Feldern: chess.js baut zu jedem Zug Notation und Stellung als Text und wäre dafür viel zu langsam. Rochade und en
// passant kennt die Suche nicht, der Bot spielt sie aber, wenn chess.js sie als ersten Zug anbietet.

/** Positiv weiss, negativ schwarz. 1 Bauer, 2 Springer, 3 Läufer, 4 Turm, 5 Dame, 6 König, 0 leer, RAND ausserhalb. */
type Brett = Int8Array;
const RAND = 99;
const ART: Record<string, number> = { p: 1, n: 2, b: 3, r: 4, q: 5, k: 6 };
const WERT = [0, 100, 320, 330, 500, 900, 20_000];
const GERADE = [-10, 10, -1, 1];
const SCHRAEG = [-11, -9, 9, 11];
const SPRUNG = [-21, -19, -12, -8, 8, 12, 19, 21];
const ALLE = [...GERADE, ...SCHRAEG];
const KOENIG_VERLOREN = 10_000;

interface Staerke {
  /** Halbzüge voraus, der eigene eingerechnet. */
  tiefe: number;
  /** Rechnet Schlagabtausche am Ende der Suche zu Ende. */
  schlagen: boolean;
  /** Wie oft der Bot irgendeinen Zug spielt. */
  patzer: number;
  /** Züge, die höchstens so viel schlechter sind als der beste, gelten als gleich gut. Ein Bauer ist 100. */
  streuung: number;
}
const STAERKEN: Record<Botstaerke, Staerke> = {
  leicht: { tiefe: 1, schlagen: false, patzer: 0.35, streuung: 60 },
  mittel: { tiefe: 2, schlagen: true, patzer: 0.08, streuung: 30 },
  schwer: { tiefe: 4, schlagen: true, patzer: 0, streuung: 8 },
};
/** Obergrenze der Rechenzeit: Danach bewertet die Suche nur noch, was auf dem Brett steht. */
const STELLUNGEN_MAX = 400_000;

function brettAus(fen: string): Brett {
  const b = new Int8Array(120).fill(RAND);
  fen.split(" ")[0]?.split("/").forEach((reihe, y) => {
    let x = 0;
    for (const z of reihe) {
      const leer = Number(z);
      if (leer) {
        for (let i = 0; i < leer; i += 1) b[21 + y * 10 + x++] = 0;
      } else {
        const art = ART[z.toLowerCase()] ?? 0;
        b[21 + y * 10 + x++] = z === z.toLowerCase() ? -art : art;
      }
    }
  });
  return b;
}

/** Wert der Stellung für Weiss: Material, vorgerückte Bauern, Figuren in der Mitte. */
function bewerten(b: Brett): number {
  let summe = 0;
  for (let f = 21; f < 99; f += 1) {
    const s = b[f] ?? RAND;
    if (s === 0 || s === RAND) continue;
    const art = Math.abs(s);
    const y = Math.floor(f / 10) - 2;
    const x = (f % 10) - 1;
    const mitte = 7 - Math.abs(3.5 - x) - Math.abs(3.5 - y);
    const platz = art === 1 ? (s > 0 ? 6 - y : y - 1) * 7 + mitte * 2 : art === 2 || art === 3 ? mitte * 5 : art === 6 ? -mitte * 4 : mitte;
    summe += Math.sign(s) * ((WERT[art] ?? 0) + platz);
  }
  return summe;
}

/** Alle Züge einer Seite als von * 1000 + nach, auch solche, die den König stehen lassen: Den schlägt die Suche dann. */
function zuege(b: Brett, seite: 1 | -1, nurSchlagen: boolean): number[] {
  const liste: number[] = [];
  const ziel = (von: number, nach: number): boolean => {
    const s = b[nach] ?? RAND;
    if (s === RAND || s * seite > 0) return false;
    if (s !== 0 || !nurSchlagen) liste.push(von * 1000 + nach);
    return s === 0;
  };
  for (let von = 21; von < 99; von += 1) {
    const s = b[von] ?? RAND;
    if (s === RAND || s * seite <= 0) continue;
    const art = Math.abs(s);
    if (art === 1) {
      const vor = -10 * seite;
      for (const d of [vor - 1, vor + 1]) {
        const g = b[von + d] ?? RAND;
        if (g !== RAND && g * seite < 0) liste.push(von * 1000 + von + d);
      }
      if (!nurSchlagen && b[von + vor] === 0) {
        liste.push(von * 1000 + von + vor);
        if (Math.floor(von / 10) === (seite === 1 ? 8 : 3) && b[von + 2 * vor] === 0) liste.push(von * 1000 + von + 2 * vor);
      }
    } else if (art === 2 || art === 6) {
      for (const d of art === 2 ? SPRUNG : ALLE) ziel(von, von + d);
    } else {
      for (const d of art === 3 ? SCHRAEG : art === 4 ? GERADE : ALLE) {
        let nach = von + d;
        while (ziel(von, nach)) nach += d;
      }
    }
  }
  // Wertvollste Beute zuerst, dann schneidet Alpha-Beta mehr ab.
  const beute = (z: number) => {
    const g = Math.abs(b[z % 1000] ?? 0);
    return g === 0 ? 0 : (WERT[g] ?? 0) * 10 - Math.abs(b[Math.floor(z / 1000)] ?? 0);
  };
  return liste.sort((a, c) => beute(c) - beute(a));
}

/** Negamax mit Alpha-Beta: der Wert der Stellung für die Seite am Zug. */
function suchen(b: Brett, seite: 1 | -1, tiefe: number, alpha: number, beta: number, s: Staerke, zaehler: { n: number }): number {
  zaehler.n += 1;
  const ruhe = tiefe <= 0 || zaehler.n > STELLUNGEN_MAX;
  let bester = -Infinity;
  if (ruhe) {
    bester = bewerten(b) * seite;
    if (!s.schlagen || zaehler.n > STELLUNGEN_MAX || tiefe < -6 || bester >= beta) return bester;
    alpha = Math.max(alpha, bester);
  }
  const andere = seite === 1 ? -1 : 1;
  for (const z of zuege(b, seite, ruhe)) {
    const von = Math.floor(z / 1000);
    const nach = z % 1000;
    const figur = b[von] ?? 0;
    const geschlagen = b[nach] ?? 0;
    // Ein geschlagener König zählt mehr, je früher er fällt.
    if (Math.abs(geschlagen) === 6) return KOENIG_VERLOREN + tiefe;
    const reihe = Math.floor(nach / 10);
    b[nach] = Math.abs(figur) === 1 && (reihe === 2 || reihe === 9) ? 5 * seite : figur;
    b[von] = 0;
    const wert = -suchen(b, andere, tiefe - 1, -beta, -alpha, s, zaehler);
    b[von] = figur;
    b[nach] = geschlagen;
    bester = Math.max(bester, wert);
    alpha = Math.max(alpha, wert);
    if (alpha >= beta) break;
  }
  return bester;
}

/** Der Zug des Bots für die Seite am Zug. `zufall` liefert Zahlen von 0 bis unter 1. Die Partie darf nicht zu Ende sein. */
export function botZug(fen: string, staerke: Botstaerke, zufall: () => number = Math.random): Schachzug {
  const s = STAERKEN[staerke];
  const c = new Chess(fen);
  const seite = c.turn() === "w" ? -1 : 1;
  const zaehler = { n: 0 };
  const irgendeiner = zufall() < s.patzer;
  const bewertet = c.moves({ verbose: true }).map((z) => {
    if (irgendeiner) return { z, wert: 0 };
    const danach = new Chess(z.after);
    if (danach.isCheckmate()) return { z, wert: Infinity };
    if (danach.isStalemate() || danach.isInsufficientMaterial()) return { z, wert: 0 };
    return { z, wert: -suchen(brettAus(z.after), seite, s.tiefe - 1, -Infinity, Infinity, s, zaehler) };
  });
  const bester = Math.max(...bewertet.map((x) => x.wert));
  const gute = bewertet.filter((x) => x.wert === bester || x.wert >= bester - s.streuung);
  const gewaehlt = gute[Math.floor(zufall() * gute.length)]?.z;
  if (!gewaehlt) throw new Error("Kein erlaubter Zug, die Partie ist zu Ende");
  return schachzugSchema.parse({ von: gewaehlt.from, nach: gewaehlt.to, umwandlung: gewaehlt.promotion });
}
