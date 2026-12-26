import { describe, expect, test } from "vitest";
import { filterLesen, filterSchreiben, grosseZeilen, LERNPHASEN, uebersichtZeilen, vorlagenMitStandard, weichtAb, type UebersichtDaten } from "../src/shared/wiederhol-filter";
import type { Filterwerte, Kartenthema, Listenkarte, WiederholSessionEintrag } from "../src/shared/schemas";

// Ticket 482, entschieden am 24. und 25.12.2026 vom Gründer: ein Filter für Sessions, Nacherzählungen und Karten der
// Übersicht. Siehe 03-lernablauf.md, "Wiederholen". Die Werte der Lernphasen stehen in der Tabelle des Tickets.

const JETZT = Date.parse("2026-12-25T12:00:00Z");
const vor = (tage: number) => new Date(JETZT - tage * 24 * 60 * 60 * 1000).toISOString();
let nr = 0;
const id = () => `00000000-0000-4000-8000-${String((nr += 1)).padStart(12, "0")}`;

type Offen = UebersichtDaten["sessions"][number];
const session = (name: string, teil: Partial<Offen> = {}): Offen => ({
  id: id(), themaId: null, thema: null, name, schritteErledigt: 0, schritte: 1, tiefe: "standard", zweck: null, pruefungInTagen: null, zuletztGelernt: vor(1), angelegtAm: vor(30), minuten: 10, ...teil,
});
const nacherzaehlung = (name: string, teil: Partial<WiederholSessionEintrag> = {}): WiederholSessionEintrag => ({
  id: id(), name, themaId: null, thema: null, datum: "2026-12-01", schritte: [], nacherzaehlungOffen: false, tiefe: "standard", zweck: null, pruefungInTagen: null,
  angelegtAm: vor(21), abgeschlossenAm: vor(20), faellig: vor(1), zuletztNacherzaehlt: null, ...teil,
});
const karten = (thema: string, teil: Partial<Kartenthema> = {}): Kartenthema => ({
  themaId: id(), thema, session: null, zweck: "beides", pruefungInTagen: null, zuletzt: vor(1), stapel: [{ prioritaet: "normal", geprueft: true, anzahl: 1, faelligSeit: vor(1), erstelltAm: vor(30) }], ...teil,
});
const daten = (teil: Partial<UebersichtDaten>): UebersichtDaten => ({ sessions: [], nacherzaehlungen: [], karten: [], ...teil });
const OFFEN: Filterwerte = { fokus: null, tiefe: null, zeit: null, eintraege: null, folge: "faellig" };
const zeigt = (d: UebersichtDaten, werte: Partial<Filterwerte> = {}) => {
  const { zeilen, ausgeblendet } = uebersichtZeilen(d, { ...OFFEN, ...werte }, JETZT);
  return { da: zeilen.map((z) => z.name), weg: ausgeblendet.map((z) => z.name) };
};

describe("Reihenfolge der gemischten Liste", () => {
  const d = daten({
    sessions: [session("Session", { zuletztGelernt: vor(5), pruefungInTagen: 30 })],
    nacherzaehlungen: [nacherzaehlung("Nacherzählung", { faellig: vor(2), zuletztNacherzaehlt: vor(40), pruefungInTagen: 9 })],
    karten: [
      karten("Herz", { pruefungInTagen: 9, zuletzt: vor(3), stapel: [{ prioritaet: "normal", geprueft: true, anzahl: 2, faelligSeit: vor(7), erstelltAm: vor(30) }] }),
      karten("Nie dran", { zuletzt: null, stapel: [{ prioritaet: "normal", geprueft: true, anzahl: 2, faelligSeit: vor(1), erstelltAm: vor(30) }] }),
    ],
  });

  test("am längsten fällig, eine angefangene Session zählt seit dem letzten Lernen", () => {
    expect(zeigt(d).da).toEqual(["Herz", "Session", "Nacherzählung", "Nie dran"]);
  });
  test("am längsten nicht wiederholt, nie Drangekommenes vorn", () => {
    expect(zeigt(d, { folge: "lange" }).da).toEqual(["Nie dran", "Nacherzählung", "Session", "Herz"]);
  });
  test("frühester Prüfungstermin, bei gleichem Termin am längsten fällig, ohne Termin am Schluss", () => {
    expect(zeigt(d, { folge: "pruefung" }).da).toEqual(["Herz", "Nacherzählung", "Session", "Nie dran"]);
  });
  // Ticket 491, entschieden am 25.12.2026 vom Gründer.
  test("zuletzt erstellt zählt das Erstellen, bei Karten die neuste passende, nicht das Lernen", () => {
    const e = daten({
      sessions: [session("Lunge", { angelegtAm: vor(14), zuletztGelernt: vor(1) })],
      nacherzaehlungen: [nacherzaehlung("Niere", { angelegtAm: vor(3), abgeschlossenAm: vor(2) })],
      karten: [
        karten("Herz", {
          stapel: [
            { prioritaet: "normal", geprueft: true, anzahl: 1, faelligSeit: vor(9), erstelltAm: vor(60) },
            { prioritaet: "niedrig", geprueft: false, anzahl: 1, faelligSeit: vor(1), erstelltAm: vor(1) },
          ],
        }),
      ],
    });
    expect(zeigt(e, { folge: "erstellt" }).da).toEqual(["Herz", "Niere", "Lunge"]);
    expect(zeigt(e, { folge: "erstellt", tiefe: "standard" }).da).toEqual(["Niere", "Lunge", "Herz"]);
  });
  test("am längsten nicht wiederholt stellt ein Thema mit lauter neuen Karten ans Ende", () => {
    const neu = karten("Neu", { zuletzt: null, stapel: [{ prioritaet: "normal", geprueft: false, anzahl: 2, faelligSeit: vor(1), erstelltAm: vor(1) }] });
    expect(zeigt(daten({ karten: [neu, karten("Herz")] }), { folge: "lange" }).da).toEqual(["Herz", "Neu"]);
  });
});

test("eine Nacherzählung erscheint erst, wenn sie fällig ist, auch nicht unter dem Ausgeblendeten", () => {
  const d = daten({ nacherzaehlungen: [nacherzaehlung("fällig", { faellig: vor(0) }), nacherzaehlung("morgen", { faellig: vor(-1), zuletztNacherzaehlt: vor(2) })] });
  expect(zeigt(d)).toEqual({ da: ["fällig"], weg: [] });
});

describe("Filter", () => {
  test("Fokus richtet sich nach dem Zweck des Themas, auch ohne angesetzte Prüfung", () => {
    const d = daten({
      sessions: [session("ohne Thema")],
      nacherzaehlungen: [nacherzaehlung("für beides", { zweck: "beides", faellig: vor(3) })],
      karten: [karten("für die Prüfung", { zweck: "pruefung" }), karten("für die Praxis", { zweck: "praxis" })],
    });
    expect(zeigt(d, { fokus: "pruefung" }).da).toEqual(["für beides", "für die Prüfung"]);
    expect(zeigt(d, { fokus: "praxis" }).da).toEqual(["für beides", "für die Praxis"]);
    expect(zeigt(d).weg).toEqual([]);
  });

  test("Detailtiefe filtert Sessions nach ihrer Tiefe und Karten nach der Priorität, ein leeres Thema fällt weg", () => {
    const d = daten({
      sessions: [session("Überblick", { tiefe: "ueberblick" }), session("Detail", { tiefe: "detail" })],
      karten: [karten("nur Niedrige", { stapel: [{ prioritaet: "niedrig", geprueft: true, anzahl: 3, faelligSeit: vor(9), erstelltAm: vor(30) }] })],
    });
    expect(zeigt(d, { tiefe: "standard" })).toEqual({ da: ["Überblick"], weg: ["nur Niedrige", "Detail"] });
    expect(zeigt(d, { tiefe: "detail" }).weg).toEqual([]);
    expect(zeigt(d, { tiefe: null }).weg).toEqual([]);
  });

  test("Zeit blendet Sessions mit längerer Restzeit aus und begrenzt die Karten pro Durchgang", () => {
    const d = daten({
      sessions: [session("lang", { minuten: 31 }), session("genau", { minuten: 30 })],
      karten: [karten("Herz", { stapel: [{ prioritaet: "normal", geprueft: true, anzahl: 12, faelligSeit: vor(9), erstelltAm: vor(30) }] })],
    });
    expect(zeigt(d, { zeit: 30 })).toEqual({ da: ["Herz", "genau"], weg: ["lang"] });
    const anzahl = (zeit: Filterwerte["zeit"]) => uebersichtZeilen(d, { ...OFFEN, zeit }, JETZT).zeilen.find((z) => z.art === "karten")?.anzahl;
    expect([anzahl(15), anzahl(30), anzahl(60), anzahl(null)]).toEqual([5, 10, 12, 12]);
  });

  test("fällig ist das Thema seit der ältesten passenden Karte", () => {
    const d = daten({
      karten: [
        karten("Herz", {
          stapel: [
            { prioritaet: "normal", geprueft: true, anzahl: 2, faelligSeit: vor(3), erstelltAm: vor(30) },
            { prioritaet: "niedrig", geprueft: true, anzahl: 4, faelligSeit: vor(9), erstelltAm: vor(30) },
          ],
        }),
      ],
    });
    expect(uebersichtZeilen(d, { ...OFFEN, tiefe: "standard" }, JETZT).zeilen).toMatchObject([{ anzahl: 2, faelligSeit: Date.parse(vor(3)) }]);
    expect(uebersichtZeilen(d, OFFEN, JETZT).zeilen).toMatchObject([{ anzahl: 6, faelligSeit: Date.parse(vor(9)) }]);
  });

  // Ticket 491, entschieden am 25.12.2026 vom Gründer: Was die Person erstellt, findet sie auch.
  test("nie beantwortete Karten zählen auch ohne Fokus mit und stehen sonst unter dem Ausgeblendeten", () => {
    const neu = { geprueft: false, anzahl: 3, faelligSeit: vor(1), erstelltAm: vor(1) };
    const d = daten({
      karten: [
        karten("gemischt", { stapel: [{ prioritaet: "normal", geprueft: true, anzahl: 2, faelligSeit: vor(5), erstelltAm: vor(30) }, { prioritaet: "normal", ...neu }] }),
        karten("ohne Thema", { zweck: null, stapel: [{ prioritaet: "niedrig", ...neu }] }),
      ],
    });
    const { zeilen, ausgeblendet } = uebersichtZeilen(d, LERNPHASEN[0].werte, JETZT);
    expect(zeilen).toMatchObject([{ name: "gemischt", passend: 5 }]);
    expect(ausgeblendet).toMatchObject([{ name: "ohne Thema", passend: 3 }]);
    expect(zeigt(d).da).toEqual(["gemischt", "ohne Thema"]);
  });
});

describe("Lernphasen", () => {
  test("stellen die Werte der Tabelle im Ticket ein", () => {
    expect(Object.fromEntries(LERNPHASEN.map((l) => [l.id, l.werte]))).toEqual({
      aktiv: { fokus: null, tiefe: "standard", zeit: 30, eintraege: 10, folge: "faellig" },
      locker: { fokus: null, tiefe: "standard", zeit: 15, eintraege: 3, folge: "faellig" },
      pruefung: { fokus: "pruefung", tiefe: "detail", zeit: 60, eintraege: null, folge: "pruefung" },
      langzeitpflege: { fokus: null, tiefe: "standard", zeit: 30, eintraege: 10, folge: "lange" },
    });
  });

  const aktiv = LERNPHASEN[0].werte;
  test("die gemerkte Wahl bleibt, auch angepasst; Unlesbares und eine unbekannte Vorlage werden Aktiv", () => {
    const angepasst = { vorlage: "locker", werte: { ...aktiv, zeit: 60 } };
    expect(filterLesen(JSON.stringify(angepasst), null)).toEqual(angepasst);
    expect(filterLesen("{kaputt", null)).toEqual({ vorlage: "aktiv", werte: aktiv });
    expect(filterLesen(JSON.stringify({ ...angepasst, vorlage: "gelöscht" }), null)).toEqual({ vorlage: "aktiv", werte: aktiv });
    expect(filterLesen(null, null)).toEqual({ vorlage: "aktiv", werte: aktiv });
  });
  test("ein vor Ticket 482 gespeichertes Pause wird Locker, Langzeitpflege bleibt", () => {
    const alt = (lage: string) => JSON.stringify({ wahl: { tiefe: "standard", fokus: "pruefung", lage, markiert: false }, uhr: 30 });
    expect(filterLesen(null, alt("pause"))).toMatchObject({ vorlage: "locker", werte: { zeit: 15, eintraege: 3 } });
    expect(filterLesen(null, alt("langzeitpflege")).vorlage).toBe("langzeitpflege");
    expect(filterLesen(null, alt("aktiv"))).toEqual({ vorlage: "aktiv", werte: aktiv });
  });
  // Ticket 484: Die Person ändert oder löscht in den Einstellungen die Vorlage, die sie in der Übersicht gewählt hat.
  test("eine geänderte Vorlage gilt sofort, ausser die Person hat in der Übersicht von Hand etwas angepasst", () => {
    const vorher = vorlagenMitStandard([]);
    const nachher = vorlagenMitStandard([{ id: "locker", name: null, werte: { ...aktiv, eintraege: 5 } }]);
    const locker = vorher.find((p) => p.id === "locker")?.werte ?? aktiv;

    const nurGewaehlt = filterSchreiben({ vorlage: "locker", werte: locker }, vorher);
    expect(filterLesen(nurGewaehlt, null, vorher).werte.eintraege).toBe(3);
    expect(filterLesen(nurGewaehlt, null, nachher)).toEqual({ vorlage: "locker", werte: { ...aktiv, eintraege: 5 } });
    // Gespeichert mit Ticket 482, ohne Anpassung.
    expect(filterLesen(JSON.stringify({ vorlage: "locker", werte: locker }), null, nachher).werte.eintraege).toBe(5);

    const vonHand = { vorlage: "locker", werte: { ...locker, zeit: 60 as const } };
    expect(filterLesen(filterSchreiben(vonHand, vorher), null, nachher)).toEqual(vonHand);
    // Von Hand zurück auf den alten Standard ist gegenüber der geänderten Vorlage eine Anpassung.
    expect(filterLesen(filterSchreiben({ vorlage: "locker", werte: locker }, nachher), null, nachher).werte).toEqual(locker);
  });
  test("ist die gewählte eigene Vorlage gelöscht, gilt Aktiv, auch wenn die Person Aktiv geändert hat", () => {
    const eigene = { id: "5f0c", name: "Praktikum", werte: { ...aktiv, zeit: 60 as const } };
    const wahl = filterSchreiben({ vorlage: eigene.id, werte: { ...eigene.werte, tiefe: null } }, vorlagenMitStandard([eigene]));
    const geaendert = { id: "aktiv", name: null, werte: { ...aktiv, zeit: 15 as const } };
    expect(filterLesen(wahl, null, vorlagenMitStandard([geaendert]))).toEqual({ vorlage: "aktiv", werte: geaendert.werte });
  });
  test("angepasst heisst: ein Wert weicht von der Vorlage ab", () => {
    expect(weichtAb(aktiv, aktiv)).toBe(false);
    expect(weichtAb({ ...aktiv, tiefe: null }, aktiv)).toBe(true);
  });
});

// Ticket 498, entschieden am 25.12.2026 vom Gründer.
describe("die grosse Ansicht", () => {
  const thema = id();
  const schlaf = id();
  const einzeln = (frage: string, faellig: string, teil: Partial<Listenkarte> = {}): Listenkarte => ({
    id: id(), lernzielId: id(), themaId: thema, thema: "Herz", kurznummer: "L1", frage, antwort: "", stand: "hinted", prioritaet: "normal", unklar: false, gesperrt: false, booster: false,
    faellig, session: { id: schlaf, name: "Schlafapnoe" }, zweck: "beides", pruefungInTagen: null, zuletzt: vor(20), erstelltAm: vor(30), ...teil,
  });
  const d = {
    sessions: [session("Angefangen", { zuletztGelernt: vor(2) })],
    nacherzaehlungen: [nacherzaehlung("Fällig", { faellig: vor(1) }), nacherzaehlung("Später", { faellig: vor(-5), zuletztNacherzaehlt: vor(3) })],
    karten: [
      einzeln("jung", vor(3)),
      einzeln("alt", vor(60)),
      einzeln("später", vor(-4)),
      einzeln("ohne Thema", vor(-9), { themaId: null, thema: null, zweck: null, unklar: true }),
      einzeln("unwichtig", vor(1), { themaId: id(), thema: "Niere", prioritaet: "niedrig" }),
    ],
  };
  const namen = (werte: Partial<Filterwerte>, markiert = false) => {
    const g = grosseZeilen(d, { ...OFFEN, ...werte }, markiert, JETZT);
    return { jetzt: g.jetzt.map((z) => z.name), spaeter: g.spaeter.map((z) => z.name), weg: g.ausgeblendet.map((z) => z.name) };
  };

  test("ein Thema ist dran, sobald eine Karte fällig ist, die am längsten fällige zählt; Karten ohne Thema stehen unter ihrer Session", () => {
    expect(namen({ tiefe: "standard" })).toEqual({ jetzt: ["Herz", "Angefangen", "Fällig"], spaeter: ["Später", "Schlafapnoe"], weg: ["Niere"] });
    const [herz] = grosseZeilen(d, OFFEN, false, JETZT).jetzt;
    if (herz?.art !== "karten") throw new Error("Herz fehlt");
    expect(herz.karten.map((k) => k.frage)).toEqual(["alt", "jung", "später"]);
    expect(herz.faellige.map((k) => k.frage)).toEqual(["alt", "jung"]);
  });
  test("Markiert zeigt nur Karten mit ?, unabhängig vom Filter und ohne Sessions", () => {
    expect(namen({ fokus: "pruefung", tiefe: "ueberblick" }, true)).toEqual({ jetzt: [], spaeter: ["Schlafapnoe"], weg: [] });
  });
});
