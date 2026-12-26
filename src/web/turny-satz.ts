import type { Profil } from "../shared/schemas";
import type { Schluessel } from "../shared/woerterbuch";

/**
 * Ticket 354, entschieden am 21.12.2026 vom Gründer: Turnys Satz in der Ansicht "Streak" wechselt ab und greift Themen
 * und Termine auf. Vorbild ist Duolingo (Yancey und Settles, KDD 2020): Ein Satz, den die Person länger nicht gesehen
 * hat, wirkt stärker. Darum zeigt Turny unter den passenden Sätzen den, der am längsten nicht kam, und derselbe Satz
 * kommt nie an zwei Tagen hintereinander. Erreicht der Streak 7, 30, 100 oder 365 Tage, steht an diesem Tag der Satz des
 * Meilensteins. Am Tag danach zeigt die Flamme bis zur ersten Lernminute noch dieselbe Zahl, dann kommt er nicht noch einmal.
 * Die Sätze sind feste Vorlagen im Wörterbuch, kein Modellaufruf. Wann welcher Satz kam, steht im Browser.
 * Nachtrag des Gründers vom 21.12.2026: Ein Teil der Sätze ermuntert, einen Erfolg auszukosten, statt sofort
 * weiterzulernen: alle Meilensteine, `turny_sicher_2`, `turny_woche_4` und `turny_monat_4`.
 */

export interface Satz {
  schluessel: Schluessel;
  werte: Record<string, string>;
  /** Nur der Satz eines Meilensteins: Er geht allen anderen vor. */
  meilenstein?: true;
}

/** Was im Browser steht: je Satz der Tag, an dem er zuletzt kam, und der Satz von heute. */
export interface Gedaechtnis {
  zuletzt: Record<string, string>;
  heute: { tag: string; schluessel: string } | null;
}

const MEILENSTEINE = [7, 30, 100, 365] as const;

/** Die allgemeinen Sätze je Stufe. Der erste ist der Satz aus Ticket 348, ohne Anlass kommt er bei leerem Gedächtnis zuerst. */
function allgemein(streak: number): Schluessel[] {
  if (streak <= 0) return ["profil.turny_null", "profil.turny_null_2", "profil.turny_null_3"];
  if (streak === 1) return ["profil.turny_eins", "profil.turny_eins_2", "profil.turny_eins_3"];
  if (streak < 7) return ["profil.turny_tage", "profil.turny_tage_2", "profil.turny_tage_3"];
  if (streak < 30) return ["profil.turny_woche", "profil.turny_woche_2", "profil.turny_woche_3", "profil.turny_woche_4"];
  return ["profil.turny_monat", "profil.turny_monat_2", "profil.turny_monat_3", "profil.turny_monat_4"];
}

/** Alle Sätze, die heute passen. Sätze zu Themen und Terminen nur, wenn ihre Daten da sind. */
export function passendeSaetze(profil: Pick<Profil, "streak" | "anlaesse">): Satz[] {
  const n = String(profil.streak);
  const meilenstein = MEILENSTEINE.find((m) => m === profil.streak);
  const fest: Satz[] = meilenstein ? [{ schluessel: `profil.turny_meilenstein_${String(meilenstein)}` as Schluessel, werte: { n }, meilenstein: true }] : [];
  const { letztesThema, pruefung, sicherstesThema } = profil.anlaesse;
  const anlass: Satz[] = [];
  if (pruefung)
    anlass.push(
      pruefung.tage === 1
        ? { schluessel: "profil.turny_pruefung_morgen", werte: { name: pruefung.name, thema: pruefung.thema } }
        : { schluessel: "profil.turny_pruefung", werte: { name: pruefung.name, thema: pruefung.thema, tage: String(pruefung.tage) } },
    );
  if (sicherstesThema) {
    const werte = { thema: sicherstesThema.thema, anzahl: String(sicherstesThema.anzahl) };
    anlass.push({ schluessel: "profil.turny_sicher", werte }, { schluessel: "profil.turny_sicher_2", werte });
  }
  if (letztesThema) anlass.push({ schluessel: "profil.turny_zuletzt", werte: { thema: letztesThema } });
  // Anlässe zuerst: Bei Gleichstand, etwa beim ersten Besuch, greift Turny lieber ein Thema auf.
  return [...fest, ...anlass, ...allgemein(profil.streak).map((schluessel) => ({ schluessel, werte: { n } }))];
}

/**
 * Wählt den Satz für `tag`. Der Satz eines Meilensteins kommt zuerst, ausser er kam schon am Vortag. Sonst bleibt am
 * selben Tag der Satz, solange er noch passt. Sonst kommt der passende Satz, der am
 * längsten nicht kam, nie kommt vor allem anderen; bei Gleichstand gilt die Reihenfolge aus `passendeSaetze`. Gibt
 * den Satz und das neue Gedächtnis zurück.
 */
export function satzWaehlen(saetze: Satz[], tag: string, gedaechtnis: Gedaechtnis): { satz: Satz; gedaechtnis: Gedaechtnis } {
  const erster = saetze[0];
  if (!erster) throw new Error("Kein Satz für Turny");
  const fest = saetze.find((s) => s.meilenstein && gedaechtnis.zuletzt[s.schluessel] !== vortag(tag));
  const uebrige = saetze.filter((s) => !s.meilenstein);
  const heute = gedaechtnis.heute?.tag === tag ? uebrige.find((s) => s.schluessel === gedaechtnis.heute?.schluessel) : undefined;
  // Gestern gezeigt: nur wenn kein anderer passt.
  const gestern = gedaechtnis.heute && gedaechtnis.heute.tag !== tag ? gedaechtnis.heute.schluessel : null;
  const auswahl = uebrige.length > 1 ? uebrige.filter((s) => s.schluessel !== gestern) : uebrige;
  const satz =
    fest ??
    heute ??
    auswahl.reduce((bester, s) => {
      const a = gedaechtnis.zuletzt[bester.schluessel] ?? "";
      const b = gedaechtnis.zuletzt[s.schluessel] ?? "";
      return b < a ? s : bester;
    }, auswahl[0] ?? erster);
  return {
    satz,
    gedaechtnis: { zuletzt: { ...gedaechtnis.zuletzt, [satz.schluessel]: tag }, heute: { tag, schluessel: satz.schluessel } },
  };
}

function vortag(tag: string): string {
  const d = new Date(`${tag}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

const SPEICHER = "turned.turny-saetze";

export function gedaechtnisLesen(): Gedaechtnis {
  try {
    const wert = JSON.parse(localStorage.getItem(SPEICHER) ?? "null") as Partial<Gedaechtnis> | null;
    return { zuletzt: wert?.zuletzt ?? {}, heute: wert?.heute ?? null };
  } catch {
    return { zuletzt: {}, heute: null };
  }
}

export function gedaechtnisSchreiben(gedaechtnis: Gedaechtnis): void {
  try {
    localStorage.setItem(SPEICHER, JSON.stringify(gedaechtnis));
  } catch {
    // Ohne Speicher wechselt der Satz nicht ab, die Seite geht trotzdem.
  }
}
