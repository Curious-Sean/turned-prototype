import { Chess, DEFAULT_POSITION, type Square } from "chess.js";
import type { Ergebnis } from "./schemas";
import { schachzugSchema, type Farbe, type Partie, type Partiewahl, type Schachzug } from "./schach-formen";

// Die Regeln der Schachpartie (03-lernablauf.md, "Schach"), ohne Datenbank, Uhr des Systems und Oberfläche: Jede Funktion
// nimmt eine Partie und gibt die nächste zurück, die Zeit kommt als `jetzt` in Millisekunden herein. Was ein Zug darf,
// weiss chess.js.
//
// Der Ablauf eines Zugs: `zugWaehlen` merkt ihn vor. Solange `brauchtKarte` gilt, stellt `karteStellen` die nächste Karte
// und `karteBewerten` verbucht die Antwort. Danach ist der Zug ausgeführt oder die andere Seite dran.

/** So lange steht die Schachuhr, während eine Karte offen ist. */
export const KARTENPAUSE_MS = 60_000;

const andere = (f: Farbe): Farbe => (f === "w" ? "b" : "w");
export const amZug = (p: Partie): Farbe => new Chess(p.fen).turn();
export const imSchach = (fen: string): boolean => new Chess(fen).inCheck();
export const brauchtKarte = (p: Partie): boolean => p.ende === null && p.vorgemerkt !== null && p.karte === null;

/** Die erlaubten Züge von einem Feld aus. Eine Umwandlung steht je Figur einmal darin. */
export function zuegeVon(fen: string, von: Square): Schachzug[] {
  return new Chess(fen).moves({ square: von, verbose: true }).map((z) => ({
    von: z.from,
    nach: z.to,
    ...(z.promotion ? { umwandlung: schachzugSchema.shape.umwandlung.parse(z.promotion) } : {}),
  }));
}

/** Zwei Stellungen sind gleich, wenn Figuren, Seite am Zug, Rochade und en passant übereinstimmen. */
const stellung = (fen: string) => fen.split(" ").slice(0, 4).join(" ");

export function partieBeginnen(wahl: Partiewahl, jetzt: number): Partie {
  const restMs = wahl.uhrMinuten === null ? null : wahl.uhrMinuten * 60_000;
  return {
    wahl,
    fen: DEFAULT_POSITION,
    letzterZug: null,
    stellungen: [stellung(DEFAULT_POSITION)],
    vorgemerkt: null,
    karte: null,
    falsche: 0,
    ausgesetzt: null,
    seiten: { w: { restMs, gestellt: [], frei: 0 }, b: { restMs, gestellt: [], frei: 0 } },
    phaseSeit: jetzt,
    ende: null,
  };
}

/** Wie lange die Uhr der Seite am Zug noch steht: Eine Karte ist offen, oder der Zug des Bots ist noch nicht zu sehen. */
export function pauseMs(p: Partie, jetzt: number): number {
  return Math.max(0, p.phaseSeit + (p.karte ? KARTENPAUSE_MS : 0) - jetzt);
}

/** Die Bedenkzeit, die einer Seite bleibt. null: ohne Schachuhr. */
export function restMs(p: Partie, farbe: Farbe, jetzt: number): number | null {
  const rest = p.seiten[farbe].restMs;
  if (rest === null || p.ende !== null || amZug(p) !== farbe) return rest;
  return Math.max(0, rest - Math.max(0, jetzt - p.phaseSeit - (p.karte ? KARTENPAUSE_MS : 0)));
}

/** Rechnet die verbrauchte Zeit ab. Ist sie um, endet die Partie. Jede andere Änderung beginnt damit. */
export function zeitAbrechnen(p: Partie, jetzt: number): Partie {
  if (p.ende) return p;
  const farbe = amZug(p);
  const rest = restMs(p, farbe, jetzt);
  if (rest === null || rest > 0) return p;
  // Mit dem König allein kann die andere Seite nicht mattsetzen, dann ist es remis.
  const gegner = andere(farbe);
  const figuren = new Chess(p.fen).board().flat().filter((f) => f?.color === gegner).length;
  return beendet({ ...p, seiten: { ...p.seiten, [farbe]: { ...p.seiten[farbe], restMs: 0 } } }, { art: "zeit", sieger: figuren > 1 ? gegner : null });
}

const beendet = (p: Partie, ende: NonNullable<Partie["ende"]>): Partie => ({ ...p, vorgemerkt: null, karte: null, ende });

const mitFrei = (p: Partie, frei: number): Partie => {
  const farbe = amZug(p);
  return { ...p, seiten: { ...p.seiten, [farbe]: { ...p.seiten[farbe], frei } } };
};

/** Schreibt die verbrauchte Zeit fest und beginnt die nächste Phase. */
function naechstePhase(p: Partie, jetzt: number): Partie {
  const farbe = amZug(p);
  return { ...p, seiten: { ...p.seiten, [farbe]: { ...p.seiten[farbe], restMs: restMs(p, farbe, jetzt) } }, phaseSeit: jetzt };
}

/** Setzt die neue Stellung, wechselt die Seite und erkennt das Ende der Partie. */
function weiter(p: Partie, fen: string): Partie {
  const neu = { ...p, fen, stellungen: [...p.stellungen, stellung(fen)], vorgemerkt: null, karte: null, falsche: 0 };
  const c = new Chess(fen);
  if (c.isCheckmate()) return beendet(neu, { art: "matt", sieger: andere(c.turn()) });
  if (c.isStalemate()) return beendet(neu, { art: "patt", sieger: null });
  const gleiche = neu.stellungen.filter((s) => s === stellung(fen)).length;
  if (gleiche >= 3 || c.isInsufficientMaterial() || c.isDrawByFiftyMoves()) return beendet(neu, { art: "remis", sieger: null });
  return neu;
}

function ausfuehren(p: Partie, zug: Schachzug): Partie {
  const c = new Chess(p.fen);
  c.move({ from: zug.von, to: zug.nach, ...(zug.umwandlung ? { promotion: zug.umwandlung } : {}) });
  return weiter({ ...p, letzterZug: { von: zug.von, nach: zug.nach }, ausgesetzt: null }, c.fen());
}

/** Die Seite am Zug verliert ihren Zug. Nur ohne Schach, sonst liesse sich ihr König schlagen. */
function aussetzen(p: Partie): Partie {
  const [figuren = "", farbe, rochade = "-", , halbzuege = "0", zugnummer = "1"] = p.fen.split(" ");
  const fen = [figuren, farbe === "w" ? "b" : "w", rochade, "-", String(Number(halbzuege) + 1), String(Number(zugnummer) + (farbe === "b" ? 1 : 0))].join(" ");
  return { ...weiter(p, fen), ausgesetzt: farbe === "w" ? "w" : "b" };
}

/**
 * Die Seite am Zug wählt einen Zug. Mit einem freien Zug wird er gleich ausgeführt, sonst wartet er auf eine Karte und
 * lässt sich nicht mehr ändern. null: Der Zug ist nicht erlaubt.
 */
export function zugWaehlen(vorher: Partie, zug: Schachzug, jetzt: number): Partie | null {
  const p = zeitAbrechnen(vorher, jetzt);
  if (p.ende) return p;
  const erlaubt = zuegeVon(p.fen, zug.von).some((z) => z.nach === zug.nach && z.umwandlung === zug.umwandlung);
  if (p.vorgemerkt || !erlaubt) return null;
  const q = naechstePhase(p, jetzt);
  const { frei } = q.seiten[amZug(q)];
  return frei > 0 ? ausfuehren(mitFrei(q, frei - 1), zug) : { ...q, vorgemerkt: zug };
}

/** Ein Zug ohne Karte, für den Bot. Er ist ab `sichtbarAb` zu sehen, erst dann läuft die Uhr der anderen Seite. */
export function freierZug(p: Partie, zug: Schachzug, sichtbarAb: number): Partie {
  return { ...ausfuehren(p, zug), ausgesetzt: p.ausgesetzt, phaseSeit: sichtbarAb };
}

/**
 * Stellt die nächste Karte: die erste aus `reihenfolge`, die in dieser Partie noch nicht kam, sonst die, die am längsten
 * zurückliegt. Ohne Karten wird der Zug ausgeführt.
 */
export function karteStellen(p: Partie, reihenfolge: readonly string[], jetzt: number): Partie {
  if (!brauchtKarte(p) || !p.vorgemerkt) return p;
  const farbe = amZug(p);
  const { gestellt } = p.seiten[farbe];
  const neue = reihenfolge.find((id) => !gestellt.includes(id));
  const id = neue ?? [...reihenfolge].sort((a, b) => gestellt.lastIndexOf(a) - gestellt.lastIndexOf(b))[0];
  if (id === undefined) return ausfuehren(p, p.vorgemerkt);
  return {
    ...p,
    karte: { id, wiederholt: neue === undefined },
    seiten: { ...p.seiten, [farbe]: { ...p.seiten[farbe], gestellt: [...gestellt, id] } },
    phaseSeit: jetzt,
  };
}

/** Verbucht die Selbstbewertung der offenen Karte. "Teilweise" schaltet den Zug frei wie "Richtig". */
export function karteBewerten(vorher: Partie, ergebnis: Ergebnis, jetzt: number): Partie {
  const p = zeitAbrechnen(vorher, jetzt);
  if (p.ende || !p.karte || !p.vorgemerkt) return p;
  const q = { ...naechstePhase(p, jetzt), karte: null };
  if (ergebnis !== "falsch") return ausfuehren(mitFrei(q, p.wahl.zuegeProKarte - 1), p.vorgemerkt);
  const falsche = p.falsche + 1;
  return falsche >= p.wahl.falscheBisWechsel && !imSchach(p.fen) ? aussetzen(q) : { ...q, falsche };
}

export function aufgeben(p: Partie, farbe: Farbe): Partie {
  return p.ende ? p : beendet(p, { art: "aufgabe", sieger: andere(farbe) });
}
