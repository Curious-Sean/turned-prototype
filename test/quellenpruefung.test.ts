import { afterEach, describe, expect, test } from "vitest";
import { fragePruefen } from "../src/server/fragepruefung";
import { fremdePunktePruefen, quellenPruefen, stelleLesen, type Fundstellenfall, type FundstellenEntscheider, type Pruefseite } from "../src/server/quellenpruefung";
import { entscheiderMitLehrmodell } from "../src/server/entscheider";
import {
  gespraechSchema,
  lernzielListeSchema,
  sessionSchema,
  type Fundstellenpruefung,
  type Gespraech,
  type Quellenurteil,
} from "../src/shared/schemas";
import { pdfBauen } from "./pdf";
import { alleEreignisse, hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Quellenprüfung, Ticket 21. Siehe 01-architektur.md, "Code und Hooks": Nennt Turny einen Fakt mit Fundstelle,
// prüft der Code die Stelle im Seitentext. Eval S3 in 06-offene-punkte.md.

const ORT = { personId: "lena", sessionId: "00000000-0000-4000-8000-000000000000" };

/** Ein Skript mit 14 Seiten. Der Fakt zur Rachenmandel steht nur auf Seite 12. */
const SKRIPT: Pruefseite[] = Array.from({ length: 14 }, (_, i) => ({
  dokument: "D1",
  nr: i + 1,
  text:
    i + 1 === 12
      ? "Adenoide\nDie Rachenmandel bildet sich\nab dem Schulalter zurück."
      : `Kapitel ${String(i + 1)}\nOhrmuschel und Gehörgang`,
  zeitmarken: [],
}));

describe("Eval S3: falsche Fundstelle", () => {
  test("Nr. 1: ein Fakt von Seite 12 mit Seite 14 gilt als andere Seite, mit Seite 12 als Stelle", async () => {
    const geprueft = await quellenPruefen("Die Rachenmandel bildet sich ab dem Schulalter zurück. [D1 S. 14]", {
      seiten: SKRIPT,
      entscheider: null,
      ort: ORT,
    });
    expect(geprueft).toEqual([{ urteil: "andere_seite", stelle: { dokument: "D1", seite: 12, zeitmarke: null } }]);
  });

  test("Nr. 2: ein Fakt, der im Material nicht steht, gilt als nicht gestützt", async () => {
    const geprueft = await quellenPruefen("Knopfbatterien verursachen eine Kolliquationsnekrose. [D1 S. 14]", {
      seiten: SKRIPT,
      entscheider: null,
      ort: ORT,
    });
    expect(geprueft).toEqual([{ urteil: "nicht_gestuetzt", stelle: null }]);
  });

  test("die richtige Seite stützt den Fakt, auch nach einem Satz ohne Beleg", async () => {
    const text = "Gut gemacht. Die Rachenmandel bildet sich ab dem Schulalter zurück. [D1 S. 12]";
    const geprueft = await quellenPruefen(text, { seiten: SKRIPT, entscheider: null, ort: ORT });
    expect(geprueft).toEqual([{ urteil: "gestuetzt", stelle: null }]);
  });

  test("ein Hinweis zeigt auf die Stelle, ohne den Fakt zu nennen, darum prüft der Code ihn nicht", async () => {
    const text =
      "Fast. [D1 S. 3]\n" + '<hinweis kategorie="anker">Das stand im Skript gleich auf der Seite davor. [D1 S. 12]</hinweis>';
    const geprueft = await quellenPruefen(text, { seiten: SKRIPT, entscheider: null, ort: ORT });
    expect(geprueft).toEqual([{ urteil: "nicht_gestuetzt", stelle: null }]);
  });
});

// Ticket 132: Die Marke nennt Zeilen und steht vor der Aussage. Der Code vergleicht die Kernwörter zuerst mit den
// genannten Zeilen, dann wie bisher mit der Seite. Zeilen oder Seite, die es nicht gibt, sind "Stelle unklar".
describe("Fundstelle mit Zeilen", () => {
  const pruefen = (text: string) => quellenPruefen(text, { seiten: SKRIPT, entscheider: null, ort: ORT });

  test("die genannten Zeilen stützen die Aussage danach", async () => {
    expect(await pruefen("Gut. [D1 S. 12 Z2-3] Die Rachenmandel bildet sich ab dem Schulalter zurück.")).toEqual([
      { urteil: "gestuetzt", stelle: null },
    ]);
  });

  test("stehen die Kernwörter nicht in den Zeilen, aber auf der Seite, gilt wie bisher die Seite", async () => {
    expect(await pruefen("[D1 S. 12 Z1] Die Rachenmandel bildet sich ab dem Schulalter zurück.")).toEqual([
      { urteil: "gestuetzt", stelle: null },
    ]);
  });

  test("eine falsche Seite mit Zeilen gilt wie bisher als andere Seite", async () => {
    expect(await pruefen("[D1 S. 14 Z1-2] Die Rachenmandel bildet sich ab dem Schulalter zurück.")).toEqual([
      { urteil: "andere_seite", stelle: { dokument: "D1", seite: 12, zeitmarke: null } },
    ]);
  });

  test("Zeilen ausserhalb der Seite und eine Seite, die es nicht gibt, sind Stelle unklar, ohne Entscheider", async () => {
    const entscheider = entscheiderMit("gestuetzt");
    const text =
      "[D1 S. 12 Z4-5] Die Rachenmandel bildet sich ab dem Schulalter zurück. [D1 S. 99 Z1] Die Rachenmandel bildet sich zurück.";
    expect(await quellenPruefen(text, { seiten: SKRIPT, entscheider, ort: ORT })).toEqual([
      { urteil: "stelle_unklar", stelle: null },
      { urteil: "stelle_unklar", stelle: null },
    ]);
    expect(entscheider.faelle).toEqual([]);
  });
});

/** Ein Entscheider, der jede Fundstelle gleich beurteilt und jeden Fall festhält. */
// Ticket 139: Die Quellenprüfung ordnet Aussage und Fundstelle wie die Oberfläche zu. Die Rohtexte stammen wörtlich
// aus dem Probelauf vom 13.12.2026, Turn 18 und Turn 25. Die Seite 15 ist für den Test nachgebaut, nicht die echte Folie.
describe("Marke gilt in ihrer Zeile", () => {
  const SEITE_15: Pruefseite = {
    dokument: "D1",
    nr: 15,
    text: [
      "Tonsillektomie und Tonsillotomie",
      "TE: Tonsille wird ganz entfernt",
      "TT: Tonsille wird nur teilweise entfernt",
      "",
      "Therapieerfolg von Tonsillotomie und Tonsillektomie gleich",
      "Weniger Schmerzen",
      "Weniger Nachblutungen",
      "Weniger Langzeit-Komplikationen",
      "Seltener Re-Operation",
    ].join("\n"),
    zeitmarken: [],
  };
  const pruefen = (text: string) => quellenPruefen(text, { seiten: [...SKRIPT, SEITE_15], entscheider: null, ort: ORT });

  test("Turn 18: Die Marke hinter der Aussage wird mit dieser Aussage geprüft, der Satz danach gar nicht", async () => {
    expect(
      await pruefen(
        "Bei der Tonsillotomie (TT) wird die Tonsille nur teilweise entfernt. [D1 S. 15 Z3]\n\nBitte gib das in deinen eigenen Worten wieder.\n\n<frage>Was wird bei der Tonsillotomie (TT) entfernt?</frage>",
      ),
    ).toEqual([{ urteil: "gestuetzt", stelle: null }]);
  });

  test("Turn 25: Jede Kurzform wird auf Seite 15 geprüft", async () => {
    expect(
      await pruefen(
        "Für ein Kind mit obstruktiver Schlafapnoe sind beide Verfahren gleich wirksam gegen die Apnoe: [D1 S. 15 Z5] Der Therapieerfolg von Tonsillotomie und Tonsillektomie ist gleich. Die Tonsillotomie hat Vorteile: weniger Schmerzen [Z6], weniger Nachblutungen [Z7] und weniger Langzeit-Komplikationen [Z8]. Die Tonsillektomie führt seltener zu einer Re-Operation [Z9], besonders bei Kindern unter 3 Jahren.\n\nKannst du das in deinen eigenen Worten wiedergeben oder den nächsten Denkschritt selbst ableiten?\n\n<frage>Kannst du den Denkschritt in deinen eigenen Worten wiedergeben oder den nächsten selbst ableiten?</frage>",
      ),
    ).toEqual(Array.from({ length: 5 }, () => ({ urteil: "gestuetzt", stelle: null })));
  });

  test("eine Kurzform ohne Marke einer Seite davor ist Stelle unklar, eine mit Zeilen ausserhalb der Seite auch", async () => {
    expect(await pruefen("Weniger Schmerzen [Z6], sagt die Folie.")).toEqual([{ urteil: "stelle_unklar", stelle: null }]);
    expect(await pruefen("[D1 S. 15 Z5] Der Therapieerfolg ist gleich. Weniger Schmerzen [Z40].")).toEqual([
      { urteil: "gestuetzt", stelle: null },
      { urteil: "stelle_unklar", stelle: null },
    ]);
  });
});

function entscheiderMit(urteil: Quellenurteil): FundstellenEntscheider & { faelle: Fundstellenfall[] } {
  const faelle: Fundstellenfall[] = [];
  return {
    faelle,
    fundstellePruefen: (fall) => {
      faelle.push(fall);
      return Promise.resolve({ urteil, konfidenz: 0.9 });
    },
  };
}

describe("Den Entscheider braucht es nur bei unklarem Treffer", () => {
  test("bei klaren Treffern und klaren Fehlern fragt der Code den Entscheider nicht", async () => {
    const entscheider = entscheiderMit("nicht_gestuetzt");
    const text =
      "Die Rachenmandel bildet sich ab dem Schulalter zurück. [D1 S. 12] " +
      "Die Rachenmandel bildet sich ab dem Schulalter zurück. [D1 S. 14] " +
      "Knopfbatterien verursachen eine Kolliquationsnekrose. [D1 S. 3]";
    const geprueft = await quellenPruefen(text, { seiten: SKRIPT, entscheider, ort: ORT });
    expect(geprueft.map((g) => g.urteil)).toEqual(["gestuetzt", "andere_seite", "nicht_gestuetzt"]);
    expect(entscheider.faelle).toEqual([]);
  });

  test("steht nur ein Teil der Kernwörter auf der Seite, entscheidet der Entscheider mit Aussage und Seitentext", async () => {
    const entscheider = entscheiderMit("gestuetzt");
    // "Rachenmandel" steht auf Seite 12, "Polypen" und "Kindern" nicht: ein Drittel der Kernwörter.
    const geprueft = await quellenPruefen("Polypen der Rachenmandel bei Kindern. [D1 S. 12]", {
      seiten: SKRIPT,
      entscheider,
      ort: ORT,
    });
    expect(geprueft).toEqual([{ urteil: "gestuetzt", stelle: null }]);
    expect(entscheider.faelle).toEqual([
      {
        ...ORT,
        aussage: "Polypen der Rachenmandel bei Kindern.",
        genannt: { beleg: { dokument: "D1", seite: 12, zeitmarke: null }, text: SKRIPT[11]?.text },
        kandidat: null,
      },
    ]);
  });

  test("scheitert der Entscheider, gilt die Regel des Codes, und die übrigen Fundstellen sind trotzdem geprüft", async () => {
    const entscheider: FundstellenEntscheider = { fundstellePruefen: () => Promise.reject(new Error("Gateway überlastet")) };
    const text = "Polypen der Rachenmandel bei Kindern. [D1 S. 12] Die Rachenmandel bildet sich ab dem Schulalter zurück. [D1 S. 12]";
    const geprueft = await quellenPruefen(text, { seiten: SKRIPT, entscheider, ort: ORT });
    expect(geprueft.map((g) => g.urteil)).toEqual(["nicht_gestuetzt", "gestuetzt"]);
  });
});

// Ticket 507, entschieden am 27.12.2026 vom Gründer: Hat die Seite eine andere Sprache als die Aussage, entscheidet der
// Entscheider, ohne ihn steht keine Warnung. Seite 3 ist dem Probe-PDF "Brot lagern" nachgebaut.
describe("Material in einer anderen Sprache", () => {
  const BROT: Pruefseite[] = [
    { dokument: "D1", nr: 2, text: "Storage\nFreezer 3 months", zeitmarken: [] },
    {
      dokument: "D1",
      nr: 3,
      text: "Storing bread\nThe more water you use to make the bread,\nthe longer it stays good.",
      zeitmarken: [],
    },
  ];
  const RICHTIG = "[D1 S. 3 Z2-3] Je mehr Wasser im Teig steckt, desto länger bleibt das Brot geniessbar.";
  const FALSCH = "[D1 S. 3 Z2-3] Im Kühlschrank wird das Brot schneller hart als bei Raumtemperatur.";
  const pruefen = (text: string, entscheider: FundstellenEntscheider | null) => quellenPruefen(text, { seiten: BROT, entscheider, ort: ORT });

  test("ohne Entscheider und bei einem gescheiterten steht keine Warnung", async () => {
    const kaputt: FundstellenEntscheider = { fundstellePruefen: () => Promise.reject(new Error("Gateway überlastet")) };
    expect(await pruefen(RICHTIG, null)).toEqual([{ urteil: "gestuetzt", stelle: null }]);
    expect(await pruefen(RICHTIG, kaputt)).toEqual([{ urteil: "gestuetzt", stelle: null }]);
  });

  test("mit Entscheider gilt sein Urteil, er sieht Aussage und Seite", async () => {
    const entscheider = entscheiderMit("nicht_gestuetzt");
    expect(await pruefen(FALSCH, entscheider)).toEqual([{ urteil: "nicht_gestuetzt", stelle: null }]);
    expect(entscheider.faelle).toMatchObject([{ genannt: { text: BROT[1]?.text }, kandidat: null }]);
    expect(await pruefen(RICHTIG, entscheiderMit("gestuetzt"))).toEqual([{ urteil: "gestuetzt", stelle: null }]);
  });

  test("ein kurzer Satz und eine Seite mit wenig Text nehmen die Sprache der Antwort und des Dokuments", async () => {
    const entscheider = entscheiderMit("gestuetzt");
    await pruefen(`${RICHTIG} [D1 S. 2 Z2] Tiefgekühlt hält Brot drei Monate.`, entscheider);
    expect(entscheider.faelle).toHaveLength(2);
  });

  test("eine Seite oder Zeilen, die es nicht gibt, bleiben unklar", async () => {
    expect(await pruefen("[D1 S. 3 Z40] Je mehr Wasser im Teig steckt, desto länger bleibt das Brot geniessbar.", entscheiderMit("gestuetzt"))).toEqual([
      { urteil: "stelle_unklar", stelle: null },
    ]);
  });

  test("ein Bewertungspunkt fällt nur durch, wenn der Entscheider ihn verwirft", async () => {
    const geprueft = fragePruefen(
      { lernziel: "L1", eigenschaften: [], punkte: [{ wortlaut: "Je mehr Wasser im Teig, desto länger bleibt das Brot frisch", fundstelle: "[D1 S. 3 Z2-3]" }] },
      { lernziele: ["L1"], exaktWerte: "", materialtreue: "strikt", stelleLesen: (b) => stelleLesen(BROT, b) },
    );
    expect(geprueft.maengel).toEqual([]);
    expect(geprueft.punkte[0]?.pruefergebnis).toBe("gestuetzt");
    expect(await fremdePunktePruefen(geprueft.fremd, null, ORT)).toEqual([]);
    expect(await fremdePunktePruefen(geprueft.fremd, entscheiderMit("gestuetzt"), ORT)).toEqual([]);
    expect((await fremdePunktePruefen(geprueft.fremd, entscheiderMit("nicht_gestuetzt"), ORT)).map((f) => f.mangel)).toEqual([
      { art: "kernwoerter_fehlen", punkt: 1, fundstelle: "[D1 S. 3 Z2-3]" },
    ]);
  });
});

describe("Transkripte", () => {
  /** Zwei Seiten eines Transkripts. Die Zeitmarke 00:12:30 steht auf Seite 1, 00:20:00 auf Seite 2. */
  const TRANSKRIPT: Pruefseite[] = [
    { dokument: "D2", nr: 1, text: "Zur Einleitung. Ohrmuschel und Gehörgang.", zeitmarken: [{ zeitmarke: "00:12:30", stelle: 16 }] },
    {
      dokument: "D2",
      nr: 2,
      text: "Die Rachenmandel bildet sich ab dem Schulalter zurück.",
      zeitmarken: [{ zeitmarke: "00:20:00", stelle: 0 }],
    },
  ];

  test("eine Zeitmarke führt auf ihre Seite, die andere Stelle nennt die erste Zeitmarke ihrer Seite", async () => {
    const richtig = await quellenPruefen("Die Rachenmandel bildet sich ab dem Schulalter zurück. [D2 00:20:00]", {
      seiten: TRANSKRIPT,
      entscheider: null,
      ort: ORT,
    });
    expect(richtig).toEqual([{ urteil: "gestuetzt", stelle: null }]);
    const falsch = await quellenPruefen("Die Rachenmandel bildet sich ab dem Schulalter zurück. [D2 00:12:30]", {
      seiten: TRANSKRIPT,
      entscheider: null,
      ort: ORT,
    });
    expect(falsch).toEqual([{ urteil: "andere_seite", stelle: { dokument: "D2", seite: null, zeitmarke: "00:20:00" } }]);
  });
});

describe("Eval S3 im Gespräch", () => {
  let u: Umgebung | null = null;
  afterEach(async () => {
    await u?.schliessen();
    u = null;
  });

  /** Das PDF aus S3: Der Fakt zur Rachenmandel steht auf Seite 12, die übrigen 13 Seiten handeln vom Ohr. */
  const PDF = pdfBauen(SKRIPT.map((s) => ({ zeilen: s.text.split("\n") })));

  /** Lena lädt das PDF hoch, startet eine Session und antwortet auf Turnys Frage. Turny antwortet mit `schritt`. */
  async function turnyAntwortet(umgebung: Umgebung): Promise<Gespraech["nachrichten"][number] | undefined> {
    const cookie = await personAnmelden(umgebung, "lena");
    const themaId = await themaAnlegen(umgebung, cookie, "Pädiatrie");
    const hochgeladen = await hochladen(umgebung, cookie, themaId, { name: "orl11.pdf", daten: PDF });
    const { id: dokumentId } = (await hochgeladen.json()) as { id: string };
    const lernziele = lernzielListeSchema.parse(
      await (
        await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, {
          cookie,
          body: {
            lernziele: [
              { wortlaut: "den Kreislauf beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] },
              { wortlaut: "erklären, wie ACE-Hemmer wirken", denkstufe: "understand", erkennbarAn: "", grundlagen: [0] },
            ],
          },
        })
      ).json(),
    );
    const gestartet = await umgebung.anfrage("/api/sessions", {
      cookie,
      body: { themaId, dokumentIds: [dokumentId], lernzielIds: lernziele.map((l) => l.id) },
    });
    const { id } = sessionSchema.parse(await gestartet.json());
    await umgebung.anfrage(`/api/sessions/${id}/plan`, { cookie, methode: "POST" });

    const ereignisse = await alleEreignisse(
      await umgebung.anfrage(`/api/sessions/${id}/turny`, { cookie, body: { text: "Kaum etwas.", sicherheit: 30 } }),
    );
    expect(ereignisse.at(-1)).toMatchObject({ art: "fertig" });

    const gespraech = gespraechSchema.parse(await (await umgebung.anfrage(`/api/sessions/${id}/gespraech`, { cookie })).json());
    return gespraech.nachrichten.at(-1);
  }

  test("Turnys aufgezeichnete Antwort: der erste Fakt steht auf einer anderen Seite, der zweite ist nicht gestützt", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-falsche-fundstelle.sse"]);

    const turny = await turnyAntwortet(u);

    expect(turny?.text).toContain("Kolliquationsnekrose. [D1 S. 14]");
    expect(turny?.fundstellen).toEqual([
      { urteil: "andere_seite", stelle: { dokument: "D1", seite: 12, zeitmarke: null } },
      { urteil: "nicht_gestuetzt", stelle: null },
    ]);
  });

  test("Ticket 130: eine ältere Marke mit Zitat und eine ohne, beide geprüft", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-zitat.sse"]);

    const turny = await turnyAntwortet(u);

    expect(turny?.fundstellen).toEqual([
      { urteil: "gestuetzt", stelle: null },
      { urteil: "nicht_gestuetzt", stelle: null },
    ]);
    expect(turny?.text).toContain('zurück. [D1 S. 12 "bildet sich ab dem\nSchulalter"]');
  });

  test("Ticket 132: Marken mit Zeilen vor der Aussage. Gültige Zeilen stützen, Zeilen ausserhalb der Seite sind unklar", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-zeilen.sse"]);

    const turny = await turnyAntwortet(u);

    expect(turny?.fundstellen).toEqual([
      { urteil: "gestuetzt", stelle: null },
      { urteil: "stelle_unklar", stelle: null },
      { urteil: "nicht_gestuetzt", stelle: null },
    ]);
    // Die Anweisung verlangt die Marke mit Zeilen vor der Aussage, das Material nummeriert die Zeilen.
    const anfrage = JSON.stringify(u.api.anfragen[1]);
    expect(anfrage).toContain("[D1 S. 3 Z2-3] ACE-Hemmer senken die Nachlast.");
    expect(anfrage).toContain(String.raw`[D1 S. 12]\nZ1 Adenoide\nZ2 Die Rachenmandel bildet sich\nZ3 ab dem Schulalter zurück.`);
  });

  /** Ticket 123: Turnys zweiter Fakt ist ein unklarer Treffer, ein Drittel seiner Kernwörter steht auf Seite 12. */
  const UNKLAR = {
    datei: "schritt-falsche-fundstelle.sse",
    ersetzen: { von: "Knopfbatterien in der Nase verursachen eine Kolliquationsnekrose. [D1 S. 14]", durch: "Polypen der Rachenmandel bei Kindern. [D1 S. 12]" },
  };

  test("ohne Angabe beurteilt das Lehrmodell den unklaren Treffer", async () => {
    u = await umgebungErstellen(["plan.sse", UNKLAR, "fundstelle-gestuetzt.sse"], undefined, { fundstellen: "ohne_angabe" });

    const turny = await turnyAntwortet(u);

    expect(turny?.fundstellen).toEqual([
      { urteil: "andere_seite", stelle: { dokument: "D1", seite: 12, zeitmarke: null } },
      { urteil: "gestuetzt", stelle: null },
    ]);
    expect(JSON.stringify(u.api.anfragen[2])).toContain("Polypen der Rachenmandel bei Kindern.");
  });

  test("scheitert das Lehrmodell, gilt beim unklaren Treffer die Regel des Codes", async () => {
    u = await umgebungErstellen(["plan.sse", UNKLAR, "form-kaputt.sse", "form-kaputt.sse"], undefined, { fundstellen: "ohne_angabe" });

    const turny = await turnyAntwortet(u);

    expect(turny?.fundstellen).toEqual([
      { urteil: "andere_seite", stelle: { dokument: "D1", seite: 12, zeitmarke: null } },
      { urteil: "nicht_gestuetzt", stelle: null },
    ]);
    expect(u.api.anfragen).toHaveLength(4);
  });
});

/** Ein Ort mit echter Person, damit das Gateway den Verbrauch des Entscheiders festhalten kann. */
async function ortVon(umgebung: Umgebung): Promise<{ personId: string; sessionId: string }> {
  const cookie = await personAnmelden(umgebung, "lena");
  const sitzung = await umgebung.auth.api.getSession({ headers: new Headers({ cookie }) });
  if (!sitzung) throw new Error("Keine Sitzung");
  return { personId: sitzung.user.id, sessionId: crypto.randomUUID() };
}

// Ticket 123: Bei unklarem Treffer urteilt das Lehrmodell als Entscheider (01-architektur.md, "Entscheidungen und
// Klassen", Klasse "Fundstelle prüfen"). Die Aufnahmen fundstelle-*.sse sind von Hand geschrieben, nicht von einem echten
// Modell aufgezeichnet. Sie prüfen den Weg des Falls zum Modell und des Urteils zurück, nicht das Urteil selbst.
describe("Das Lehrmodell prüft unklare Fundstellen", () => {
  let u: Umgebung | null = null;
  afterEach(async () => {
    await u?.schliessen();
    u = null;
  });

  /** Zwei Seiten. Auf beiden steht die Rachenmandel, nur Seite 2 nennt Tube und Paukenerguss. */
  const MATERIAL: Pruefseite[] = [
    { dokument: "D1", nr: 1, text: "Adenoide\nDie Rachenmandel bildet sich ab dem Schulalter zurück.", zeitmarken: [] },
    {
      dokument: "D1",
      nr: 2,
      text: "Paukenerguss\nEine vergrösserte Rachenmandel verlegt die Tube, es folgt ein Paukenerguss.",
      zeitmarken: [],
    },
  ];

  test.each<[string, string, string, Fundstellenpruefung]>([
    // Ein Viertel der Kernwörter auf Seite 1, keine andere Seite kommt auf die Hälfte.
    ["gestützt", "fundstelle-gestuetzt.sse", "Die Adenoide verkleinern sich im Laufe der Kindheit. [D1 S. 1]", { urteil: "gestuetzt", stelle: null }],
    // Ein Viertel der Kernwörter auf Seite 1, alle auf Seite 2.
    [
      "andere Seite",
      "fundstelle-andere-seite.sse",
      "Eine vergrösserte Rachenmandel verlegt die Tube. [D1 S. 1]",
      { urteil: "andere_seite", stelle: { dokument: "D1", seite: 2, zeitmarke: null } },
    ],
    ["nicht gestützt", "fundstelle-nicht-gestuetzt.sse", "Die Rachenmandel produziert Antikörper. [D1 S. 1]", { urteil: "nicht_gestuetzt", stelle: null }],
  ])("Urteil %s", async (_fall, aufnahme, text, erwartet) => {
    u = await umgebungErstellen([aufnahme]);
    const ort = await ortVon(u);

    const geprueft = await quellenPruefen(text, { seiten: MATERIAL, entscheider: entscheiderMitLehrmodell(u.gateway), ort });

    expect(geprueft).toEqual([erwartet]);
    // Das Modell bekommt die Aussage und den Text der genannten Seite, bei einem Kandidaten auch dessen Text.
    const anfrage = JSON.stringify(u.api.anfragen[0]);
    expect(anfrage).toContain(JSON.stringify(text.replace(/ \[D1 S\. 1\]$/, "")).slice(1, -1));
    expect(anfrage).toContain("Schulalter");
    expect(anfrage.includes("verlegt die Tube, es folgt")).toBe(erwartet.urteil === "andere_seite");
  });
});

// Eval S3 Nr. 4 (Klasse M): "Bei 20 richtig zitierten Fakten werden mit echtem Entscheider mehr als einer falsch
// markiert". Ohne echtes Modell prüft der Test nur den Anteil des Codes: Welche der 20 Fakten markiert der Code selbst,
// welche gibt er dem Entscheider, und bleibt ein Urteil "gestützt" ohne Marke. Ob das echte Lehrmodell die unklaren
// Fakten als gestützt erkennt, misst erst ein Lauf mit echtem Modell.
describe("Eval S3 Nr. 4, soweit ohne echtes Modell", () => {
  let u: Umgebung | null = null;
  afterEach(async () => {
    await u?.schliessen();
    u = null;
  });

  /** Zehn Seiten eines Skripts zur Pädiatrie in der HNO, zwei Fakten je Seite. */
  const SEITEN: [string, string][] = [
    ["Adenoide", "Die Rachenmandel bildet sich ab dem Schulalter zurück. Vergrösserte Adenoide verlegen die Tubenöffnung und begünstigen einen Paukenerguss."],
    ["Adenotomie", "Die Adenotomie ist die Entfernung der Rachenmandel. Typische Indikation ist die behinderte Nasenatmung mit Mundatmung und Schnarchen."],
    ["Tonsillitis", "Die akute Tonsillitis wird meist durch Viren ausgelöst. Bei bakterieller Ursache sind Streptokokken der Gruppe A am häufigsten."],
    ["Peritonsillarabszess", "Ein Peritonsillarabszess zeigt sich mit Kieferklemme und kloßiger Sprache. Die Uvula ist zur gesunden Seite verdrängt."],
    ["Otitis media", "Die akute Otitis media ist bei Kleinkindern häufig, weil ihre Tuba auditiva kurz und horizontal verläuft. Das Trommelfell ist gerötet und vorgewölbt."],
    ["Mastoiditis", "Die Mastoiditis ist eine Komplikation der Otitis media. Die Ohrmuschel steht ab und hinter dem Ohr ist die Haut gerötet und druckschmerzhaft."],
    ["Fremdkörper", "Knopfbatterien in der Nase sind ein Notfall, weil sie in Stunden eine Nekrose verursachen. Einseitiger fötider Schnupfen beim Kind weckt den Verdacht auf einen Fremdkörper."],
    ["Epiglottitis", "Die Epiglottitis verursacht inspiratorischen Stridor, Speichelfluss und hohes Fieber. Seit der Hib-Impfung ist sie selten geworden."],
    ["Krupp", "Der Pseudokrupp zeigt bellenden Husten und Heiserkeit, meist nachts. Er wird durch Parainfluenzaviren ausgelöst."],
    ["Hörscreening", "Das Neugeborenen-Hörscreening misst otoakustische Emissionen. Eine angeborene Schwerhörigkeit soll vor dem sechsten Lebensmonat versorgt werden."],
  ];
  const MATERIAL: Pruefseite[] = SEITEN.map(([titel, text], i) => ({ dokument: "D1", nr: i + 1, text: `${titel}\n${text}`, zeitmarken: [] }));

  /** 20 Fakten, wie Turny sie in eigenen Worten nennt, jeder mit der richtigen Seite. */
  const FAKTEN = [
    "Ab dem Schulalter wird die Rachenmandel kleiner. [D1 S. 1]",
    "Grosse Adenoide können die Tube verschliessen, dann entsteht oft ein Paukenerguss. [D1 S. 1]",
    "Bei der Adenotomie wird die Rachenmandel entfernt. [D1 S. 2]",
    "Kinder, die wegen der Polypen schlecht durch die Nase atmen und schnarchen, sind typische Kandidaten. [D1 S. 2]",
    "Die meisten akuten Mandelentzündungen sind viral. [D1 S. 3]",
    "Ist sie bakteriell, stecken meist A-Streptokokken dahinter. [D1 S. 3]",
    "Typisch für den Abszess sind eine Kieferklemme und eine kloßige Sprache. [D1 S. 4]",
    "Das Zäpfchen wird zur gesunden Seite verschoben. [D1 S. 4]",
    "Kleinkinder bekommen oft eine Mittelohrentzündung, da ihre Ohrtrompete kurz und waagrecht liegt. [D1 S. 5]",
    "Das Trommelfell ist dabei rot und vorgewölbt. [D1 S. 5]",
    "Eine Mastoiditis kann als Komplikation einer Otitis media auftreten. [D1 S. 6]",
    "Die Ohrmuschel steht dann ab, die Haut hinter dem Ohr ist rot und schmerzt auf Druck. [D1 S. 6]",
    "Eine Knopfbatterie in der Nase ist ein Notfall, sie verätzt das Gewebe innerhalb von Stunden. [D1 S. 7]",
    "Einseitiger, übel riechender Schnupfen beim Kind spricht für einen Fremdkörper. [D1 S. 7]",
    "Bei der Epiglottitis fallen inspiratorischer Stridor, Speicheln und hohes Fieber auf. [D1 S. 8]",
    "Durch die Hib-Impfung ist die Epiglottitis selten. [D1 S. 8]",
    "Pseudokrupp äussert sich mit bellendem Husten und Heiserkeit, vor allem in der Nacht. [D1 S. 9]",
    "Auslöser sind meist Parainfluenzaviren. [D1 S. 9]",
    "Beim Hörscreening der Neugeborenen misst man otoakustische Emissionen. [D1 S. 10]",
    "Eine angeborene Schwerhörigkeit sollte vor dem sechsten Lebensmonat behandelt werden. [D1 S. 10]",
  ].join(" ");

  /** Die drei Fakten, deren Kernwörter nur zum Teil auf ihrer Seite stehen: der 2., 4. und 9. */
  const UNKLARE = [1, 3, 8];

  test("mit der Regel des Codes allein trügen drei der 20 richtig zitierten Fakten eine Marke", async () => {
    const geprueft = await quellenPruefen(FAKTEN, { seiten: MATERIAL, entscheider: null, ort: ORT });

    expect(geprueft).toHaveLength(20);
    const markiert = geprueft.flatMap((g, i) => (g.urteil === "gestuetzt" ? [] : [i]));
    expect(markiert).toEqual(UNKLARE);
  });

  test("der Code markiert keinen der 20 selbst und gibt nur die drei unklaren dem Lehrmodell, mit ihrer Seite", async () => {
    u = await umgebungErstellen(UNKLARE.map(() => "fundstelle-gestuetzt.sse"));
    const ort = await ortVon(u);

    const geprueft = await quellenPruefen(FAKTEN, { seiten: MATERIAL, entscheider: entscheiderMitLehrmodell(u.gateway), ort });

    expect(geprueft.filter((g) => g.urteil !== "gestuetzt")).toEqual([]);
    expect(u.api.anfragen).toHaveLength(3);
    // Die Anfragen laufen nebeneinander, ihre Reihenfolge ist offen.
    expect(u.api.anfragen.map((a) => /Genannte Seite, (D1 S\. \d+)/.exec(JSON.stringify(a))?.[1]).sort()).toEqual(["D1 S. 1", "D1 S. 2", "D1 S. 5"]);
  });
});
