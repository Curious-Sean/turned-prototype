import { describe, expect, test } from "vitest";
import { antwortZerlegen, belegLesen, belegteAbschnitte, hinweisLesen, ohneZitate, sichtbar } from "../src/shared/antwort";

// Turnys Antwort im Schritt: Aussagen mit Belegen dahinter, am Ende die Frage im Tag <frage>. Ticket 13.

describe("antwortZerlegen", () => {
  test("der Hinweis steht für sich, zwischen Rückmeldung und Frage, mit der Kategorie, die Turny nennt (Ticket 17)", () => {
    expect(
      antwortZerlegen(
        'Leider nicht korrekt.\n\n<hinweis kategorie="anker">Das stand auf Seite 1. [D1 S. 1] Was hiess es?</hinweis>\n<frage>Was senkt er?</frage>',
      ),
    ).toEqual({
      abschnitte: [{ text: "Leider nicht korrekt.", beleg: null }],
      hinweis: {
        kategorie: "anker",
        abschnitte: [
          { text: "Das stand auf Seite 1.", beleg: { dokument: "D1", seite: 1, zeitmarke: null } },
          { text: "Was hiess es?", beleg: null },
        ],
      },
      frage: "Was senkt er?",
    });
  });

  test("ein Hinweis pro Turn: Schreibt Turny mehrere, gilt der erste, die übrigen fallen weg (Ticket 88)", () => {
    expect(
      antwortZerlegen('Nein.\n<hinweis kategorie="eingrenzen">Denk an den Druck.</hinweis>\n<hinweis kategorie="anker">Seite 1.</hinweis>\n<frage>Was?</frage>'),
    ).toEqual({
      abschnitte: [{ text: "Nein.", beleg: null }],
      hinweis: { kategorie: "eingrenzen", abschnitte: [{ text: "Denk an den Druck.", beleg: null }] },
      frage: "Was?",
    });
  });

  test("ein Hinweis ohne oder mit unbekannter Kategorie hat keine", () => {
    expect(antwortZerlegen("<hinweis>Denk an den Druck.</hinweis><frage>Was?</frage>").hinweis).toEqual({
      kategorie: null,
      abschnitte: [{ text: "Denk an den Druck.", beleg: null }],
    });
    expect(antwortZerlegen('<hinweis kategorie="raten">Rate.</hinweis><frage>Was?</frage>').hinweis?.kategorie).toBeNull();
  });

  test("mitten im Stream gilt ein angefangener Hinweis schon als Hinweis", () => {
    expect(antwortZerlegen('Leider nicht.\n<hinweis kategorie="widerspruch">Wenn das stimmt, wo')).toEqual({
      abschnitte: [{ text: "Leider nicht.", beleg: null }],
      hinweis: { kategorie: "widerspruch", abschnitte: [{ text: "Wenn das stimmt, wo", beleg: null }] },
      frage: null,
    });
  });

  test("jede Aussage endet mit ihrem Beleg, die Frage steht für sich", () => {
    expect(
      antwortZerlegen(
        "Danke. ACE-Hemmer senken die Nachlast. [D1 S. 1] Das Herz pumpt leichter. [D2 S. 12]\n\n<frage>Warum?</frage>",
      ),
    ).toEqual({
      abschnitte: [
        { text: "Danke. ACE-Hemmer senken die Nachlast.", beleg: { dokument: "D1", seite: 1, zeitmarke: null } },
        { text: "Das Herz pumpt leichter.", beleg: { dokument: "D2", seite: 12, zeitmarke: null } },
      ],
      frage: "Warum?",
    });
  });

  test("ein Transkript belegt mit der Zeitmarke, vor der Aussage wie eine Marke mit Zeilen (Ticket 132)", () => {
    const d3 = { dokument: "D3", seite: null, zeitmarke: "00:12:30" };
    expect(antwortZerlegen("[D3 00:12:30] Erst Funken.").abschnitte).toEqual([{ text: "Erst Funken.", beleg: d3, vorn: true }]);
    // Eine ältere Nachricht mit der Zeitmarke dahinter: Der Knopf steht weiter hinter derselben Aussage.
    // Ticket 139: Die Marke am Zeilenende trägt den Satz davor.
    expect(antwortZerlegen("Erst Funken. [D3 00:12:30]").abschnitte).toEqual([{ text: "Erst Funken.", beleg: d3 }]);
  });

  test("Text ohne Beleg bleibt ein Abschnitt ohne Beleg", () => {
    expect(antwortZerlegen("Gut. Weiter geht's.")).toEqual({
      abschnitte: [{ text: "Gut. Weiter geht's.", beleg: null }],
      frage: null,
    });
  });

  test("nur eine Frage ergibt keine Abschnitte", () => {
    expect(antwortZerlegen("<frage>Wie gut kannst du das?</frage>")).toEqual({ abschnitte: [], frage: "Wie gut kannst du das?" });
  });

  test("mitten im Stream: eine angefangene Frage und ein halber Tag", () => {
    expect(antwortZerlegen("Danke. [D1 S. 2]\n\n<frage>Was senkt")).toEqual({
      abschnitte: [{ text: "Danke.", beleg: { dokument: "D1", seite: 2, zeitmarke: null } }],
      frage: "Was senkt",
    });
    expect(antwortZerlegen("Danke.\n\n<fra")).toEqual({ abschnitte: [{ text: "Danke.", beleg: null }], frage: null });
  });
});

// Ticket 15: Mit einer Frage legt Turny im Tag <fragedaten> verborgen die Bewertungspunkte fest. Die Person sieht sie
// nicht, auch nicht mitten im Stream.
const DATEN = '<fragedaten>{"lernziel":"L2","punkte":[{"wortlaut":"senkt die Nachlast","fundstelle":"[D1 S. 1]"}]}</fragedaten>';

describe("sichtbar", () => {
  test("der Datensatz der Frage fällt weg, Text davor und die Frage bleiben", () => {
    expect(sichtbar(`Gut wiedergegeben.\n\n${DATEN}\n<frage>Warum entlastet das?</frage>`)).toBe(
      "Gut wiedergegeben.\n\n\n<frage>Warum entlastet das?</frage>",
    );
  });

  test("mitten im Stream wächst der sichtbare Text nur und zeigt nie ein Stück des Datensatzes", () => {
    const ganz = `Gut. ${DATEN}<frage>Warum?</frage>`;
    let bisher = "";
    for (let i = 1; i <= ganz.length; i++) {
      const jetzt = sichtbar(ganz.slice(0, i));
      expect(jetzt.startsWith(bisher)).toBe(true);
      expect(jetzt).not.toContain("Nachlast");
      expect(jetzt).not.toContain("<fragedaten");
      bisher = jetzt;
    }
    expect(bisher).toBe("Gut. <frage>Warum?</frage>");
  });

  test("antwortZerlegen sieht den Datensatz nicht, auch wenn er hinter der Frage steht", () => {
    expect(antwortZerlegen(`Gut. [D1 S. 1]\n<frage>Warum?</frage>\n${DATEN}`)).toEqual({
      abschnitte: [{ text: "Gut.", beleg: { dokument: "D1", seite: 1, zeitmarke: null } }],
      frage: "Warum?",
    });
  });
});

describe("hinweisLesen", () => {
  test("liest den ersten fertigen Hinweis mit Kategorie und Wortlaut, leere zählen nicht (Ticket 88)", () => {
    expect(
      hinweisLesen('Nein.\n<hinweis></hinweis><hinweis kategorie="spiegeln"> Du hast das Herz. </hinweis><hinweis>Wo noch?</hinweis><frage>Was?</frage>'),
    ).toEqual({ kategorie: "spiegeln", wortlaut: "Du hast das Herz." });
    expect(hinweisLesen("Nein.\n<frage>Was?</frage>")).toBeNull();
  });
});

// Ticket 22: Modellwissen ist als ohne Beleg gekennzeichnet (Glossar, Modellwissen). Turny setzt hinter eine Aussage
// ohne Fundstelle die Marke [Modellwissen], wie sonst die Marke der Fundstelle.
describe("Modellwissen", () => {
  test("eine Aussage mit der Marke [Modellwissen] ist Modellwissen und hat keinen Beleg", () => {
    expect(
      antwortZerlegen(
        "ACE-Hemmer senken die Nachlast. [D1 S. 3] Sie hemmen dazu das Angiotensin-Converting-Enzym. [Modellwissen]\n<frage>Was senkt er?</frage>",
      ).abschnitte,
    ).toEqual([
      { text: "ACE-Hemmer senken die Nachlast.", beleg: { dokument: "D1", seite: 3, zeitmarke: null } },
      { text: "Sie hemmen dazu das Angiotensin-Converting-Enzym.", beleg: null, modellwissen: true },
    ]);
  });

  test("eine Aussage ohne Marke ist weder belegt noch als Modellwissen gekennzeichnet", () => {
    expect(antwortZerlegen("Gut gemacht.\n<frage>Was?</frage>").abschnitte).toEqual([{ text: "Gut gemacht.", beleg: null }]);
  });
});

// Ticket 22: Widerspruch im Material (03-lernablauf.md). Turny nennt beide Fundstellen im Tag <widerspruch>, jede in
// einer Zeile mit ihrem Wortlaut und ihrer Marke, dazu im Tag <vorschlag>, wie die Person klären kann, welche gilt.
describe("Widerspruch im Material", () => {
  const TEXT =
    "Die zwei Skripte widersprechen sich. Du kannst eine Stelle wählen oder es offen lassen.\n" +
    "<widerspruch>\nDie Tube des Kleinkinds verläuft horizontal. [D1 S. 5]\nDie Tube des Kleinkinds verläuft steil. [D2 S. 3]\n" +
    "<vorschlag>Schau in der aktuellen Leitlinie nach.</vorschlag>\n</widerspruch>\n<frage>Was weisst du über die Tube?</frage>";

  test("beide Fundstellen mit Wortlaut und der Vorschlag stehen für sich, nicht im Text", () => {
    const zerlegt = antwortZerlegen(TEXT);
    expect(zerlegt.abschnitte).toEqual([
      { text: "Die zwei Skripte widersprechen sich. Du kannst eine Stelle wählen oder es offen lassen.", beleg: null },
    ]);
    expect(zerlegt.widerspruch).toEqual({
      stellen: [
        { text: "Die Tube des Kleinkinds verläuft horizontal.", beleg: { dokument: "D1", seite: 5, zeitmarke: null } },
        { text: "Die Tube des Kleinkinds verläuft steil.", beleg: { dokument: "D2", seite: 3, zeitmarke: null } },
      ],
      vorschlag: "Schau in der aktuellen Leitlinie nach.",
    });
    expect(zerlegt.frage).toBe("Was weisst du über die Tube?");
  });

  test("die Quellenprüfung sieht beide Fundstellen nach denen im Text", () => {
    expect(belegteAbschnitte(antwortZerlegen(TEXT)).map((b) => b.aussage)).toEqual([
      "Die Tube des Kleinkinds verläuft horizontal.",
      "Die Tube des Kleinkinds verläuft steil.",
    ]);
  });

  test("mit weniger als zwei Fundstellen ist es kein Widerspruch, sein Text bleibt im Gespräch", () => {
    const zerlegt = antwortZerlegen("<widerspruch>Nur eine Stelle. [D1 S. 5]</widerspruch><frage>Was?</frage>");
    expect(zerlegt.widerspruch).toBeUndefined();
    expect(zerlegt.abschnitte).toEqual([{ text: "Nur eine Stelle.", beleg: { dokument: "D1", seite: 5, zeitmarke: null } }]);
  });

  test("mitten im Stream erscheint der Widerspruch erst, wenn sein Tag zu ist", () => {
    const halb = TEXT.slice(0, TEXT.indexOf("steil"));
    expect(antwortZerlegen(halb).widerspruch).toBeUndefined();
    expect(antwortZerlegen(halb).abschnitte.map((a) => a.text).join(" ")).not.toContain("horizontal");
  });
});

// Ticket 132: Turny nennt zuerst die Fundstelle mit Zeilen, dann die Aussage. Die Marke steht vor dem Satz, den sie
// trägt. Die Person sieht den Knopf trotzdem hinter der Aussage: Der Abschnitt ist die Aussage nach der Marke.
describe("Marke mit Zeilen vor der Aussage", () => {
  const S24 = { dokument: "D1", seite: 24, zeitmarke: null, zeilen: { von: 2, bis: 3 } };

  test("die Marke trägt den Satz danach, Text vor der ersten Marke bleibt ohne Beleg", () => {
    expect(
      antwortZerlegen("Gut erkannt. [D1 S. 24 Z2-3] ACE-Hemmer senken die Nachlast. [D2 S. 5 Z7] Das Herz pumpt leichter.\n<frage>Warum?</frage>")
        .abschnitte,
    ).toEqual([
      { text: "Gut erkannt.", beleg: null },
      { text: "ACE-Hemmer senken die Nachlast.", beleg: S24, vorn: true },
      { text: "Das Herz pumpt leichter.", beleg: { dokument: "D2", seite: 5, zeitmarke: null, zeilen: { von: 7, bis: 7 } }, vorn: true },
    ]);
  });

  test("belegLesen liest Zeilen, auch mit Gedankenstrich und Punkt", () => {
    expect(belegLesen("[D1 S. 24 Z2-3]")).toEqual(S24);
    expect(belegLesen("[D1 S. 24 Z. 2–3]")).toEqual(S24);
    expect(belegLesen("D1 S. 24 Z5")).toEqual({ dokument: "D1", seite: 24, zeitmarke: null, zeilen: { von: 5, bis: 5 } });
  });

  test("die Quellenprüfung sieht als Aussage den ersten Satz nach der Marke", () => {
    const zerlegt = antwortZerlegen("[D1 S. 24 Z2-3] ACE-Hemmer senken die Nachlast. Das merkst du dir. [D1 S. 25 Z1] Das Herz pumpt leichter.");
    expect(belegteAbschnitte(zerlegt).map((b) => [b.aussage, b.beleg.seite])).toEqual([
      ["ACE-Hemmer senken die Nachlast.", 24],
      ["Das Herz pumpt leichter.", 25],
    ]);
  });

  test("zwei Marken direkt hintereinander tragen beide den Satz danach, der Knopf der zweiten steht ebenfalls dahinter", () => {
    const zerlegt = antwortZerlegen("[D1 S. 24 Z2-3] [D1 S. 30 Z1] ACE-Hemmer senken die Nachlast.");
    expect(zerlegt.abschnitte.map((a) => [a.text, a.beleg?.seite])).toEqual([
      ["ACE-Hemmer senken die Nachlast.", 24],
      ["", 30],
    ]);
    expect(belegteAbschnitte(zerlegt).map((b) => b.aussage)).toEqual(["ACE-Hemmer senken die Nachlast.", "ACE-Hemmer senken die Nachlast."]);
  });

  test("neben Zeilen stehen auch Zeitmarke und [Modellwissen] vor ihrer Aussage", () => {
    expect(
      antwortZerlegen("[D1 S. 24 Z2-3] ACE-Hemmer senken die Nachlast. [Modellwissen] Sie hemmen das Enzym. [D2 00:12:30] Das Herz pumpt leichter.")
        .abschnitte,
    ).toEqual([
      { text: "ACE-Hemmer senken die Nachlast.", beleg: S24, vorn: true },
      { text: "Sie hemmen das Enzym.", beleg: null, modellwissen: true, vorn: true },
      { text: "Das Herz pumpt leichter.", beleg: { dokument: "D2", seite: null, zeitmarke: "00:12:30" }, vorn: true },
    ]);
  });

  test("mitten im Stream fällt eine angefangene Marke mit Zeilen weg", () => {
    expect(antwortZerlegen("Gut. [D1 S. 24 Z2-").abschnitte).toEqual([{ text: "Gut.", beleg: null }]);
  });

  test("im Widerspruch steht die Marke vor dem Wortlaut", () => {
    const zerlegt = antwortZerlegen(
      "Wähl eine Stelle.\n<widerspruch>\n[D1 S. 5 Z3] Die Tube verläuft horizontal.\n[D2 S. 3 Z1-2] Die Tube verläuft steil.\n</widerspruch>",
    );
    expect(zerlegt.widerspruch?.stellen.map((s) => [s.text, s.beleg.seite])).toEqual([
      ["Die Tube verläuft horizontal.", 5],
      ["Die Tube verläuft steil.", 3],
    ]);
  });

  test("die Person sieht im Text der Nebenfrage die Marke ohne Zeilen und ohne Zitat", () => {
    expect(ohneZitate('[D1 S. 24 Z2-3] Ja. Wie [D1 S. 3 "senken die Nachlast"] dort.')).toBe("[D1 S. 24] Ja. Wie [D1 S. 3] dort.");
  });
});

// Ticket 132: Ältere Nachrichten setzen die Marke hinter die Aussage. Ohne Marke mit Zeilen bleibt es dabei, sobald
// eine Marke einer Seite im Text steht.
describe("ältere Marken hinter der Aussage", () => {
  test("mit Seite und mit Zitat trägt die Marke den Text davor", () => {
    expect(antwortZerlegen('A senkt B. [D1 S. 3] C hebt D. [D1 S. 4 "hebt D"] Weiter.').abschnitte).toEqual([
      { text: "A senkt B.", beleg: { dokument: "D1", seite: 3, zeitmarke: null } },
      { text: "C hebt D.", beleg: { dokument: "D1", seite: 4, zeitmarke: null, zitat: "hebt D" } },
      { text: "Weiter.", beleg: null },
    ]);
  });
});

// Ticket 139: Eine Marke gilt nur in ihrer Zeile. Die Rohtexte stammen wörtlich aus dem Probelauf vom 13.12.2026
// (elfter Termin), Turn 18 und Turn 25.
const TURN_18 =
  "Bei der Tonsillotomie (TT) wird die Tonsille nur teilweise entfernt. [D1 S. 15 Z3]\n\nBitte gib das in deinen eigenen Worten wieder.\n\n<frage>Was wird bei der Tonsillotomie (TT) entfernt?</frage>";
const TURN_25 =
  "Für ein Kind mit obstruktiver Schlafapnoe sind beide Verfahren gleich wirksam gegen die Apnoe: [D1 S. 15 Z5] Der Therapieerfolg von Tonsillotomie und Tonsillektomie ist gleich. Die Tonsillotomie hat Vorteile: weniger Schmerzen [Z6], weniger Nachblutungen [Z7] und weniger Langzeit-Komplikationen [Z8]. Die Tonsillektomie führt seltener zu einer Re-Operation [Z9], besonders bei Kindern unter 3 Jahren.\n\nKannst du das in deinen eigenen Worten wiedergeben oder den nächsten Denkschritt selbst ableiten?\n\n<frage>Kannst du den Denkschritt in deinen eigenen Worten wiedergeben oder den nächsten selbst ableiten?</frage>";

describe("Marke gilt in ihrer Zeile", () => {
  const s15 = (von: number, bis = von) => ({ dokument: "D1", seite: 15, zeitmarke: null, zeilen: { von, bis } });

  test("Turn 18: Die Marke am Zeilenende gehört zum Satz davor, der Satz im nächsten Absatz bleibt ohne Beleg", () => {
    const zerlegt = antwortZerlegen(TURN_18);
    expect(zerlegt.abschnitte).toEqual([
      { text: "Bei der Tonsillotomie (TT) wird die Tonsille nur teilweise entfernt.", beleg: s15(3) },
      { text: "Bitte gib das in deinen eigenen Worten wieder.", beleg: null, umbruch: 2 },
    ]);
    expect(belegteAbschnitte(zerlegt).map((b) => [b.aussage, b.beleg])).toEqual([
      ["Bei der Tonsillotomie (TT) wird die Tonsille nur teilweise entfernt.", s15(3)],
    ]);
  });

  test("Turn 25: Die Kurzform übernimmt Dokument und Seite, mitten im Satz trägt sie den Teil davor", () => {
    const zerlegt = antwortZerlegen(TURN_25);
    expect(zerlegt.abschnitte).toEqual([
      { text: "Für ein Kind mit obstruktiver Schlafapnoe sind beide Verfahren gleich wirksam gegen die Apnoe:", beleg: null },
      { text: "Der Therapieerfolg von Tonsillotomie und Tonsillektomie ist gleich.", beleg: s15(5), vorn: true },
      { text: "Die Tonsillotomie hat Vorteile: weniger Schmerzen", beleg: s15(6) },
      { text: ", weniger Nachblutungen", beleg: s15(7) },
      { text: "und weniger Langzeit-Komplikationen", beleg: s15(8) },
      { text: ". Die Tonsillektomie führt seltener zu einer Re-Operation", beleg: s15(9) },
      {
        text: ", besonders bei Kindern unter 3 Jahren.\n\nKannst du das in deinen eigenen Worten wiedergeben oder den nächsten Denkschritt selbst ableiten?",
        beleg: null,
      },
    ]);
    expect(belegteAbschnitte(zerlegt).map((b) => [b.aussage, b.beleg.zeilen?.von])).toEqual([
      ["Der Therapieerfolg von Tonsillotomie und Tonsillektomie ist gleich.", 5],
      ["Die Tonsillotomie hat Vorteile: weniger Schmerzen", 6],
      ["weniger Nachblutungen", 7],
      ["und weniger Langzeit-Komplikationen", 8],
      ["Die Tonsillektomie führt seltener zu einer Re-Operation", 9],
    ]);
  });

  test("folgt in der Zeile Text auf die Marke, trägt sie ihn, aber nicht die Zeile danach", () => {
    expect(antwortZerlegen("[D1 S. 15 Z3] Die Tonsille wird teilweise entfernt.\nSag es in deinen Worten.").abschnitte).toEqual([
      { text: "Die Tonsille wird teilweise entfernt.", beleg: s15(3), vorn: true },
      { text: "Sag es in deinen Worten.", beleg: null, umbruch: 1 },
    ]);
  });

  test("eine Marke allein in ihrer Zeile trägt die nächste Zeile mit Text", () => {
    const zerlegt = antwortZerlegen("Gut.\n[D1 S. 15 Z3]\n\nDie Tonsille wird teilweise entfernt.\nSag es in deinen Worten.");
    expect(zerlegt.abschnitte).toEqual([
      { text: "Gut.", beleg: null },
      { text: "Die Tonsille wird teilweise entfernt.", beleg: s15(3), vorn: true, umbruch: 3 },
      { text: "Sag es in deinen Worten.", beleg: null, umbruch: 1 },
    ]);
    expect(belegteAbschnitte(zerlegt).map((b) => b.aussage)).toEqual(["Die Tonsille wird teilweise entfernt."]);
  });

  test("zwei Marken beanspruchen dasselbe Stück: Die hintere bekommt den letzten Satz, bei einem Satz tragen ihn beide", () => {
    expect(antwortZerlegen("[D1 S. 15 Z3] A senkt B. C hebt D. [D1 S. 15 Z4]").abschnitte).toEqual([
      { text: "A senkt B.", beleg: s15(3), vorn: true },
      { text: "C hebt D.", beleg: s15(4) },
    ]);
    const einSatz = antwortZerlegen("[D1 S. 15 Z3] A senkt B. [D1 S. 15 Z4]");
    expect(einSatz.abschnitte).toEqual([
      { text: "A senkt B.", beleg: s15(3), vorn: true },
      { text: "", beleg: s15(4), vorn: true },
    ]);
    expect(belegteAbschnitte(einSatz).map((b) => b.aussage)).toEqual(["A senkt B.", "A senkt B."]);
  });

  test("die Kurzform am Satzanfang trägt den Text danach, auch als Bereich", () => {
    expect(antwortZerlegen("[D1 S. 15 Z5] A senkt B. [Z6-8] C hebt D.\n[Z. 9] E.").abschnitte).toEqual([
      { text: "A senkt B.", beleg: s15(5), vorn: true },
      { text: "C hebt D.", beleg: s15(6, 8), vorn: true },
      { text: "E.", beleg: s15(9), vorn: true, umbruch: 1 },
    ]);
  });

  test("die Kurzform gilt für die letzte Marke einer Seite davor, auch im Hinweis", () => {
    const zerlegt = antwortZerlegen("[D1 S. 15 Z5] A senkt B. [D2 S. 4 Z1] C hebt D.\n<hinweis kategorie=\"anker\">[Z2] Das kam im Fall vor.</hinweis>");
    expect(zerlegt.hinweis?.abschnitte).toEqual([
      { text: "Das kam im Fall vor.", beleg: { dokument: "D2", seite: 4, zeitmarke: null, zeilen: { von: 2, bis: 2 } }, vorn: true },
    ]);
  });

  test("eine Kurzform ohne Marke einer Seite davor bekommt einen Beleg ohne Dokument, der Text zeigt sie nie", () => {
    const zerlegt = antwortZerlegen("Die Tonsille wird teilweise entfernt [Z6]. [D2 00:12:30] Später mehr.");
    expect(zerlegt.abschnitte).toEqual([
      { text: "Die Tonsille wird teilweise entfernt.", beleg: { dokument: "", seite: null, zeitmarke: null, zeilen: { von: 6, bis: 6 } } },
      { text: "Später mehr.", beleg: { dokument: "D2", seite: null, zeitmarke: "00:12:30" }, vorn: true },
    ]);
    expect(zerlegt.abschnitte.map((a) => a.text).join(" ")).not.toContain("[Z6]");
  });

  test("Satzzeichen hinter der Marke am Zeilenende gehören zur Aussage davor", () => {
    expect(antwortZerlegen("Die Tonsille wird teilweise entfernt [D1 S. 15 Z3].\nWeiter.").abschnitte).toEqual([
      { text: "Die Tonsille wird teilweise entfernt.", beleg: s15(3) },
      { text: "Weiter.", beleg: null, umbruch: 1 },
    ]);
  });

  test("eine Marke nur zwischen Satzzeichen schliesst sich der Marke davor an, am Zeilenanfang der danach", () => {
    expect(antwortZerlegen("A senkt B [D1 S. 15 Z3], [D1 S. 15 Z4].").abschnitte).toEqual([
      { text: "A senkt B.", beleg: s15(3) },
      { text: "", beleg: s15(4) },
    ]);
    expect(antwortZerlegen("- [D1 S. 15 Z3], [D1 S. 15 Z4] A senkt B.").abschnitte).toEqual([
      { text: "- A senkt B.", beleg: s15(3), vorn: true },
      { text: "", beleg: s15(4), vorn: true },
    ]);
  });

  test("[Modellwissen] am Zeilenende kennzeichnet den Satz davor, nicht den nächsten Absatz", () => {
    expect(antwortZerlegen("Sie hemmen das Enzym. [Modellwissen]\n\nWas folgt daraus?").abschnitte).toEqual([
      { text: "Sie hemmen das Enzym.", beleg: null, modellwissen: true },
      { text: "Was folgt daraus?", beleg: null, umbruch: 2 },
    ]);
  });

  test("mitten im Stream fällt eine angefangene Kurzform weg, andere Klammern bleiben", () => {
    for (const halb of ["[Z", "[Z6", "[Z6-", "[Z. 6"]) {
      expect(antwortZerlegen(`[D1 S. 15 Z5] A senkt B ${halb}`).abschnitte).toEqual([{ text: "A senkt B", beleg: s15(5), vorn: true }]);
    }
    expect(antwortZerlegen("Siehe [Zusatz").abschnitte).toEqual([{ text: "Siehe [Zusatz", beleg: null }]);
  });

  test("mitten im Stream steht der Knopf von Turn 18 schon an der Aussage, bevor der nächste Absatz kommt", () => {
    const halb = TURN_18.slice(0, TURN_18.indexOf("Bitte") + 5);
    expect(antwortZerlegen(halb).abschnitte).toEqual([
      { text: "Bei der Tonsillotomie (TT) wird die Tonsille nur teilweise entfernt.", beleg: s15(3) },
      { text: "Bitte", beleg: null, umbruch: 2 },
    ]);
  });

  test("der Text der Nebenfrage zeigt die Kurzform als Marke ihrer Seite, ohne Marke davor fällt sie weg", () => {
    expect(ohneZitate("[D1 S. 15 Z5] Gleich. Weniger Schmerzen [Z6], weniger Blut [Z7-8].")).toBe(
      "[D1 S. 15] Gleich. Weniger Schmerzen [D1 S. 15], weniger Blut [D1 S. 15].",
    );
    expect(ohneZitate("Weniger Schmerzen [Z6], weniger Blut.")).toBe("Weniger Schmerzen, weniger Blut.");
  });

  test("ältere Nachrichten mit der Marke dahinter bleiben, wie sie sind, auch über Zeilen hinweg", () => {
    expect(antwortZerlegen("A senkt B.\nC hebt D. [D1 S. 3]\nWeiter.").abschnitte).toEqual([
      { text: "A senkt B.\nC hebt D.", beleg: { dokument: "D1", seite: 3, zeitmarke: null } },
      { text: "Weiter.", beleg: null },
    ]);
  });
});
