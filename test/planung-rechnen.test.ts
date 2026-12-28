import { expect, test } from "vitest";
import { inGesperrterZeit, planungRechnen, STANDARD_ZEIT, todoBelegungen, type Belegung } from "../src/shared/planung";
import type { InhaltEintrag, Planung, PlanungZeit, Termin } from "../src/shared/schemas";

// Tickets 583 und 594: Vergleich der Stunden und Vorschlag für Lerntermine, ohne Modell.

const THEMA = "11111111-1111-4111-8111-111111111111";
const JETZT = new Date(2027, 0, 4, 9, 10); // Montag
const LEER = { zielErkennbar: "", zielWichtig: "", zielNutzen: "", zielProblem: "", hindernisse: "", pruefer: "", ausloeser: "", vorankommen: "", naechsterSchritt: "" };

function planung(stunden: number, zeit: Partial<PlanungZeit>): Planung {
  return { zeit: { ...STANDARD_ZEIT, ...zeit }, teile: [{ id: THEMA, themaId: THEMA, themaName: "Brotbacken", stunden, ...LEER }], lerntermine: [] };
}
function termin(x: Partial<Termin>): Termin {
  return { id: "22222222-2222-4222-8222-222222222222", themaId: THEMA, themaName: "Brotbacken", name: "Prüfung", art: "pruefung", prioritaet: "normal", datum: "2027-01-11", uhrzeit: null, endeDatum: null, endeUhrzeit: null, ...x };
}
const stunden = (von: string, bis: string) => (Date.parse(`2027-01-01T${bis}:00Z`) - Date.parse(`2027-01-01T${von}:00Z`)) / 3_600_000;
/** Frei von 8 bis 22 Uhr. */
const NACHTS = Array.from({ length: 168 }, (_, i) => i).filter((i) => i % 24 < 8 || i % 24 >= 22);

test("der Vorschlag hält gesperrte Zeiten, Höchststunden, Ausnahmen und andere Termine ein und endet vor der Prüfung", () => {
  // Mittwoch ganz gesperrt, sonst frei von 18 bis 20 Uhr.
  const gesperrt = Array.from({ length: 168 }, (_, i) => i).filter((i) => Math.floor(i / 24) === 2 || i % 24 < 18 || i % 24 >= 20);
  const zeit = { gesperrt, maxStunden: 1.5, ausnahmen: [{ datum: "2027-01-08", stunden: 0 }, { datum: "2027-01-09", stunden: 2 }] };
  const p = planung(6, zeit);
  const besuch = termin({ id: "33333333-3333-4333-8333-333333333333", themaId: null, art: "uebrige", datum: "2027-01-05", uhrzeit: "18:00", endeDatum: "2027-01-05", endeUhrzeit: "19:00" });
  const lage = planungRechnen(p, [termin({}), besuch], [], JETZT);

  // Mo 1.5, Di 1 neben dem Besuch, Do 1.5, Sa 2, So 1.5.
  expect(lage.frei).toBe(7.5);
  expect(lage.fehlt).toBe(0);
  const jeTag = new Map<string, number>();
  for (const l of lage.vorschlag) {
    expect(inGesperrterZeit(p.zeit ?? STANDARD_ZEIT, l)).toBe(false);
    jeTag.set(l.datum, (jeTag.get(l.datum) ?? 0) + stunden(l.uhrzeit, l.endeUhrzeit));
  }
  expect([...jeTag.values()].reduce((a, b) => a + b, 0)).toBe(6);
  for (const [datum, n] of jeTag) {
    expect(["2027-01-04", "2027-01-05", "2027-01-07", "2027-01-09", "2027-01-10"]).toContain(datum);
    expect(n).toBeLessThanOrEqual(datum === "2027-01-09" ? 2 : 1.5);
  }
  expect(lage.vorschlag.filter((l) => l.datum === "2027-01-05").every((l) => l.uhrzeit >= "19:00")).toBe(true);
});

test("eine neue Planung beginnt mit 8 bis 22 Uhr und zwei Stunden am Tag", () => {
  const frei = Array.from({ length: 168 }, (_, i) => i).filter((i) => !STANDARD_ZEIT.gesperrt.includes(i));
  expect(frei).toHaveLength(7 * 14);
  expect(frei.every((i) => i % 24 >= 8 && i % 24 < 22)).toBe(true);
  // Sieben Tage vor der Prüfung zu zwei Stunden.
  expect(planungRechnen({ ...planung(6, {}), zeit: null }, [termin({})], [], JETZT).frei).toBe(14);
});

test("reicht die Zeit nicht, nennt der Vergleich die fehlenden Stunden", () => {
  const lage = planungRechnen(planung(20, { gesperrt: NACHTS, maxStunden: 2, reserve: false }), [termin({})], [], JETZT);
  expect(lage).toMatchObject({ noetig: 20, fehlt: 6, reserveFehlt: 0 });
  expect(lage.jeTermin).toMatchObject([{ noetig: 20, frei: 14 }]);
});

test("ohne freigegebene Zeit gibt es keinen Vorschlag, freigegeben gehen auch die Nacht und mehr als 16 Stunden am Tag", () => {
  const alles = Array.from({ length: 168 }, (_, i) => i);
  expect(planungRechnen(planung(6, { gesperrt: alles, maxStunden: null }), [termin({})], [], JETZT)).toMatchObject({ frei: 0, vorschlag: [] });

  // Nur Dienstag, der ganze Tag, ohne Grenze.
  const dienstag = Array.from({ length: 168 }, (_, i) => i).filter((i) => Math.floor(i / 24) !== 1);
  expect(planungRechnen(planung(24, { gesperrt: dienstag, maxStunden: null }), [termin({})], [], JETZT)).toMatchObject({
    frei: 24,
    fehlt: 0,
    vorschlag: [{ datum: "2027-01-05", uhrzeit: "00:00", endeUhrzeit: "23:59" }],
  });
});

test("kein Lerntermin liegt auf einem externen Termin oder einem eingeplanten Todo mit Uhrzeit", () => {
  const todo = (x: Partial<NonNullable<InhaltEintrag["todo"]>>) =>
    ({ todo: { zustand: "offen", faellig: null, uhrzeit: null, anfang: null, anfangUhrzeit: null, ende: null, endeUhrzeit: null, ...x } }) as InhaltEintrag;
  const extern: Belegung[] = [
    { datum: "2027-01-05", uhrzeit: "08:15", endeDatum: "2027-01-05", endeUhrzeit: "10:00" },
    // Ohne Ende eine Stunde, hier über Mitternacht.
    { datum: "2027-01-05", uhrzeit: "23:30", endeDatum: null, endeUhrzeit: null },
    { datum: "2027-01-07", uhrzeit: "20:00", endeDatum: "2027-01-08", endeUhrzeit: "06:00" },
    // Ganztägig, blockiert nichts.
    { datum: "2027-01-09", uhrzeit: null, endeDatum: null, endeUhrzeit: null },
  ];
  const todos = todoBelegungen([
    todo({ anfang: "2027-01-06", anfangUhrzeit: "12:00" }),
    todo({ zustand: "in_bearbeitung", anfang: "2027-01-06", anfangUhrzeit: "15:00", ende: "2027-01-06", endeUhrzeit: "17:00" }),
    // Erledigt, nur fällig oder ohne Uhrzeit: blockiert nichts.
    todo({ zustand: "erledigt", anfang: "2027-01-10", anfangUhrzeit: "08:00", ende: "2027-01-10", endeUhrzeit: "20:00" }),
    todo({ faellig: "2027-01-10", uhrzeit: "09:00" }),
    todo({ anfang: "2027-01-10" }),
  ]);
  // Alles frei, und mehr Stunden als Platz: Der Vorschlag füllt jede freie Lücke.
  const lage = planungRechnen(planung(200, { von: "2027-01-05", gesperrt: [], maxStunden: null }), [termin({})], [...extern, ...todos], JETZT);
  const zeiten = [
    ["2027-01-05 08:15", "2027-01-05 10:00"],
    ["2027-01-05 23:30", "2027-01-06 00:30"],
    ["2027-01-06 12:00", "2027-01-06 13:00"],
    ["2027-01-06 15:00", "2027-01-06 17:00"],
    ["2027-01-07 20:00", "2027-01-08 06:00"],
  ] as const;
  for (const l of lage.vorschlag) {
    for (const [von, bis] of zeiten) expect(`${l.datum} ${l.endeUhrzeit}` <= von || `${l.datum} ${l.uhrzeit}` >= bis).toBe(true);
  }
  // Sechs Tage zu 24 Stunden, weniger 2 + 1 + 1 + 2 + 10 auf halbe Stunden gerundet.
  expect(lage.frei).toBe(128);
  expect(lage.fehlt).toBe(72);
});

test("eine Spanne, die schon läuft, lässt Lernzeit bis vor ihrem letzten Tag; ein vergangenes Bis zählt nicht", () => {
  const kurs = termin({ art: "uebrige", name: "Kurs", datum: "2027-01-01", endeDatum: "2027-01-08" });
  const lage = planungRechnen(planung(4, { gesperrt: NACHTS, bis: "2027-01-02" }), [kurs], [], JETZT);
  expect(lage).toMatchObject({ bis: "2027-01-07", fehlt: 0 });
  expect(lage.vorschlag.at(-1)?.datum).toBe("2027-01-07");
});

test("20 Prozent Reserve kommen zur Lernzeit dazu, auch je Termin, und werden keine Lerntermine (Ticket 598)", () => {
  const rechnen = (n: number, reserve: boolean) => planungRechnen(planung(n, { reserve }), [termin({})], [], JETZT);
  const mit = rechnen(10, true);
  const ohne = rechnen(10, false);
  const zwoelf = { lernen: 10, reserve: 2, noetig: 12, frei: 14, fehlt: 0, reserveFehlt: 0 };
  expect(mit).toMatchObject(zwoelf);
  expect(mit.jeTermin).toMatchObject([zwoelf]);
  expect(ohne).toMatchObject({ reserve: 0, noetig: 10 });
  expect(ohne.jeTermin).toMatchObject([{ reserve: 0, noetig: 10 }]);
  expect(mit.vorschlag).toEqual(ohne.vorschlag);
  expect(mit.vorschlag.reduce((n, l) => n + stunden(l.uhrzeit, l.endeUhrzeit), 0)).toBe(10);

  // 13 h haben Platz, mit 2.6 h Reserve nicht. 0.5 h geben 0.1 h Reserve, ohne Gleitkommareste.
  expect(rechnen(13, true)).toMatchObject({ noetig: 15.6, fehlt: 0, reserveFehlt: 1.6 });
  expect(rechnen(13, true).vorschlag).toEqual(rechnen(13, false).vorschlag);
  expect(rechnen(20, true)).toMatchObject({ fehlt: 6, reserveFehlt: 4 });
  expect(rechnen(0.5, true)).toMatchObject({ reserve: 0.1, noetig: 0.6 });
});
