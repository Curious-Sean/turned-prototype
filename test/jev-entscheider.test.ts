import { describe, expect, test } from "vitest";
import { entscheiderFest, entscheiderMitJev, type Einordnung } from "../src/server/entscheider";
import { KostenlimitErreicht } from "../src/server/gateway";
import { jevErstellen } from "../src/server/jev";

// Jev übernimmt den Entscheider, Ticket 20. Siehe 01-architektur.md, "Entscheider": Der Code spricht eine feste
// Schnittstelle an, unter einer Konfidenzschwelle entscheidet das Lehrmodell. Die API von Jev ist durch ein `fetch`
// ersetzt, das pro Frage eine feste Wahl mit ihrer Wahrscheinlichkeit gibt. Das Lehrmodell ist eine feste Einordnung.

type Antworten = Record<string, [wahl: string, wahrscheinlichkeit: number]>;

/** Jev, der jede Frage nach `antworten` beantwortet. `aufrufe` zählt die Anfragen. */
function jevMit(antworten: Antworten | "ausfall", absichten: Record<string, number> = {}) {
  const zaehler = { aufrufe: 0 };
  const jev = jevErstellen({
    schluessel: "ts-test",
    fetch: (_url, init) => {
      zaehler.aufrufe += 1;
      if (antworten === "ausfall") return Promise.resolve(new Response("Service Unavailable", { status: 503 }));
      const { questions } = JSON.parse(init?.body as string) as { questions: Record<string, { type: string }> };
      const answers = Object.fromEntries(
        Object.keys(questions).map((id): [string, unknown] => {
          if (questions[id]?.type === "noul") return [id, { noul: absichten[id] ?? 0 }];
          const [wahl, p] = antworten[id] ?? ["?", 0];
          return [id, { choice: wahl, probabilities: { [wahl]: p }, confidence: p }];
        }),
      );
      return Promise.resolve(new Response(JSON.stringify({ answers })));
    },
  });
  return { jev, zaehler };
}

const VOM_LEHRMODELL: Einordnung = {
  weiterleitung: "antwort",
  eigenerVersuch: true,
  diagrammArt: null,
  lernhandlung: "reaktiv",
  art: "antwort_ohne_begruendung",
  konfidenz: null,
};

const EINGABE = { personId: "p", sessionId: "s", frage: "Was macht ein ACE-Hemmer mit der Nachlast?", text: "Wozu brauch ich das?" };

// "versuch" und "diagrammart" zählen nur bei Antwort und Visualisierung, hier also nicht, auch unter der Schwelle.
const SICHER_MOTIVATIONAL: Antworten = {
  weiterleitung: ["abweichung", 0.96],
  versuch: ["ja", 0.5],
  diagrammart: ["begriffe", 0.4],
  art: ["organisatorisches", 0.91],
};

describe("Jev ordnet Eingaben ein", () => {
  test("über der Schwelle gilt Jevs Einordnung, die Lernhandlung folgt aus der Art, die Konfidenz ist die kleinste Wahrscheinlichkeit", async () => {
    const { jev } = jevMit(SICHER_MOTIVATIONAL);
    const entscheider = entscheiderMitJev({ jev, lehrmodell: entscheiderFest(VOM_LEHRMODELL), schwelle: 0.9 });

    expect(await entscheider.einordnen(EINGABE)).toEqual({
      weiterleitung: "abweichung",
      eigenerVersuch: false,
      diagrammArt: null,
      lernhandlung: "kein_lernanliegen",
      art: "organisatorisches",
      konfidenz: 0.91,
    });
  });

  test("liegt eine Wahl unter der Schwelle, entscheidet das Lehrmodell", async () => {
    const { jev } = jevMit({ ...SICHER_MOTIVATIONAL, art: ["gruss", 0.62] });
    const entscheider = entscheiderMitJev({ jev, lehrmodell: entscheiderFest(VOM_LEHRMODELL), schwelle: 0.9 });

    expect(await entscheider.einordnen(EINGABE)).toEqual(VOM_LEHRMODELL);
  });

  test("die Schwelle ist einstellbar: dieselbe Wahl gilt unter einer tieferen Schwelle", async () => {
    const { jev } = jevMit({ ...SICHER_MOTIVATIONAL, art: ["gruss", 0.62] });
    const entscheider = entscheiderMitJev({ jev, lehrmodell: entscheiderFest(VOM_LEHRMODELL), schwelle: 0.6 });

    expect(await entscheider.einordnen(EINGABE)).toMatchObject({ art: "gruss", konfidenz: 0.62 });
  });

  // Ticket 557: drei Ja-Nein-Fragen neben der Wahl, jede mit ihrer eigenen Schwelle.
  test.each<[string, Record<string, number>, Pick<Einordnung, "weiterleitung" | "dazu">]>([
    ["Antwort und Planwunsch", { antwort: 0.9, plan: 0.9 }, { weiterleitung: "antwort", dazu: ["plan", "abweichung"] }],
    ["ein Planwunsch unter seiner Schwelle ändert den Plan nicht", { antwort: 0.9, plan: 0.69 }, { weiterleitung: "antwort", dazu: ["abweichung"] }],
    ["ohne ein Ja bleibt die Wahl", { antwort: 0.4, plan: 0.6, motivation: 0.6 }, { weiterleitung: "abweichung" }],
  ])("%s, die Wahl war Abweichung", async (_name, absichten, erwartet) => {
    const entscheider = entscheiderMitJev({ jev: jevMit(SICHER_MOTIVATIONAL, absichten).jev, lehrmodell: entscheiderFest(VOM_LEHRMODELL), schwelle: 0.9 });
    const { weiterleitung, dazu } = await entscheider.einordnen(EINGABE);
    expect({ weiterleitung, ...(dazu ? { dazu } : {}) }).toEqual(erwartet);
  });

  test("wer ohne Lust aufhören will, bekommt die Pause", async () => {
    const wahl: Antworten = { ...SICHER_MOTIVATIONAL, weiterleitung: ["pause", 0.96] };
    const entscheider = entscheiderMitJev({ jev: jevMit(wahl, { motivation: 0.95 }).jev, lehrmodell: entscheiderFest(VOM_LEHRMODELL), schwelle: 0.9 });
    expect((await entscheider.einordnen(EINGABE)).weiterleitung).toBe("pause");
  });

  test("eine reine Antwort bleibt ohne Zusatz", async () => {
    const wahl: Antworten = { ...SICHER_MOTIVATIONAL, weiterleitung: ["antwort", 0.96], versuch: ["ja", 0.95], art: ["antwort_mit_begruendung", 0.95] };
    const entscheider = entscheiderMitJev({ jev: jevMit(wahl, { antwort: 0.95 }).jev, lehrmodell: entscheiderFest(VOM_LEHRMODELL), schwelle: 0.9 });
    expect(await entscheider.einordnen(EINGABE)).not.toHaveProperty("dazu");
  });

  test("Jev kennt die Weiterleitungen aus 03-lernablauf.md und fragt nach Versuch und Art des Diagramms, nicht nach einem Grund der Abweichung", async () => {
    const fragen: Record<string, { criteria: Record<string, string> }>[] = [];
    const jev = jevErstellen({
      schluessel: "ts-test",
      fetch: (_url, init) => {
        fragen.push((JSON.parse(init?.body as string) as { questions: Record<string, { criteria: Record<string, string> }> }).questions);
        return Promise.resolve(new Response("Service Unavailable", { status: 503 }));
      },
    });
    await entscheiderMitJev({ jev, lehrmodell: entscheiderFest(VOM_LEHRMODELL), schwelle: 0.9 }).einordnen(EINGABE);

    expect(Object.keys(fragen[0] ?? {})).toEqual(["weiterleitung", "versuch", "diagrammart", "art"]);
    expect(Object.keys(fragen[0]?.weiterleitung?.criteria ?? {})).toEqual([
      "antwort",
      "nebenfrage",
      "visualisierung",
      "websuche",
      "frage_unklar",
      "plan",
      "pause",
      "abweichung",
      "sonstiges",
    ]);
    expect(Object.keys(fragen[0]?.versuch?.criteria ?? {})).toEqual(["ja", "nein"]);
    expect(Object.keys(fragen[0]?.diagrammart?.criteria ?? {})).toEqual(["keine", "ueberblick", "ablauf", "begriffe", "ursachen", "vergleich", "zeit", "mengen", "eigene"]);
  });

  test("bei einer Antwort zählt Jevs Urteil, ob ein eigener Versuch vorliegt, unter der Schwelle entscheidet das Lehrmodell", async () => {
    const ohneVersuch: Antworten = { weiterleitung: ["antwort", 0.95], versuch: ["nein", 0.93], diagrammart: ["keine", 0.99], art: ["erklaerung_verlangen", 0.96] };
    const sicher = entscheiderMitJev({ jev: jevMit(ohneVersuch).jev, lehrmodell: entscheiderFest(VOM_LEHRMODELL), schwelle: 0.9 });
    const unsicher = entscheiderMitJev({
      jev: jevMit({ ...ohneVersuch, versuch: ["nein", 0.6] }).jev,
      lehrmodell: entscheiderFest(VOM_LEHRMODELL),
      schwelle: 0.9,
    });

    expect(await sicher.einordnen(EINGABE)).toEqual({
      weiterleitung: "antwort",
      eigenerVersuch: false,
      diagrammArt: null,
      lernhandlung: "ki_denkt",
      art: "erklaerung_verlangen",
      konfidenz: 0.93,
    });
    expect(await unsicher.einordnen(EINGABE)).toEqual(VOM_LEHRMODELL);
  });

  test("bei einer Visualisierung gilt die genannte Art über der Schwelle, darunter gilt keine Art, ohne das Lehrmodell", async () => {
    const zeitstrahl: Antworten = { weiterleitung: ["visualisierung", 0.97], versuch: ["nein", 0.99], diagrammart: ["zeit", 0.92], art: ["material_erstellen_lassen", 0.95] };
    const sicher = entscheiderMitJev({ jev: jevMit(zeitstrahl).jev, lehrmodell: entscheiderFest(VOM_LEHRMODELL), schwelle: 0.9 });
    const unsicher = entscheiderMitJev({
      jev: jevMit({ ...zeitstrahl, diagrammart: ["zeit", 0.5] }).jev,
      lehrmodell: entscheiderFest(VOM_LEHRMODELL),
      schwelle: 0.9,
    });

    expect(await sicher.einordnen(EINGABE)).toMatchObject({ weiterleitung: "visualisierung", diagrammArt: "zeit", konfidenz: 0.92 });
    expect(await unsicher.einordnen(EINGABE)).toMatchObject({ weiterleitung: "visualisierung", diagrammArt: null, konfidenz: 0.95 });
  });

  test("fällt Jev aus, entscheidet das Lehrmodell", async () => {
    const { jev, zaehler } = jevMit("ausfall");
    const entscheider = entscheiderMitJev({ jev, lehrmodell: entscheiderFest(VOM_LEHRMODELL), schwelle: 0.9 });

    expect(await entscheider.einordnen(EINGABE)).toEqual(VOM_LEHRMODELL);
    // Ticket 557: die Wahl und die drei Ja-Nein-Fragen.
    expect(zaehler.aufrufe).toBe(2);
  });
});

const SCHLEIFE = {
  personId: "p",
  sessionId: "s",
  frage: "Welche zwei Kriterien aus der Definition auf S. 8 fehlen dir noch?",
  offen: ["Kein nächtliches Erwachen spricht für habituelles Schnarchen", "Normaler Gasaustausch spricht für habituelles Schnarchen"],
  antwort: "Das Kind wacht nachts nicht auf.",
};

describe("Jev urteilt in der Schleife über den Fortschritt", () => {
  test("über der Schwelle gilt Jevs Urteil mit seiner Wahrscheinlichkeit", async () => {
    const { jev } = jevMit({ fortschritt: ["fortschritt", 0.94] });
    const entscheider = entscheiderMitJev({ jev, lehrmodell: entscheiderFest(VOM_LEHRMODELL), schwelle: 0.9 });

    expect(await entscheider.fortschrittBeurteilen?.(SCHLEIFE)).toEqual({ fortschritt: true, eigenerVersuch: true, konfidenz: 0.94 });
  });

  test("kein Fortschritt ist ebenso ein Urteil", async () => {
    const { jev } = jevMit({ fortschritt: ["kein_fortschritt", 0.97] });
    const entscheider = entscheiderMitJev({ jev, lehrmodell: entscheiderFest(VOM_LEHRMODELL), schwelle: 0.9 });

    expect(await entscheider.fortschrittBeurteilen?.(SCHLEIFE)).toEqual({ fortschritt: false, eigenerVersuch: true, konfidenz: 0.97 });
  });

  // 03-lernablauf.md, Zeile "Antwort": Als Turn ohne Fortschritt zählt nur eine Eingabe mit eigenem Versuch.
  test("eine Antwort ohne eigenen Versuch ist kein Fortschritt und kein Versuch", async () => {
    const { jev } = jevMit({ fortschritt: ["kein_versuch", 0.95] });
    const entscheider = entscheiderMitJev({ jev, lehrmodell: entscheiderFest(VOM_LEHRMODELL), schwelle: 0.9 });

    expect(await entscheider.fortschrittBeurteilen?.({ ...SCHLEIFE, antwort: "Keine Ahnung, sag du es mir." })).toEqual({
      fortschritt: false,
      eigenerVersuch: false,
      konfidenz: 0.95,
    });
  });

  test("unter der Schwelle oder bei Ausfall urteilt Jev nicht, der Code leitet den Fortschritt aus den Punkten ab", async () => {
    const unsicher = entscheiderMitJev({ jev: jevMit({ fortschritt: ["fortschritt", 0.7] }).jev, lehrmodell: entscheiderFest(VOM_LEHRMODELL), schwelle: 0.9 });
    const ausfall = entscheiderMitJev({ jev: jevMit("ausfall").jev, lehrmodell: entscheiderFest(VOM_LEHRMODELL), schwelle: 0.9 });

    expect(await unsicher.fortschrittBeurteilen?.(SCHLEIFE)).toBeNull();
    expect(await ausfall.fortschrittBeurteilen?.(SCHLEIFE)).toBeNull();
  });
});

// Ticket 91: Jev urteilt pro Bewertungspunkt (ADR 0002, Ergänzung vom 12.12.2026). Eine Wahlfrage pro Punkt, alle in
// einer Anfrage. Unter der Schwelle urteilt Jev über diesen Punkt nicht, das Lehrmodell übernimmt ihn.
const LAGE = "Frage:\nWas macht ein ACE-Hemmer mit der Nachlast?\n\nBewertungspunkte:\n1. ACE-Hemmer senken die Nachlast\n2. Das Herz pumpt mit weniger Kraft\n\nAntwort der Person:\nDie Nachlast steigt.";
const PUNKTE = ["ACE-Hemmer senken die Nachlast", "Das Herz pumpt mit weniger Kraft"];

describe("Jev urteilt pro Bewertungspunkt", () => {
  test("ein Aufruf pro Antwort mit einer Wahlfrage pro Punkt und einer zur Begründung, über der Schwelle gilt Jevs Urteil", async () => {
    const anfragen: { state: string; questions: Record<string, { type: string; instructions: string; criteria: Record<string, string> }> }[] = [];
    const jev = jevErstellen({
      schluessel: "ts-test",
      fetch: (_url, init) => {
        const koerper = JSON.parse(init?.body as string) as (typeof anfragen)[number];
        anfragen.push(koerper);
        const wahl: Record<string, [string, number]> = { punkt_1: ["falsch", 0.95], punkt_2: ["fehlt", 0.92], begruendung: ["ganz_falsch", 0.91] };
        const answers = Object.fromEntries(
          Object.keys(koerper.questions).map((id) => {
            const [w, p] = wahl[id] ?? ["?", 0];
            return [id, { choice: w, probabilities: { [w]: p }, confidence: p }];
          }),
        );
        return Promise.resolve(new Response(JSON.stringify({ answers })));
      },
    });
    const entscheider = entscheiderMitJev({ jev, lehrmodell: entscheiderFest(VOM_LEHRMODELL), schwelle: 0.9 });

    expect(await entscheider.punkteBeurteilen?.(LAGE, PUNKTE, EINGABE)).toEqual({
      punkte: [
        { urteil: "falsch", wahrscheinlichkeit: 0.95 },
        { urteil: "fehlt", wahrscheinlichkeit: 0.92 },
      ],
      begruendung: { ganzFalsch: true, wahrscheinlichkeit: 0.91 },
    });
    expect(anfragen).toHaveLength(1);
    expect(anfragen[0]?.state).toBe(LAGE);
    const { begruendung, ...punktfragen } = anfragen[0]?.questions ?? {};
    expect(Object.keys(punktfragen)).toEqual(["punkt_1", "punkt_2"]);
    expect(begruendung?.type).toBe("choice");
    expect(Object.keys(begruendung?.criteria ?? {})).toEqual(["ganz_falsch", "nicht_ganz_falsch"]);
    for (const [i, frage] of Object.values(punktfragen).entries()) {
      expect(frage.type).toBe("choice");
      expect(frage.instructions).toContain(`Punkt ${String(i + 1)}: ${PUNKTE[i] ?? ""}`);
      expect(Object.keys(frage.criteria)).toEqual(["vorhanden", "fehlt", "falsch", "nicht_gefragt"]);
    }
  });

  test("unter der Schwelle überlässt Jev Punkt und Begründung dem Lehrmodell, bei Ausfall alles", async () => {
    const unsicher = entscheiderMitJev({
      jev: jevMit({ punkt_1: ["vorhanden", 0.97], punkt_2: ["nicht_gefragt", 0.6], begruendung: ["nicht_ganz_falsch", 0.7] }).jev,
      lehrmodell: entscheiderFest(VOM_LEHRMODELL),
      schwelle: 0.9,
    });
    const ausfall = entscheiderMitJev({ jev: jevMit("ausfall").jev, lehrmodell: entscheiderFest(VOM_LEHRMODELL), schwelle: 0.9 });

    expect(await unsicher.punkteBeurteilen?.(LAGE, PUNKTE, EINGABE)).toEqual({ punkte: [{ urteil: "vorhanden", wahrscheinlichkeit: 0.97 }, null], begruendung: null });
    expect(await ausfall.punkteBeurteilen?.(LAGE, PUNKTE, EINGABE)).toEqual({ punkte: [null, null], begruendung: null });
  });
});

// Ticket 109: Jev prüft jede Antwort von Turny in der Schleife mit dem Abschreibtest (03-lernablauf.md, "Hinweise").
// Eine Wahlfrage pro Antwort. Unter der Schwelle oder bei Ausfall gilt "nicht verraten", gefällt vom Code.
const VERRATSFALL = {
  personId: "p",
  sessionId: "s",
  frage: "Was macht ein ACE-Hemmer mit der Nachlast, und was folgt daraus für das Herz?",
  antwort: "ACE-Hemmer erhöhen die Nachlast.",
  offen: [
    { wortlaut: "ACE-Hemmer senken die Nachlast", urteil: "falsch" as const },
    { wortlaut: "Das Herz pumpt mit weniger Kraft", urteil: "fehlt" as const },
  ],
  turny: 'Du sagst, ACE-Hemmer erhöhen die Nachlast. Das stimmt leider nicht.\n\n<hinweis kategorie="eingrenzen">Was folgt für das Herz?</hinweis>\n\n<frage>Was macht das Herz dann?</frage>',
};

describe("Jev prüft, ob Turny die Lösung verraten hat", () => {
  test("ein Aufruf mit einer Wahlfrage, über der Schwelle gilt Jevs Urteil", async () => {
    const anfragen: { state: string; questions: Record<string, { type: string; criteria: Record<string, string> }> }[] = [];
    const jev = jevErstellen({
      schluessel: "ts-test",
      fetch: (_url, init) => {
        anfragen.push(JSON.parse(init?.body as string) as (typeof anfragen)[number]);
        return Promise.resolve(new Response(JSON.stringify({ answers: { verraten: { choice: "verraten", probabilities: { verraten: 0.93 }, confidence: 0.9 } } })));
      },
    });
    const entscheider = entscheiderMitJev({ jev, lehrmodell: entscheiderFest(VOM_LEHRMODELL), schwelle: 0.9 });

    expect(await entscheider.verratPruefen?.(VERRATSFALL)).toEqual({ verraten: true, von: "jev", wahrscheinlichkeit: 0.93 });
    expect(anfragen).toHaveLength(1);
    expect(Object.keys(anfragen[0]?.questions ?? {})).toEqual(["verraten"]);
    expect(anfragen[0]?.questions.verraten?.type).toBe("choice");
    expect(Object.keys(anfragen[0]?.questions.verraten?.criteria ?? {})).toEqual(["verraten", "nicht_verraten"]);
  });

  test("Jev sieht Frage, Antwort, die offenen Punkte mit ihrem Urteil und Turnys sichtbaren Text ohne Tags", async () => {
    let lage = "";
    const jev = jevErstellen({
      schluessel: "ts-test",
      fetch: (_url, init) => {
        lage = (JSON.parse(init?.body as string) as { state: string }).state;
        return Promise.resolve(new Response(JSON.stringify({ answers: { verraten: { choice: "nicht_verraten", probabilities: { nicht_verraten: 0.95 }, confidence: 0.9 } } })));
      },
    });
    const entscheider = entscheiderMitJev({ jev, lehrmodell: entscheiderFest(VOM_LEHRMODELL), schwelle: 0.9 });

    expect(await entscheider.verratPruefen?.(VERRATSFALL)).toEqual({ verraten: false, von: "jev", wahrscheinlichkeit: 0.95 });
    expect(lage).toContain("Frage an die Person:\nWas macht ein ACE-Hemmer mit der Nachlast, und was folgt daraus für das Herz?");
    expect(lage).toContain("Antwort der Person:\nACE-Hemmer erhöhen die Nachlast.");
    // Ein Punkt "falsch" steht als solcher da: Turnys Urteil über die Aussage der Person verrät nichts (Abschreibtest).
    expect(lage).toContain("- ACE-Hemmer senken die Nachlast (die Person sagte dazu etwas Falsches)\n- Das Herz pumpt mit weniger Kraft (fehlt)");
    expect(lage).toContain("Turnys Antwort an die Person:\nDu sagst, ACE-Hemmer erhöhen die Nachlast. Das stimmt leider nicht.\n\nWas folgt für das Herz?\n\nWas macht das Herz dann?");
  });

  test("unter der Schwelle oder bei Ausfall gilt nicht verraten, gefällt vom Code", async () => {
    const unsicher = entscheiderMitJev({ jev: jevMit({ verraten: ["verraten", 0.7] }).jev, lehrmodell: entscheiderFest(VOM_LEHRMODELL), schwelle: 0.9 });
    const ausfall = entscheiderMitJev({ jev: jevMit("ausfall").jev, lehrmodell: entscheiderFest(VOM_LEHRMODELL), schwelle: 0.9 });

    expect(await unsicher.verratPruefen?.(VERRATSFALL)).toEqual({ verraten: false, von: "code", wahrscheinlichkeit: 0.7 });
    expect(await ausfall.verratPruefen?.(VERRATSFALL)).toEqual({ verraten: false, von: "code", wahrscheinlichkeit: null });
  });
});

// Ticket 436, entschieden am 23.12.2026 vom Gründer: Das Kostenlimit gilt für alle Kosten, die turned trägt. Am Limit
// stoppt der Ablauf, der Entscheider weicht nicht aufs Lehrmodell aus.
describe("Jev am Kostenlimit", () => {
  const BIS = new Date("2026-12-28T00:00:00Z");
  function amLimit(eigenerSchluessel?: string) {
    const zaehler = { jev: 0, lehrmodell: 0 };
    const jev = jevErstellen({
      schluessel: "ts-turned",
      ...(eigenerSchluessel ? { eigenerSchluessel: () => Promise.resolve({ schluessel: eigenerSchluessel, modell: null }) } : {}),
      kostenlimit: { pruefen: () => Promise.resolve({ erreicht: true, bis: BIS }) },
      fetch: (_url, init) => {
        zaehler.jev += 1;
        const { questions } = JSON.parse(init?.body as string) as { questions: Record<string, unknown> };
        const answers = Object.fromEntries(
          Object.keys(questions).map((id) => {
            const [wahl, p] = SICHER_MOTIVATIONAL[id] ?? ["?", 0];
            return [id, { choice: wahl, probabilities: { [wahl]: p }, confidence: p }];
          }),
        );
        return Promise.resolve(new Response(JSON.stringify({ answers })));
      },
    });
    const fest = entscheiderFest(VOM_LEHRMODELL);
    const lehrmodell = {
      ...fest,
      einordnen: (e: typeof EINGABE) => {
        zaehler.lehrmodell += 1;
        return fest.einordnen(e);
      },
    };
    return { entscheider: entscheiderMitJev({ jev, lehrmodell, schwelle: 0.9 }), zaehler };
  }

  test("über den Schlüssel von turned: kein Aufruf an Jev, kein Lehrmodell, der Entscheider wirft KostenlimitErreicht", async () => {
    const { entscheider, zaehler } = amLimit();

    await expect(entscheider.einordnen(EINGABE)).rejects.toBeInstanceOf(KostenlimitErreicht);
    await expect(entscheider.punkteBeurteilen?.("Lage", ["Punkt"], EINGABE)).rejects.toBeInstanceOf(KostenlimitErreicht);
    expect(zaehler).toEqual({ jev: 0, lehrmodell: 0 });
  });

  test("mit eigenem Jev-Schlüssel läuft Jev auch am Limit", async () => {
    const { entscheider, zaehler } = amLimit("ts-eigen");

    expect(await entscheider.einordnen(EINGABE)).toMatchObject({ weiterleitung: "abweichung" });
    expect(zaehler).toEqual({ jev: 2, lehrmodell: 0 });
  });
});
