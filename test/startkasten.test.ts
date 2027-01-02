import { describe, expect, test } from "vitest";
import { uebersichtAusgeblendetLesen, type Termin, type Themenkarte, type Weitermachen } from "../src/shared/schemas";
import { naechsterSchritt } from "../src/web/naechsterSchritt";

// Ticket 456: Was im Startkasten der Übersicht gross steht. Reihenfolge aus dem Ticket: die neuste angefangene Session,
// sonst die fälligen Karten, sonst das Thema mit der nächsten Prüfung und unsicheren Lernzielen, sonst "Neue Session".

const HEUTE = "2026-12-24";
const session = (id: string): Weitermachen[number] => ({
  id, themaId: null, name: id, schritteErledigt: 1, schritte: 3, tiefe: "standard", zweck: null, pruefungInTagen: null, zuletztGelernt: "2026-12-20T08:00:00.000Z", angelegtAm: "2026-12-10T08:00:00.000Z",
});
const thema = (id: string, staende: Themenkarte["staende"]): Themenkarte => ({ id, name: id, staende, lernzeitFaktor: null });
const pruefung = (themaId: string, datum: string) =>
  ({ id: `${themaId}-p`, themaId, name: "Prüfung", art: "pruefung", datum, endeDatum: null, erledigt: false }) as unknown as Termin;
const leer = { sessions: [], faelligeKarten: 0, nochKeineSession: false, themen: [], termine: [], heute: HEUTE };

describe("Was im Startkasten gross steht", () => {
  test("die neuste angefangene Session geht vor Karten und naher Prüfung", () => {
    const themen = [thema("herz", { open: 2 })];
    expect(
      naechsterSchritt({ ...leer, sessions: [session("neu"), session("davor")], faelligeKarten: 4, themen, termine: [pruefung("herz", "2026-12-25")] }),
    ).toMatchObject({ art: "session", session: { id: "neu" } });
  });

  test("ohne angefangene Session die fälligen Karten", () => {
    expect(naechsterSchritt({ ...leer, faelligeKarten: 4 })).toEqual({ art: "karten" });
  });

  test("sonst das Thema mit der nächsten Prüfung, das noch unsichere Lernziele hat", () => {
    const themen = [thema("sitzt", { retained: 3 }), thema("spaeter", { open: 1 }), thema("bald", { hinted: 2, unaided: 1 }), thema("ohne", { open: 5 })];
    const termine = [pruefung("sitzt", "2026-12-25"), pruefung("spaeter", "2027-02-01"), pruefung("bald", "2027-01-02")];
    expect(naechsterSchritt({ ...leer, themen, termine })).toMatchObject({ art: "thema", thema: { id: "bald" }, unsicher: 2, pruefung: { datum: "2027-01-02" } });
  });

  // Ticket 778, entschieden am 01.01.2027 vom Gründer.
  test("vor der ersten Session geht sie der nahen Prüfung vor, fällige Karten bleiben zuoberst", () => {
    const lage = { ...leer, nochKeineSession: true, themen: [thema("brot", { open: 2 })], termine: [pruefung("brot", "2026-12-25")] };
    expect(naechsterSchritt(lage)).toEqual({ art: "erste" });
    expect(naechsterSchritt({ ...lage, faelligeKarten: 1 })).toEqual({ art: "karten" });
  });

  test("sonst eine neue Session, auch wenn ein Thema ohne Prüfung da ist", () => {
    expect(naechsterSchritt(leer)).toEqual({ art: "neu" });
    expect(naechsterSchritt({ ...leer, themen: [thema("herz", { open: 2 })] })).toEqual({ art: "neu" });
  });
});

test("war vorher nur Weitermachen oder nur Wiederholen ausgeblendet, ist der gemeinsame Kasten sichtbar", () => {
  expect(uebersichtAusgeblendetLesen(["weitermachen", "todos"])).toEqual(["todos"]);
  expect(uebersichtAusgeblendetLesen(["wiederholen"])).toEqual([]);
  expect(uebersichtAusgeblendetLesen(["weitermachen", "wiederholen", "themen"])).toEqual(["start", "themen"]);
  expect(uebersichtAusgeblendetLesen(["start"])).toEqual(["start"]);
});
