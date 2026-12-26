import { describe, expect, test } from "vitest";
import type { Profil } from "../src/shared/schemas";
import { passendeSaetze, satzWaehlen, type Gedaechtnis } from "../src/web/turny-satz";

// Ticket 354: Turnys Satz in der Ansicht "Streak" wechselt ab, greift Themen und Prüfungen nur mit passenden Daten auf
// und feiert die Meilensteine.

const OHNE: Profil["anlaesse"] = { letztesThema: null, pruefung: null, sicherstesThema: null };
const LEER: Gedaechtnis = { zuletzt: {}, heute: null };

/** Zeigt die Sätze an aufeinanderfolgenden Tagen und gibt ihre Schlüssel zurück. */
function tageFolge(profil: Pick<Profil, "streak" | "anlaesse">, tage: number): string[] {
  let g = LEER;
  return Array.from({ length: tage }, (_, i) => {
    const wahl = satzWaehlen(passendeSaetze(profil), `2026-12-${String(i + 1).padStart(2, "0")}`, g);
    g = wahl.gedaechtnis;
    return wahl.satz.schluessel;
  });
}

describe("Turnys Streak-Satz", () => {
  test("wechselt ab: nie derselbe Satz an zwei Tagen hintereinander, jeder passende kommt dran", () => {
    const folge = tageFolge({ streak: 4, anlaesse: { ...OHNE, letztesThema: "Kardiologie" } }, 8);
    for (let i = 1; i < folge.length; i++) expect(folge[i]).not.toBe(folge[i - 1]);
    expect(new Set(folge)).toEqual(new Set(["profil.turny_zuletzt", "profil.turny_tage", "profil.turny_tage_2", "profil.turny_tage_3"]));
  });

  test("am selben Tag bleibt der Satz", () => {
    const saetze = passendeSaetze({ streak: 12, anlaesse: OHNE });
    const erste = satzWaehlen(saetze, "2026-12-21", LEER);
    expect(satzWaehlen(saetze, "2026-12-21", erste.gedaechtnis).satz).toEqual(erste.satz);
  });

  test("Sätze zu Themen und Prüfungen nur mit Daten, sonst die allgemeinen der Stufe", () => {
    expect(passendeSaetze({ streak: 0, anlaesse: OHNE }).map((s) => s.schluessel)).toEqual([
      "profil.turny_null",
      "profil.turny_null_2",
      "profil.turny_null_3",
    ]);
    const mit = passendeSaetze({
      streak: 40,
      anlaesse: { letztesThema: "Niere", pruefung: { name: "Klausur", thema: "Niere", tage: 1 }, sicherstesThema: { thema: "Herz", anzahl: 5 } },
    });
    expect(mit.slice(0, 4)).toEqual([
      { schluessel: "profil.turny_pruefung_morgen", werte: { name: "Klausur", thema: "Niere" } },
      { schluessel: "profil.turny_sicher", werte: { thema: "Herz", anzahl: "5" } },
      { schluessel: "profil.turny_sicher_2", werte: { thema: "Herz", anzahl: "5" } },
      { schluessel: "profil.turny_zuletzt", werte: { thema: "Niere" } },
    ]);
  });

  test("der Satz des Meilensteins kommt an seinem Tag, auch nach einem anderen Satz am Morgen, und nicht am Tag danach", () => {
    for (const m of [7, 30, 100, 365]) {
      const profil = { streak: m, anlaesse: { ...OHNE, letztesThema: "Herz" } };
      // Morgens noch der Satz vom Vortag mit einem Tag weniger, nach der ersten Lernminute der Meilenstein.
      const morgen = satzWaehlen(passendeSaetze({ ...profil, streak: m - 1 }), "2026-12-21", LEER);
      const tag = satzWaehlen(passendeSaetze(profil), "2026-12-21", morgen.gedaechtnis);
      expect(tag.satz.schluessel).toBe(`profil.turny_meilenstein_${String(m)}`);
      // Am Tag danach zeigt die Flamme vor dem Lernen dieselbe Zahl.
      expect(satzWaehlen(passendeSaetze(profil), "2026-12-22", tag.gedaechtnis).satz.meilenstein).toBeUndefined();
    }
    expect(passendeSaetze({ streak: 8, anlaesse: OHNE }).some((s) => s.meilenstein)).toBe(false);
  });
});
