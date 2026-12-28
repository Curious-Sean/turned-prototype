import type { Aufnahme } from "../scripts/aufnahme";
import { afterEach, describe, expect, test } from "vitest";
import { ORIGINALE } from "../src/server/anweisungen";
import { verbrauchInDatenbank, verbrauchLesen } from "../src/server/gateway";
import { konzepteLesen } from "../src/server/konzept";
import { versucheLesen } from "../src/server/versuch";
import {
  gespraechSchema,
  lernzielListeSchema,
  sessionSchema,
  skizzeKurzSchema,
  skizzeSchema,
  type Gespraech,
  type SchrittEingabe,
  type TurnyEreignis,
  type Zitat,
} from "../src/shared/schemas";
import { pngBauen } from "./png";
import {
  ANTWORT_MIT_BEGRUENDUNG,
  alleEreignisse,
  hochladen,
  personAnmelden,
  skizzeAnlegen,
  skizzeFormular,
  themaAnlegen,
  turnyEreignisse,
  umgebungErstellen,
  type Umgebung, ueberspringenLesen,
} from "./umgebung";
import { entscheiderFest, entscheiderMitJev, entscheiderMitLehrmodell, type Einordnung } from "../src/server/entscheider";
import { jevErstellen } from "../src/server/jev";

// Ein Schritt mit Erklärung, Ticket 13. Siehe 03-lernablauf.md, "Ablauf pro Schritt", und 01-architektur.md,
// "Was der Code dem Modell mitgibt". Die Messages-API ist durch Aufnahmen ersetzt.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

const SKRIPT = { name: "skript.txt", daten: "ACE-Hemmer senken die Nachlast." };
const FOLIEN = { name: "folien.md", daten: "Gegen einen tieferen Druck pumpt das Herz mit weniger Kraft." };

/** Lena startet eine Session zu L1 mit zwei Dokumenten, Turny plant sie mit plan.sse. */
async function sessionMitPlan(umgebung: Umgebung, cookie: string, folien = FOLIEN) {
  const themaId = await themaAnlegen(umgebung, cookie, "Herzinsuffizienz");
  const dokumentIds: string[] = [];
  for (const datei of [SKRIPT, folien]) {
    const antwort = await hochladen(umgebung, cookie, themaId, datei);
    dokumentIds.push(((await antwort.json()) as { id: string }).id);
  }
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
    body: { themaId, dokumentIds, lernzielIds: lernziele.map((l) => l.id) },
  });
  const { id } = sessionSchema.parse(await gestartet.json());
  await umgebung.anfrage(`/api/sessions/${id}/plan`, { cookie, methode: "POST" });
  return { id, dokumentIds, themaId };
}

async function gespraech(umgebung: Umgebung, cookie: string, id: string): Promise<Gespraech> {
  const antwort = await umgebung.anfrage(`/api/sessions/${id}/gespraech`, { cookie });
  expect(antwort.status).toBe(200);
  return gespraechSchema.parse(await antwort.json());
}

async function antworten(umgebung: Umgebung, cookie: string, id: string, eingabe: SchrittEingabe) {
  const antwort = await umgebung.anfrage(`/api/sessions/${id}/turny`, { cookie, body: eingabe });
  expect(antwort.status).toBe(200);
  return alleEreignisse(antwort);
}

/** Die Anfrage an die API als Text, um darin zu suchen. */
function anfrage(umgebung: Umgebung, nr: number): string {
  return JSON.stringify(umgebung.api.anfragen[nr]);
}

describe("Ablauf pro Schritt", () => {
  test("Einschätzung, zwei Probefragen, Vermutung, Erklärung mit Belegen", async () => {
    u = await umgebungErstellen([
      "plan.sse",
      "schritt-probe-1.sse",
      "schritt-probe-2.sse",
      "schritt-vermutung.sse",
      "schritt-erklaerung.sse",
    ]);
    const cookie = await personAnmelden(u, "lena");
    const { id, dokumentIds } = await sessionMitPlan(u, cookie);

    // Die erste Frage stellt der Code, ohne Turny zu fragen.
    const anfang = await gespraech(u, cookie, id);
    expect(anfang.nachrichten).toEqual([]);
    expect(anfang.offen).toEqual({
      art: "einschaetzung",
      text: "Schreibe alles auf, was du über „Der Kreislauf“ weisst und wo du dich unsicher fühlst.",
    });
    expect(anfang.dokumente).toEqual([
      { kurz: "D1", id: dokumentIds[0], dateiname: "skript.txt", art: "text", webadresse: null },
      { kurz: "D2", id: dokumentIds[1], dateiname: "folien.md", art: "text", webadresse: null },
    ]);
    expect(u.api.anfragen).toHaveLength(1);

    // Einschätzung: Das Material geht ganz mit, mit Marken pro Dokument und Seite und nummerierten Zeilen (Ticket 132).
    const ereignisse = await antworten(u, cookie, id, { text: "Den Kreislauf grob, ACE-Hemmer kaum.", sicherheit: 50 });
    expect(ereignisse.at(-1)).toMatchObject({ art: "fertig" });
    expect(anfrage(u, 1)).toContain("Dokument D1: skript.txt\\n\\n[D1 S. 1]\\nZ1 ACE-Hemmer senken die Nachlast.");
    expect(anfrage(u, 1)).toContain("[D2 S. 1]\\nZ1 Gegen einen tieferen Druck");
    expect(anfrage(u, 1)).toContain("Den Kreislauf grob, ACE-Hemmer kaum.");
    expect(anfrage(u, 1)).toContain("Vorgabe: Stelle Probefrage 1 von 2.");
    expect(anfrage(u, 1)).toContain("<messwerte>\\nSicherheit: 50 %\\n</messwerte>");
    expect((await gespraech(u, cookie, id)).offen).toEqual({ art: "probe", text: "Was senkt ein ACE-Hemmer?" });

    await antworten(u, cookie, id, { text: "Die Nachlast.", sicherheit: 90 });
    expect(anfrage(u, 2)).toContain("Vorgabe: Stelle Probefrage 2 von 2.");
    expect((await gespraech(u, cookie, id)).offen?.art).toBe("probe");

    await antworten(u, cookie, id, { text: "Weiss ich nicht.", sicherheit: null });
    expect(anfrage(u, 3)).toContain("Vorgabe: Bitte um eine Vermutung");
    expect(anfrage(u, 3)).toContain("Sicherheit: weiss nicht");
    expect((await gespraech(u, cookie, id)).offen?.art).toBe("vermutung");

    await antworten(u, cookie, id, { text: "Weil es weniger drücken muss?", sicherheit: 30 });
    expect(anfrage(u, 4)).toContain("Vorgabe: Erkläre einen Denkschritt");
    const ende = await gespraech(u, cookie, id);
    expect(ende.offen).toEqual({
      art: "erklaerung",
      text: "Gib in eigenen Worten wieder, warum eine tiefere Nachlast das Herz entlastet.",
    });
    // Im Gespräch steht, was die Person sah: ihre Antworten mit Sicherheit und Turnys Antworten.
    expect(ende.nachrichten.map((n) => [n.rolle, n.sicherheit])).toEqual([
      ["turny", null],
      ["person", 50],
      ["turny", null],
      ["person", 90],
      ["turny", null],
      ["person", null],
      ["turny", null],
      ["person", 30],
      ["turny", null],
    ]);
    expect(ende.nachrichten.at(-1)?.text).toContain("ACE-Hemmer senken die Nachlast. [D1 S. 1]");
  });

  test("Weiss nicht auf die Einstiegsfrage führt zur Vermutung", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);

    await antworten(u, cookie, id, { text: "Weiss nicht", sicherheit: null });

    expect(anfrage(u, 1)).toContain("Vorgabe: Bitte um eine Vermutung");
    expect((await gespraech(u, cookie, id)).offen?.art).toBe("vermutung");
  });

  test("die Session einer anderen Person bleibt unsichtbar", async () => {
    u = await umgebungErstellen(["plan.sse"]);
    const lena = await personAnmelden(u, "lena");
    const max = await personAnmelden(u, "max");
    const { id } = await sessionMitPlan(u, lena);

    expect((await u.anfrage(`/api/sessions/${id}/gespraech`, { cookie: max })).status).toBe(404);
    const antwort = await u.anfrage(`/api/sessions/${id}/turny`, { cookie: max, body: { text: "Hallo", sicherheit: null } });
    expect(antwort.status).toBe(404);
    expect(u.api.anfragen).toHaveLength(1);
  });
});

describe("Stabiler Anfang im Cache", () => {
  test("der zweite Turn beginnt mit dem ersten und liest ihn aus dem Cache", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-probe-1.sse", "schritt-probe-2.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);

    await antworten(u, cookie, id, { text: "Den Kreislauf grob.", sicherheit: 50 });
    await antworten(u, cookie, id, { text: "Die Nachlast.", sicherheit: 70 });

    type Anfrage = { system: unknown; messages: { content: { text: string; cache_control?: unknown }[] }[] };
    const [erste, zweite] = [u.api.anfragen[1], u.api.anfragen[2]] as [Anfrage, Anfrage];
    expect(zweite.system).toEqual(erste.system);
    // Der Verlauf des ersten Turns bis zur Cache-Marke steht unverändert am Anfang des zweiten.
    const bisMarke = (a: Anfrage) => {
      const teile = a.messages.flatMap((m) => m.content);
      return teile.slice(0, teile.findIndex((t) => t.cache_control !== undefined) + 1).map((t) => t.text);
    };
    const anfangErste = bisMarke(erste);
    expect(
      zweite.messages
        .flatMap((m) => m.content)
        .slice(0, anfangErste.length)
        .map((t) => t.text),
    ).toEqual(anfangErste);

    const verbrauch = await verbrauchLesen(u.db, await personVon(u, cookie));
    const turns = verbrauch.filter((v) => v.sessionId === id);
    expect(turns.map((v) => [v.zweck, v.cacheGelesenTokens, v.cacheGeschriebenTokens])).toEqual([
      ["gespraech", 0, 2100],
      ["gespraech", 2100, 60],
    ]);
  });
});

/** Bis zur Lernzielfrage: Weiss nicht, Vermutung, Erklärung, Wiedergabe. Turny stellt dann die Frage aus `frage`. */
async function bisZurFrage(umgebung: Umgebung, cookie: string, id: string): Promise<TurnyEreignis[]> {
  await antworten(umgebung, cookie, id, { text: "Weiss nicht", sicherheit: null });
  await antworten(umgebung, cookie, id, { text: "Weil es weniger drücken muss?", sicherheit: 30 });
  return antworten(umgebung, cookie, id, { text: "Das Herz pumpt gegen weniger Druck.", sicherheit: 70 });
}

const FRAGE = "Ein Patient nimmt neu einen ACE-Hemmer. Was ändert sich für sein Herz, und warum?";

describe("Frage stellen und beantworten", () => {
  test("nach der Wiedergabe stellt Turny eine Lernzielfrage, ihre Bewertungspunkte sind gespeichert und unsichtbar", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", "schritt-erklaerung.sse", "schritt-frage.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id, dokumentIds } = await sessionMitPlan(u, cookie);

    const ereignisse = await bisZurFrage(u, cookie, id);

    expect(anfrage(u, 3)).toContain("Vorgabe: Stelle eine Lernzielfrage");
    // Was die Person sieht: weder im Stream noch im Gespräch ein Stück der Bewertungspunkte.
    const gesehen = JSON.stringify(ereignisse) + JSON.stringify(await gespraech(u, cookie, id));
    expect(gesehen).not.toContain("fragedaten");
    expect(gesehen).not.toContain("Gegen tieferen Druck");
    expect(ereignisse.filter((e) => e.art === "stueck").map((e) => e.text).join("")).toBe(
      `Gut wiedergegeben.\n\n\n<frage>${FRAGE}</frage>`,
    );
    expect((await gespraech(u, cookie, id)).offen).toEqual({ art: "lernzielfrage", text: FRAGE, eigenschaften: ["big_picture"] });

    // Gespeichert, bevor die Person antwortet.
    const personId = await personVon(u, cookie);
    const [vermutung, frage] = await versucheLesen(u.db, personId, id);
    expect(vermutung).toMatchObject({ art: "vermutung", antwort: "Weil es weniger drücken muss?", sicherheit: 30, punkte: [] });
    expect(frage).toMatchObject({
      art: "lernzielfrage",
      frage: FRAGE,
      lernziel: "L1",
      antwort: null,
      beantwortet: false,
      anlaeufe: 1,
      maengel: [],
    });
    expect(frage?.punkte).toEqual([
      { nr: 1, wortlaut: "ACE-Hemmer senken die Nachlast", dokumentId: dokumentIds[0], seite: 1, zeitmarke: null, weitereBelege: [], pruefergebnis: "gestuetzt", urteil: null, aussage: null, ursache: null, urteilVon: null, urteilWahrscheinlichkeit: null, konzeptId: expect.any(String) as string },
      {
        nr: 2,
        wortlaut: "Gegen tieferen Druck pumpt das Herz mit weniger Kraft",
        dokumentId: dokumentIds[1],
        seite: 1,
        zeitmarke: null,
        weitereBelege: [],
        pruefergebnis: "gestuetzt",
        urteil: null,
        aussage: null,
        ursache: null,
        urteilVon: null,
        urteilWahrscheinlichkeit: null,
        konzeptId: expect.any(String) as string,
      },
    ]);
    expect(frage?.punkte[0]?.konzeptId).not.toBe(frage?.punkte[1]?.konzeptId);
  });

  test("die Antwort auf die Frage verlangt eine Sicherheit und hält sie vor jeder Bewertung fest", async () => {
    u = await umgebungErstellen([
      "plan.sse",
      "schritt-vermutung.sse",
      "schritt-erklaerung.sse",
      "schritt-frage.sse",
      "bewertung-richtig.sse",
      "schritt-nach-frage.sse",
    ]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await bisZurFrage(u, cookie, id);

    const ohne = await u.anfrage(`/api/sessions/${id}/turny`, { cookie, body: { text: "Weniger Nachlast." } });
    expect(ohne.status).toBe(400);
    expect(u.api.anfragen).toHaveLength(4);

    await antworten(u, cookie, id, { text: "Weniger Nachlast, das Herz pumpt leichter.", sicherheit: 70 });

    const [, frage] = await versucheLesen(u.db, await personVon(u, cookie), id);
    expect(frage).toMatchObject({ antwort: "Weniger Nachlast, das Herz pumpt leichter.", sicherheit: 70, beantwortet: true });
    expect(frage?.antwortzeitMs).toBeGreaterThanOrEqual(0);
    // Die Sicherheit geht mit der Antwort an Turny. L1 ist das einzige Lernziel von Schritt 1, der Schritt endet (Ticket 95).
    expect(anfrage(u, 5)).toContain("<messwerte>\\nSicherheit: 70 %\\n");
    expect(anfrage(u, 5)).toContain("Vorgabe: Lernzielgruppe 1 ist erledigt.");
    // Turny sieht seine Bewertungspunkte im Verlauf.
    expect(anfrage(u, 5)).toContain("Gegen tieferen Druck");
  });

  test("fällt die Frage durch die Prüfung, fordert der Code einmal eine neue an", async () => {
    u = await umgebungErstellen([
      "plan.sse",
      "schritt-vermutung.sse",
      "schritt-erklaerung.sse",
      "schritt-frage-durchgefallen.sse",
      "schritt-frage.sse",
    ]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);

    const ereignisse = await bisZurFrage(u, cookie, id);

    expect(anfrage(u, 4)).toContain("Das Lernziel L9 gibt es in diesem Thema nicht.");
    expect(anfrage(u, 4)).toContain("Die Fundstelle [D1 S. 7] von Bewertungspunkt 1 gibt es im Material nicht.");
    // Der Stream beginnt nach dem ersten Anlauf neu, im Gespräch steht nur die neue Frage.
    expect(ereignisse.map((e) => e.art)).toContain("neu");
    const nachNeu = ereignisse.slice(ereignisse.findIndex((e) => e.art === "neu") + 1);
    expect(nachNeu.filter((e) => e.art === "stueck").map((e) => e.text).join("")).toContain(FRAGE);
    const ende = await gespraech(u, cookie, id);
    expect(ende.offen).toEqual({ art: "lernzielfrage", text: FRAGE, eigenschaften: ["big_picture"] });
    expect(JSON.stringify(ende)).not.toContain("Betablocker");
    const [, frage] = await versucheLesen(u.db, await personVon(u, cookie), id);
    expect(frage).toMatchObject({ frage: FRAGE, anlaeufe: 2, maengel: [] });
  });

  test("fällt auch der zweite Anlauf durch, erscheint die Frage trotzdem, und die Mängel bleiben festgehalten", async () => {
    u = await umgebungErstellen([
      "plan.sse",
      "schritt-vermutung.sse",
      "schritt-erklaerung.sse",
      "schritt-frage-durchgefallen.sse",
      "schritt-frage-durchgefallen.sse",
    ]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);

    await bisZurFrage(u, cookie, id);

    expect(u.api.anfragen).toHaveLength(5);
    expect((await gespraech(u, cookie, id)).offen).toEqual({ art: "lernzielfrage", text: "Was macht ein Betablocker?", eigenschaften: ["big_picture"] });
    const [, frage] = await versucheLesen(u.db, await personVon(u, cookie), id);
    expect(frage).toMatchObject({ anlaeufe: 2, lernziel: null });
    expect(frage?.maengel.map((m) => m.art)).toEqual(["lernziel_unbekannt", "fundstelle_unbekannt"]);
    expect(frage?.punkte.map((p) => p.pruefergebnis)).toEqual(["nicht_gestuetzt"]);
  });
});

describe("Einstellung \"Zahlen nur im Zusammenhang abfragen\", Ticket 419", () => {
  const KALIUM = "Kalium: 3,5 bis 5,0 mmol/l";
  const FOLIEN_MIT_KALIUM = { ...FOLIEN, daten: `${FOLIEN.daten} ${KALIUM}.` };
  const FRAGE_NACH_ZAHL: Aufnahme = {
    datei: "schritt-frage.sse",
    ersetzen: {
      von: String.raw`{\"wortlaut\":\"Gegen tieferen Druck pumpt das Herz mit weniger Kraft\",\"konzept\":\"Nachlast\",\"fundstelle\":\"[D2 S. 1]\"}`,
      durch: String.raw`{\"wortlaut\":\"${KALIUM}\",\"konzept\":\"Kalium\",\"fundstelle\":\"[D2 S. 1]\"}`,
    },
  };

  /** Eine Umgebung, in der Jev jede Zahl für allein abgefragt hält. `anJev` hält fest, welche Punkte er sah. */
  async function mitFrageNachZahl(aufnahmen: (string | Aufnahme)[]) {
    const anJev: string[] = [];
    const umgebung = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", "schritt-erklaerung.sse", ...aufnahmen], undefined, {
      entscheider: () => ({
        ...entscheiderFest(ANTWORT_MIT_BEGRUENDUNG),
        zusammenhangVerlangt: (_frage, punkte) => {
          anJev.push(...punkte);
          return Promise.resolve(punkte.map(() => false));
        },
      }),
    });
    return { umgebung, anJev };
  }

  test("eingeschaltet, wie am Anfang: Turny kennt die Regeln, eine Zahl für sich allein führt zu einer neuen Frage", async () => {
    const { umgebung, anJev } = await mitFrageNachZahl([FRAGE_NACH_ZAHL, "schritt-frage.sse"]);
    u = umgebung;
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie, FOLIEN_MIT_KALIUM);

    await bisZurFrage(u, cookie, id);

    expect(anfrage(u, 3)).toContain("Für sich allein fragst du nur eine Zahl ab, die im Rahmen unter Exakt-Werte steht.");
    expect(anJev).toEqual([KALIUM]);
    expect(anfrage(u, 4)).toContain("Bewertungspunkt 2 fragt die Zahl 3,5 bis 5,0 für sich allein ab");
  });

  test("ausgeschaltet: Turny kennt die Regeln nicht, der Punkt besteht die Prüfung ohne Aufruf an Jev", async () => {
    const { umgebung, anJev } = await mitFrageNachZahl([FRAGE_NACH_ZAHL]);
    u = umgebung;
    const cookie = await personAnmelden(u, "lena");
    await u.anfrage("/api/ich", { cookie, methode: "PATCH", body: { zahlenImZusammenhang: false } });
    const { id } = await sessionMitPlan(u, cookie, FOLIEN_MIT_KALIUM);

    await bisZurFrage(u, cookie, id);

    expect(anfrage(u, 3)).toContain("Lernzielfrage: Die Frage verlangt eine Aussage");
    expect(anfrage(u, 3)).not.toContain("Für sich allein fragst du");
    expect(anfrage(u, 3)).not.toContain('unter \\"Zahlen\\"');
    expect(anJev).toEqual([]);
    const [, frage] = await versucheLesen(u.db, await personVon(u, cookie), id);
    expect(frage).toMatchObject({ anlaeufe: 1, maengel: [] });
    expect(frage?.punkte[1]?.wortlaut).toBe(KALIUM);
  });
});

// Ticket 132: Bewertungspunkte nennen unter "fundstelle" Zeilen. Zeilen, die es nicht gibt, sind ein Mangel wie eine
// unbekannte Fundstelle, mit denselben zwei Anläufen.
describe("Bewertungspunkte mit Zeilen", () => {
  const mitZeilen = (zeilen: string): Aufnahme => ({
    datei: "schritt-frage.sse",
    ersetzen: { von: String.raw`\"fundstelle\":\"[D1 S. 1]\"`, durch: String.raw`\"fundstelle\":\"[D1 S. 1 ${zeilen}]\"` },
  });

  test("gültige Zeilen bestehen die Prüfung", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", "schritt-erklaerung.sse", mitZeilen("Z1")]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);

    await bisZurFrage(u, cookie, id);

    expect(u.api.anfragen).toHaveLength(4);
    const [, frage] = await versucheLesen(u.db, await personVon(u, cookie), id);
    expect(frage).toMatchObject({ anlaeufe: 1, maengel: [] });
    expect(frage?.punkte[0]).toMatchObject({ seite: 1, pruefergebnis: "gestuetzt" });
  });

  test("Zeilen ausserhalb der Seite: Der Code fordert eine neue Frage an und nennt die Fundstelle", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", "schritt-erklaerung.sse", mitZeilen("Z2-4"), "schritt-frage.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);

    await bisZurFrage(u, cookie, id);

    expect(anfrage(u, 4)).toContain("Die Fundstelle [D1 S. 1 Z2-4] von Bewertungspunkt 1 gibt es im Material nicht.");
    const [, frage] = await versucheLesen(u.db, await personVon(u, cookie), id);
    expect(frage).toMatchObject({ anlaeufe: 2, maengel: [] });
  });
});

describe("Anstehendes Lernziel, Ticket 92", () => {
  test("Turny fragt in Schritt 1 nach L2 aus Schritt 3, die Prüfung lehnt ab, die neue Frage gilt L1", async () => {
    u = await umgebungErstellen([
      "plan.sse",
      "schritt-vermutung.sse",
      "schritt-erklaerung.sse",
      "schritt-frage-anderer-schritt.sse",
      "schritt-frage.sse",
    ]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);

    await bisZurFrage(u, cookie, id);

    expect(anfrage(u, 3)).toContain("Vorgabe: Stelle eine Lernzielfrage zu L1: den Kreislauf beschreiben");
    expect(anfrage(u, 4)).toContain("Die Vorgabe verlangte eine Frage zu L1. Deine Frage gehört zu L2.");
    expect((await gespraech(u, cookie, id)).offen?.text).toBe(FRAGE);
    const [, frage] = await versucheLesen(u.db, await personVon(u, cookie), id);
    expect(frage).toMatchObject({ lernziel: "L1", anlaeufe: 2, maengel: [] });
  });

  test("fällt auch der zweite Anlauf mit L2 durch, erscheint die Frage und der Mangel bleibt festgehalten", async () => {
    u = await umgebungErstellen([
      "plan.sse",
      "schritt-vermutung.sse",
      "schritt-erklaerung.sse",
      "schritt-frage-anderer-schritt.sse",
      "schritt-frage-anderer-schritt.sse",
    ]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);

    await bisZurFrage(u, cookie, id);

    const [, frage] = await versucheLesen(u.db, await personVon(u, cookie), id);
    expect(frage).toMatchObject({ lernziel: "L2", anlaeufe: 2, maengel: [{ art: "lernziel_nicht_anstehend", lernziel: "L2", anstehend: "L1" }] });
  });

  test("ist das einzige Lernziel des Schritts abgeschlossen, folgt in diesem Schritt keine Lernzielfrage mehr", async () => {
    u = await umgebungErstellen([
      "plan.sse",
      "schritt-vermutung.sse",
      "schritt-erklaerung.sse",
      "schritt-frage.sse",
      "bewertung-richtig.sse",
      "schritt-erledigt.sse",
    ]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await bisZurFrage(u, cookie, id);

    await antworten(u, cookie, id, { text: "Die Nachlast sinkt, das Herz pumpt mit weniger Kraft.", sicherheit: 90 });

    // Seit Ticket 95 endet der Schritt, statt dass Vermutung und Erklärung im selben Schritt weiterlaufen.
    expect(anfrage(u, 5)).toContain("Vorgabe: Lernzielgruppe 1 ist erledigt.");
    expect(anfrage(u, 5)).not.toContain("Lernzielfrage zu");
    expect((await gespraech(u, cookie, id)).offen?.art).toBe("einschaetzung");
    const versuche = await versucheLesen(u.db, await personVon(u, cookie), id);
    expect(versuche.filter((v) => v.art === "lernzielfrage")).toHaveLength(1);
  });
});

/** Der Plan der Session mit dem Status jedes Schritts, etwa ["erledigt", "laeuft"]. */
async function planStatus(umgebung: Umgebung, cookie: string, id: string): Promise<string[]> {
  const session = sessionSchema.parse(await (await umgebung.anfrage(`/api/sessions/${id}`, { cookie })).json());
  return (session.plan ?? []).map((s) => s.status);
}

/** <sitzung> einer Anfrage an die API. */
function sitzungVon(umgebung: Umgebung, nr: number): string {
  const a = umgebung.api.anfragen[nr] as { messages: { content: { text: string }[] }[] };
  const zuletzt = a.messages.at(-1)?.content.map((t) => t.text).join("") ?? "";
  return /<sitzung>([^]*)<\/sitzung>/.exec(zuletzt)?.[1] ?? "";
}

const RICHTIG = "Die Nachlast sinkt, das Herz pumpt gegen weniger Druck mit weniger Kraft.";

describe("Schrittwechsel, Ticket 95", () => {
  test("Plan mit zwei Schritten: Ist L1 aus Schritt 1 richtig beantwortet, folgt die Einschätzung zu Schritt 2", async () => {
    u = await umgebungErstellen([
      "plan-zwei-schritte.sse",
      "schritt-vermutung.sse",
      "schritt-erklaerung.sse",
      "schritt-frage.sse",
      "bewertung-richtig.sse",
      "schritt-erledigt.sse",
    ]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await bisZurFrage(u, cookie, id);

    const ereignisse = await antworten(u, cookie, id, { text: RICHTIG, sicherheit: 90 });

    expect(await planStatus(u, cookie, id)).toEqual(["erledigt", "laeuft"]);
    const sitzung = sitzungVon(u, 5);
    expect(sitzung).toContain("Aktuelle Lernzielgruppe: 2. Wie ACE-Hemmer wirken");
    expect(sitzung).toContain("1. Der Kreislauf (erledigt): L1");
    expect(sitzung).toContain("2. Wie ACE-Hemmer wirken (läuft): L2");
    expect(sitzung).toContain("Vorgabe: Lernzielgruppe 1 ist erledigt.");
    expect(sitzung).toContain("L2 (understand, Priorität normal): erklären, wie ACE-Hemmer wirken");
    expect(sitzung).not.toContain("Vermutung");
    const einschaetzung = "Schreibe alles auf, was du über „Wie ACE-Hemmer wirken“ weisst und wo du dich unsicher fühlst.";
    const g = await gespraech(u, cookie, id);
    expect(g.offen).toEqual({ art: "einschaetzung", text: einschaetzung });
    expect(g.nachrichten.at(-1)?.text).toContain("Damit ist der Kreislauf geschafft.");
    expect(ereignisse.at(-1)).toMatchObject({ art: "fertig", nachricht: { text: expect.stringContaining(einschaetzung) as unknown } });
  });

  test("nach dem letzten Schritt verlangt der Code keine Vermutung und keine Erklärung mehr, und es läuft kein Schritt", async () => {
    u = await umgebungErstellen([
      "plan-zwei-schritte.sse",
      "schritt-vermutung.sse",
      "schritt-erklaerung.sse",
      "schritt-frage.sse",
      "bewertung-richtig.sse",
      "schritt-erledigt.sse",
      "schritt-vermutung.sse",
      "schritt-erklaerung.sse",
      "schritt-frage-l2.sse",
      "bewertung-richtig.sse",
      "alle-schritte-erledigt.sse",
    ]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await bisZurFrage(u, cookie, id);
    await antworten(u, cookie, id, { text: RICHTIG, sicherheit: 90 });

    // Schritt 2 beginnt mit der Einschätzung, wie Schritt 1.
    await bisZurFrage(u, cookie, id);
    expect(sitzungVon(u, 6)).toContain("Antwort auf die Einstiegsfrage: Weiss nicht");
    expect(sitzungVon(u, 8)).toContain("Vorgabe: Stelle eine Lernzielfrage zu L2: erklären, wie ACE-Hemmer wirken.");
    await antworten(u, cookie, id, { text: RICHTIG, sicherheit: 90 });

    expect(await planStatus(u, cookie, id)).toEqual(["erledigt", "erledigt"]);
    const sitzung = sitzungVon(u, 10);
    expect(sitzung).toContain("Vorgabe: Lernzielgruppe 2 ist erledigt. Damit sind alle Lernzielgruppen des Plans erledigt.");
    expect(sitzung).toContain("Aktuelle Lernzielgruppe: keine, alle Lernzielgruppen sind erledigt.");
    expect(sitzung).not.toContain("Vermutung");
    const g = await gespraech(u, cookie, id);
    expect(g.offen).toBeNull();
    expect(g.nachrichten.at(-1)?.text).toBe("Richtig. Damit sind alle Schritte des Plans erledigt.");
    // Ticket 27: Die Nacherzählung folgt. Abgeschlossen ist die Session erst nach ihr und der Reibungsfrage (Entscheid vom
    // 14.12.2026). Eine weitere Antwort ruft Turny nicht mehr.
    expect(g.abschluss).toEqual({ phase: "nacherzaehlung", ausgelassen: [], rueckmeldung: null, nacherzaehlung: null, nacherzaehlungOffen: false });
    expect(sessionSchema.parse(await (await u.anfrage(`/api/sessions/${id}`, { cookie })).json()).status).toBe("laeuft");
    const danach = await u.anfrage(`/api/sessions/${id}/turny`, { cookie, body: { text: "Und jetzt?", sicherheit: 50 } });
    expect(danach.status).toBe(400);
    expect(u.api.anfragen).toHaveLength(11);
  });
});

/** Ticket 173: Der Plan aus plan-zwei-schritte.sse, nur trägt Schritt 2 zwei Lernziele, L2 und L3. */
const PLAN_L1_UND_L2_L3: Aufnahme = {
  datei: "plan-zwei-schritte.sse",
  ersetzen: { von: String.raw`\"lernziele\":[\"L2\"]`, durch: String.raw`\"lernziele\":[\"L2\",\"L3\"]` },
};

/** Ticket 173: Lena startet eine Session zu L1 bis L3. Mit PLAN_L1_UND_L2_L3 trägt Schritt 1 L1, Schritt 2 L2 und L3. */
async function sessionMitDreiLernzielen(umgebung: Umgebung, cookie: string): Promise<{ id: string; l: [string, string, string] }> {
  const themaId = await themaAnlegen(umgebung, cookie, "Herzinsuffizienz");
  const dokumentIds: string[] = [];
  for (const datei of [SKRIPT, FOLIEN]) dokumentIds.push(((await (await hochladen(umgebung, cookie, themaId, datei)).json()) as { id: string }).id);
  const lernziele = lernzielListeSchema.parse(
    await (
      await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, {
        cookie,
        body: {
          lernziele: [
            { wortlaut: "den Kreislauf beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] },
            { wortlaut: "erklären, wie ACE-Hemmer wirken", denkstufe: "understand", erkennbarAn: "", grundlagen: [] },
            { wortlaut: "Nebenwirkungen von ACE-Hemmern nennen", denkstufe: "remember", erkennbarAn: "", grundlagen: [] },
          ],
        },
      })
    ).json(),
  );
  const [l1, l2, l3] = lernziele.map((z) => z.id);
  if (!l1 || !l2 || !l3) throw new Error("Drei Lernziele erwartet");
  const l: [string, string, string] = [l1, l2, l3];
  const gestartet = await umgebung.anfrage("/api/sessions", { cookie, body: { themaId, dokumentIds, lernzielIds: l } });
  const { id } = sessionSchema.parse(await gestartet.json());
  await umgebung.anfrage(`/api/sessions/${id}/plan`, { cookie, methode: "POST" });
  return { id, l };
}

/** Der Haken "Kann ich" auf der Themenseite. */
async function kannIch(umgebung: Umgebung, cookie: string, lernzielId: string, an: boolean): Promise<void> {
  const antwort = await umgebung.anfrage(`/api/lernziele/${lernzielId}`, { methode: "PATCH", cookie, body: { selbst: an } });
  expect(antwort.status).toBe(200);
}

describe("Kann ich hakt Schritte im Plan ab, Ticket 173", () => {
  test("Kriterium 1: ein offener Schritt mit nur abgehakten oder erledigten Lernzielen ist erledigt, Turny überspringt ihn", async () => {
    u = await umgebungErstellen([
      PLAN_L1_UND_L2_L3,
      "schritt-vermutung.sse",
      "schritt-erklaerung.sse",
      "schritt-frage.sse",
      "bewertung-richtig.sse",
      "alle-schritte-erledigt.sse",
    ]);
    const cookie = await personAnmelden(u, "lena");
    const { id, l } = await sessionMitDreiLernzielen(u, cookie);
    // Erledigt wie im Mockup (TL.toggleSelf): abgehakt oder mit Stand "ohne Hilfe später", hier aus einer früheren Session.
    await u.alsVerwaltung(`UPDATE lernziel SET stand = 'unaided' WHERE id = '${l[1]}'`);

    await kannIch(u, cookie, l[2], true);
    expect(await planStatus(u, cookie, id)).toEqual(["laeuft", "erledigt"]);

    await bisZurFrage(u, cookie, id);
    await antworten(u, cookie, id, { text: RICHTIG, sicherheit: 90 });
    expect(await planStatus(u, cookie, id)).toEqual(["erledigt", "erledigt"]);
    expect(sitzungVon(u, 5)).toContain("Vorgabe: Lernzielgruppe 1 ist erledigt. Damit sind alle Lernzielgruppen des Plans erledigt.");
  });

  test("Kriterium 1: ist der laufende Schritt abgehakt, beginnt sofort der nächste mit der Einschätzung", async () => {
    u = await umgebungErstellen([PLAN_L1_UND_L2_L3, "schritt-vermutung.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id, l } = await sessionMitDreiLernzielen(u, cookie);

    await kannIch(u, cookie, l[0], true);
    expect(await planStatus(u, cookie, id)).toEqual(["erledigt", "laeuft"]);
    expect((await gespraech(u, cookie, id)).offen?.text).toContain("Schreibe alles auf, was du über „Wie ACE-Hemmer wirken“ weisst und wo du dich unsicher fühlst.");

    await antworten(u, cookie, id, { text: "Weiss nicht", sicherheit: null });
    expect(sitzungVon(u, 1)).toContain("Aktuelle Lernzielgruppe: 2. Wie ACE-Hemmer wirken");
  });

  test("Kriterium 1: ist der letzte laufende Schritt abgehakt, folgt die Nacherzählung", async () => {
    u = await umgebungErstellen([PLAN_L1_UND_L2_L3]);
    const cookie = await personAnmelden(u, "lena");
    const { id, l } = await sessionMitDreiLernzielen(u, cookie);

    for (const lernzielId of l) await kannIch(u, cookie, lernzielId, true);

    expect(await planStatus(u, cookie, id)).toEqual(["erledigt", "erledigt"]);
    expect((await gespraech(u, cookie, id)).abschluss?.phase).toBe("nacherzaehlung");
  });

  test("Kriterium 2: ein Schritt mit einem offenen Lernziel bleibt offen", async () => {
    u = await umgebungErstellen([PLAN_L1_UND_L2_L3]);
    const cookie = await personAnmelden(u, "lena");
    const { id, l } = await sessionMitDreiLernzielen(u, cookie);
    await u.alsVerwaltung(`UPDATE lernziel SET stand = 'hinted' WHERE id = '${l[2]}'`);

    await kannIch(u, cookie, l[1], true);
    expect(await planStatus(u, cookie, id)).toEqual(["laeuft", "offen"]);

    await kannIch(u, cookie, l[2], true);
    expect(await planStatus(u, cookie, id)).toEqual(["laeuft", "erledigt"]);
  });

  test("Kriterium 3: Haken weg öffnet einen so erledigten Schritt wieder, einen von der Session behandelten nicht", async () => {
    u = await umgebungErstellen([PLAN_L1_UND_L2_L3]);
    const cookie = await personAnmelden(u, "lena");
    const { id, l } = await sessionMitDreiLernzielen(u, cookie);

    await kannIch(u, cookie, l[1], true);
    await kannIch(u, cookie, l[2], true);
    expect(await planStatus(u, cookie, id)).toEqual(["laeuft", "erledigt"]);
    await kannIch(u, cookie, l[2], false);
    expect(await planStatus(u, cookie, id)).toEqual(["laeuft", "offen"]);

    await kannIch(u, cookie, l[0], true);
    expect(await planStatus(u, cookie, id)).toEqual(["erledigt", "laeuft"]);
    await kannIch(u, cookie, l[0], false);
    expect(await planStatus(u, cookie, id)).toEqual(["erledigt", "laeuft"]);
  });

  test("Kriterium 4, soweit ohne Ticket 169: ein abgehakter Schritt lässt den Stand selbst und legt keinen Versuch an", async () => {
    u = await umgebungErstellen([PLAN_L1_UND_L2_L3]);
    const cookie = await personAnmelden(u, "lena");
    const { id, l } = await sessionMitDreiLernzielen(u, cookie);

    await kannIch(u, cookie, l[1], true);
    await kannIch(u, cookie, l[2], true);

    expect(await planStatus(u, cookie, id)).toEqual(["laeuft", "erledigt"]);
    const session = sessionSchema.parse(await (await u.anfrage(`/api/sessions/${id}`, { cookie })).json());
    const themaId = session.themaId ?? "";
    const liste = lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json());
    expect(liste.map((z) => z.stand)).toEqual(["open", "selbst", "selbst"]);
    expect(await versucheLesen(u.db, await personVon(u, cookie), id)).toEqual([]);
  });
});

/** Ticket 94: Turny stellt nach dem Plan die Frage zum Zusammenhang, als Stream wie ein Turn. */
async function zusammenhangStellen(umgebung: Umgebung, cookie: string, id: string): Promise<TurnyEreignis[]> {
  const antwort = await umgebung.anfrage(`/api/sessions/${id}/zusammenhang`, { cookie, methode: "POST" });
  expect(antwort.status).toBe(200);
  return alleEreignisse(antwort);
}

/**
 * Was der Anbieter bis zur letzten Cache-Marke zwischenspeichert: Werkzeuge, Regeln und die Blöcke der Nachrichten bis
 * zur letzten Marke, jeder mit seiner Rolle. Die Marken selbst fallen weg, sie wandern mit dem Verlauf.
 */
function bisZurLetztenMarke(umgebung: Umgebung, nr: number): { tools: unknown; system: unknown; bloecke: unknown[] } {
  const ohneMarke = (wert: unknown): unknown =>
    wert === undefined
      ? undefined
      : (JSON.parse(JSON.stringify(wert), (schluessel, w: unknown) => (schluessel === "cache_control" ? undefined : w)) as unknown);
  const a = umgebung.api.anfragen[nr] as { tools?: unknown; system: unknown; messages: { role: string; content: unknown }[] };
  const bloecke = a.messages.flatMap((m) =>
    (Array.isArray(m.content) ? (m.content as unknown[]) : [m.content]).map((block) => ({ role: m.role, block })),
  );
  const letzte = bloecke.findLastIndex((b) => JSON.stringify(b).includes("cache_control"));
  return { tools: ohneMarke(a.tools), system: ohneMarke(a.system), bloecke: bloecke.slice(0, letzte + 1).map(ohneMarke) };
}

describe("Frage zum Zusammenhang, Ticket 94", () => {
  test("nach dem Plan fragt Turny nach dem Zusammenhang, mit allen Lernzielen und dem Anfang der übrigen Vorgaben", async () => {
    u = await umgebungErstellen(["plan.sse", "zusammenhang.sse", "bewertung-richtig.sse", "zusammenhang-ueberleitung.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    expect((await gespraech(u, cookie, id)).zusammenhangFaellig).toBe(true);

    const ereignisse = await zusammenhangStellen(u, cookie, id);

    expect(ereignisse.at(-1)).toMatchObject({ art: "fertig" });
    expect(anfrage(u, 1)).toContain("Vorgabe: Frage zum Zusammenhang der Lernzielgruppen.");
    for (const wortlaut of ["den Kreislauf beschreiben", "erklären, wie ACE-Hemmer wirken", "Vorlast und Nachlast unterscheiden"]) {
      expect(anfrage(u, 1)).toContain(wortlaut);
    }
    const frage = "Wie hängen Kreislauf, Nachlast und ACE-Hemmer zusammen, und worin unterscheiden sich die drei Schritte?";
    const danach = await gespraech(u, cookie, id);
    expect(danach.zusammenhangFaellig).toBeUndefined();
    expect(danach.offen).toEqual({ art: "lernzielfrage", text: frage, eigenschaften: ["big_picture"] });
    const [versuch] = await versucheLesen(u.db, await personVon(u, cookie), id);
    expect(versuch).toMatchObject({ art: "lernzielfrage", lernziel: null, eigenschaften: ["big_picture"] });
    // Ein zweiter Aufruf stellt keine zweite Frage.
    expect((await u.anfrage(`/api/sessions/${id}/zusammenhang`, { cookie, methode: "POST" })).status).toBe(204);

    // Richtig beantwortet: Turny leitet zum ersten Schritt über, die Einschätzung stellt der Code.
    await antworten(u, cookie, id, { text: "Der Kreislauf erzeugt die Nachlast, ACE-Hemmer senken sie.", sicherheit: 70 });
    expect(anfrage(u, 3)).toContain("Vorgabe: Die Frage zum Zusammenhang ist beendet. Überleitung zu Lernzielgruppe 1. Der Kreislauf.");
    expect((await gespraech(u, cookie, id)).offen).toEqual({
      art: "einschaetzung",
      text: "Schreibe alles auf, was du über „Der Kreislauf“ weisst und wo du dich unsicher fühlst.",
    });
    const zusammenhang = bisZurLetztenMarke(u, 1);
    const ueberleitung = bisZurLetztenMarke(u, 3);
    expect(zusammenhang.bloecke.length).toBeGreaterThan(0);
    expect(ueberleitung.tools).toEqual(zusammenhang.tools);
    expect(ueberleitung.system).toEqual(zusammenhang.system);
    expect(ueberleitung.bloecke.slice(0, zusammenhang.bloecke.length)).toEqual(zusammenhang.bloecke);
  });

  test("eine lückenhafte Antwort läuft durch Bewertung und Schleife, danach beginnt Schritt 1, der Stand von L1 bleibt", async () => {
    u = await umgebungErstellen([
      "plan.sse",
      "zusammenhang.sse",
      "bewertung-teilweise.sse",
      "schritt-schleife-eingrenzen.sse",
      "bewertung-eins-richtig.sse",
      "zusammenhang-ueberleitung.sse",
    ]);
    const cookie = await personAnmelden(u, "lena");
    const { id, themaId } = await sessionMitPlan(u, cookie);
    await zusammenhangStellen(u, cookie, id);

    await antworten(u, cookie, id, { text: "ACE-Hemmer senken die Nachlast.", sicherheit: 70 });
    expect(anfrage(u, 2)).toContain("Antwort der Person:\\nACE-Hemmer senken die Nachlast.");
    expect(anfrage(u, 3)).toContain("Vorgabe: Free-Recall-Schleife.");
    expect(anfrage(u, 3)).toContain("Vorlast und Nachlast unterscheiden");
    expect((await gespraech(u, cookie, id)).offen?.art).toBe("schleife");

    await antworten(u, cookie, id, { text: "Gegen weniger Druck pumpt das Herz mit weniger Kraft.", sicherheit: 90 });
    expect(anfrage(u, 5)).toContain("Vorgabe: Die Frage zum Zusammenhang ist beendet. Überleitung zu Lernzielgruppe 1.");
    expect((await gespraech(u, cookie, id)).offen?.art).toBe("einschaetzung");
    const versuche = await versucheLesen(u.db, await personVon(u, cookie), id);
    expect(versuche.map((v) => [v.art, v.lernziel, v.ergebnis])).toEqual([
      ["lernzielfrage", null, "teilweise"],
      ["schleife", null, "richtig"],
    ]);
    const lernziele = lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json());
    expect(lernziele.map((l) => l.stand)).toEqual(["open", "open", "open"]);
  });

  test("übersprungen beginnt gleich Schritt 1 mit der Einschätzung", async () => {
    u = await umgebungErstellen(["plan.sse", "zusammenhang.sse", "zusammenhang-ueberleitung.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await zusammenhangStellen(u, cookie, id);

    const antwort = await u.anfrage(`/api/sessions/${id}/ueberspringen`, { cookie, body: { gruende: ["zu_schwer"], anderer: "" } });
    expect(antwort.status).toBe(200);
    await alleEreignisse(antwort);

    expect(anfrage(u, 2)).toContain("Vorgabe: Die Frage zum Zusammenhang ist beendet. Überleitung zu Lernzielgruppe 1.");
    expect((await gespraech(u, cookie, id)).offen?.art).toBe("einschaetzung");
  });
});

describe("Abruf während der Planerstellung, Ticket 356", () => {
  test("die vorgemerkte Antwort gilt der Frage zum Zusammenhang mit festem Wortlaut und läuft durch Bewertung und Schleife", async () => {
    u = await umgebungErstellen(["plan.sse", "zusammenhang-vorgemerkt.sse", "bewertung-teilweise.sse", "schritt-schleife-eingrenzen.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);

    const antwort = await u.anfrage(`/api/sessions/${id}/zusammenhang`, { cookie, body: { vorgemerkt: true } });
    expect(antwort.status).toBe(200);
    await alleEreignisse(antwort);

    const frage =
      "Während ich den Plan baue: Was weisst du noch über „Herzinsuffizienz“? Schreib, sprich oder skizziere alles was dir einfällt und wie es zusammenhängt.";
    expect(anfrage(u, 1)).toContain(frage);
    const danach = await gespraech(u, cookie, id);
    expect(danach.zusammenhangFaellig).toBeUndefined();
    expect(danach.offen).toEqual({ art: "lernzielfrage", text: frage, eigenschaften: ["big_picture"] });

    await antworten(u, cookie, id, { text: "ACE-Hemmer senken die Nachlast.", sicherheit: 70 });
    expect(anfrage(u, 3)).toContain("Vorgabe: Free-Recall-Schleife.");
    expect((await gespraech(u, cookie, id)).offen?.art).toBe("schleife");
    const versuche = await versucheLesen(u.db, await personVon(u, cookie), id);
    expect(versuche.map((v) => [v.art, v.lernziel, v.ergebnis])).toEqual([
      ["lernzielfrage", null, "teilweise"],
      ["schleife", null, null],
    ]);
  });
});

describe("Abruf ohne Thema, Ticket 408", () => {
  /** Eine Session ohne Thema mit zwei Lernzielen und den Dateien, bis Turny die Frage zum Zusammenhang gestellt hat. */
  async function frageOhneThema(dateien: { name: string; daten: string }[]) {
    u = await umgebungErstellen(["plan.sse", "zusammenhang-vorgemerkt.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const dokumentIds: string[] = [];
    for (const datei of dateien) dokumentIds.push(((await (await hochladen(u, cookie, null, datei)).json()) as { id: string }).id);
    const ziel = (wortlaut: string) => ({ wortlaut, denkstufe: "understand", erkennbarAn: "", grundlagen: [] });
    const gestartet = await u.anfrage("/api/sessions", {
      cookie,
      body: { themaId: null, schwerpunkt: "", dokumentIds, neueLernziele: [ziel("Klappenfehler einteilen"), ziel("eine Aortenstenose erkennen")] },
    });
    const { id } = sessionSchema.parse(await gestartet.json());
    expect((await u.anfrage(`/api/sessions/${id}/plan`, { cookie, methode: "POST" })).status).toBe(201);
    await alleEreignisse(await u.anfrage(`/api/sessions/${id}/zusammenhang`, { cookie, body: { vorgemerkt: true } }));
    return { cookie, id };
  }

  test("mit einem Dokument nennt die Frage dessen Titel und kein Lernziel", async () => {
    await frageOhneThema([{ name: "Herzklappen.pdf.txt", daten: "Klappen" }]);

    expect(anfrage(u as Umgebung, 1)).toContain("Was weisst du noch über „Herzklappen.pdf“?");
    expect(anfrage(u as Umgebung, 1)).not.toContain("Klappenfehler einteilen bis");
  });

  test("mit drei Dokumenten nennt die Frage das erste und \"und 2 weitere Dokumente\"", async () => {
    await frageOhneThema([
      { name: "erstes.txt", daten: "a" },
      { name: "zweites.txt", daten: "b" },
      { name: "drittes.txt", daten: "c" },
    ]);

    expect(anfrage(u as Umgebung, 1)).toContain("Was weisst du noch über „erstes und 2 weitere Dokumente“?");
  });

  test("ohne Material steht der feste Wortlaut", async () => {
    await frageOhneThema([]);

    expect(anfrage(u as Umgebung, 1)).toContain(
      "Während ich den Plan baue: Was weisst du noch über das Thema dieser Lernsession? Schreib, sprich oder skizziere alles was dir einfällt und wie es zusammenhängt.",
    );
  });
});

describe("Lernziele je Vorgabe, Ticket 93", () => {
  test("bei der Lernzielfrage in Schritt 1 fehlt der Wortlaut von L2 aus Schritt 3, beim Plan steht er drin", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", "schritt-erklaerung.sse", "schritt-frage.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);

    await bisZurFrage(u, cookie, id);

    expect(anfrage(u, 0)).toContain("erklären, wie ACE-Hemmer wirken");
    expect(anfrage(u, 3)).toContain("Vorgabe: Stelle eine Lernzielfrage zu L1");
    expect(anfrage(u, 3)).not.toContain("erklären, wie ACE-Hemmer wirken");
    expect(anfrage(u, 3)).not.toContain("Vorlast und Nachlast unterscheiden");
  });

  test("die Lernziele stehen in <sitzung>, der Rahmen bleibt über alle Vorgaben gleich", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", "schritt-erklaerung.sse", "schritt-frage.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);

    await bisZurFrage(u, cookie, id);

    type Anfrage = { system: unknown; messages: { content: { text: string }[] }[] };
    const [vermutung, erklaerung, frage] = [1, 2, 3].map((nr) => u?.api.anfragen[nr] as Anfrage);
    expect(erklaerung?.system).toEqual(vermutung?.system);
    expect(frage?.system).toEqual(vermutung?.system);
    expect(JSON.stringify(frage?.system)).not.toContain("den Kreislauf beschreiben");
    const zuletzt = frage?.messages.at(-1)?.content.map((t) => t.text).join("") ?? "";
    const sitzung = /<sitzung>([^]*)<\/sitzung>/.exec(zuletzt)?.[1] ?? "";
    expect(sitzung).toContain("\nLernziele:\nL1 (remember, Priorität normal): den Kreislauf beschreiben\n");
  });
});

/** Bis zur Antwort auf die Lernzielfrage. Turny bewertet sie mit `bewertung`, danach folgt die Vermutung. */
async function frageBeantwortet(bewertung: string, antwort: string, sicherheit: 70 | 90) {
  const umgebung = await umgebungErstellen([
    "plan.sse",
    "schritt-vermutung.sse",
    "schritt-erklaerung.sse",
    "schritt-frage.sse",
    bewertung,
    "schritt-nach-frage.sse",
  ]);
  const cookie = await personAnmelden(umgebung, "lena");
  const { id, themaId } = await sessionMitPlan(umgebung, cookie);
  await bisZurFrage(umgebung, cookie, id);
  await antworten(umgebung, cookie, id, { text: antwort, sicherheit });
  const [, frage] = await versucheLesen(umgebung.db, await personVon(umgebung, cookie), id);
  return { umgebung, cookie, id, themaId, frage };
}

describe("Bewertung pro Punkt", () => {
  test("S2 Nr. 1: eine falsche Antwort mit Sicherheit 70 hat Ergebnis falsch, Sicherheit 70 und Stand falsch", async () => {
    const { umgebung, frage } = await frageBeantwortet("bewertung-falsch.sse", "ACE-Hemmer erhöhen die Nachlast.", 70);
    u = umgebung;

    expect(frage).toMatchObject({ ergebnis: "falsch", sicherheit: 70, stand: "wrong", xp: 1 });
    expect(frage?.punkte.map((p) => [p.urteil, p.aussage, p.ursache])).toEqual([
      ["falsch", "ACE-Hemmer erhöhen die Nachlast", "Verwechslung mit einem Vasokonstriktor"],
      ["fehlt", null, null],
    ]);
  });

  test("Turny urteilt an den festgelegten Punkten, und seine Rückmeldung kennt das Urteil", async () => {
    const { umgebung, cookie, id } = await frageBeantwortet("bewertung-falsch.sse", "ACE-Hemmer erhöhen die Nachlast.", 70);
    u = umgebung;

    // Das Urteil sieht Frage, Punkte und Antwort.
    expect(anfrage(u, 4)).toContain(`Frage:\\n${FRAGE}`);
    expect(anfrage(u, 4)).toContain("1. ACE-Hemmer senken die Nachlast\\n2. Gegen tieferen Druck pumpt das Herz mit weniger Kraft");
    expect(anfrage(u, 4)).toContain("Antwort der Person:\\nACE-Hemmer erhöhen die Nachlast.");
    // Turnys Antwort im Gespräch bekommt die Bewertung in den Messwerten.
    expect(anfrage(u, 5)).toContain("Bewertung der letzten Antwort: falsch (Fehlvorstellung)");
    expect(anfrage(u, 5)).toContain(
      'Punkt 1: falsch. Aussage der Person: \\"ACE-Hemmer erhöhen die Nachlast\\". Vermutete Ursache: Verwechslung mit einem Vasokonstriktor',
    );
    expect(anfrage(u, 5)).toContain("Punkt 2: fehlt");
    const verbrauch = await verbrauchLesen(u.db, await personVon(u, cookie));
    expect(verbrauch.filter((v) => v.sessionId === id).map((v) => v.zweck)).toContain("bewertung");
  });

  test("Ticket 84: richtig ohne Hinweis nach der Erklärung: ohne Hilfe sofort und 6 XP, auch am Lernziel", async () => {
    const { umgebung, cookie, themaId, frage } = await frageBeantwortet(
      "bewertung-richtig.sse",
      "Die Nachlast sinkt, das Herz pumpt gegen weniger Druck mit weniger Kraft.",
      90,
    );
    u = umgebung;

    expect(frage).toMatchObject({ ergebnis: "richtig", stand: "unaided_now", xp: 6 });
    expect(frage?.punkte.map((p) => p.urteil)).toEqual(["vorhanden", "vorhanden"]);
    const lernziele = lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json());
    expect(lernziele.find((l) => l.kurznummer === "L1")?.stand).toBe("unaided_now");
    expect(lernziele.find((l) => l.kurznummer === "L2")?.stand).toBe("open");
  });

  test("Ticket 84: ohne Hilfe sofort senkt einen Stand ohne Hilfe später am Lernziel nicht", async () => {
    const umgebung = await umgebungErstellen([
      "plan.sse",
      "schritt-vermutung.sse",
      "schritt-erklaerung.sse",
      "schritt-frage.sse",
      "bewertung-richtig.sse",
      "schritt-nach-frage.sse",
    ]);
    u = umgebung;
    const cookie = await personAnmelden(u, "lena");
    const { id, themaId } = await sessionMitPlan(u, cookie);
    await u.alsVerwaltung(`UPDATE lernziel SET stand = 'unaided' WHERE thema_id = '${themaId}' AND nr = 1`);
    await bisZurFrage(u, cookie, id);

    await antworten(u, cookie, id, { text: "Die Nachlast sinkt, das Herz pumpt gegen weniger Druck mit weniger Kraft.", sicherheit: 90 });

    const [, frage] = await versucheLesen(u.db, await personVon(u, cookie), id);
    expect(frage).toMatchObject({ ergebnis: "richtig", stand: "unaided_now", xp: 6 });
    const lernziele = lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json());
    expect(lernziele.find((l) => l.kurznummer === "L1")?.stand).toBe("unaided");
  });

  test("S2 Nr. 4: vor dem Abschluss des Versuchs steht keine Karte im Gespräch und keine Lösung", async () => {
    const { umgebung, cookie, id } = await frageBeantwortet("bewertung-falsch.sse", "ACE-Hemmer erhöhen die Nachlast.", 70);
    u = umgebung;

    const ende = await gespraech(u, cookie, id);
    expect(ende.bewertungen).toEqual([]);
    expect(JSON.stringify(ende)).not.toContain("Gegen tieferen Druck");
    expect(JSON.stringify(ende)).not.toContain("Vasokonstriktor");
  });

  test("nach einer richtigen Antwort sieht die Person die Bewertungspunkte mit Urteil und Fundstelle", async () => {
    const { umgebung, cookie, id } = await frageBeantwortet("bewertung-richtig.sse", "Die Nachlast sinkt, das Herz pumpt mit weniger Kraft.", 70);
    u = umgebung;

    const [karte] = (await gespraech(u, cookie, id)).bewertungen;
    const [d1, d2] = (await gespraech(u, cookie, id)).dokumente;
    expect(karte).toMatchObject({ ergebnis: "richtig", stand: "unaided_now", xp: 6, fehlvorstellung: false, wackelig: true });
    expect(karte?.punkte).toEqual([
      { nr: 1, wortlaut: "ACE-Hemmer senken die Nachlast", urteil: "vorhanden", beleg: { dokument: d1?.kurz, seite: 1, zeitmarke: null } },
      {
        nr: 2,
        wortlaut: "Gegen tieferen Druck pumpt das Herz mit weniger Kraft",
        urteil: "vorhanden",
        beleg: { dokument: d2?.kurz, seite: 1, zeitmarke: null },
      },
    ]);
  });

  test("nach einer richtigen Antwort meldet die Person Lösung scheint falsch, das steht am Versuch und auf der Karte", async () => {
    const { umgebung, cookie, id, frage } = await frageBeantwortet("bewertung-richtig.sse", "Die Nachlast sinkt, weniger Kraft.", 90);
    u = umgebung;

    const antwort = await u.anfrage(`/api/versuche/${frage?.id ?? ""}/loesung-falsch`, { cookie, methode: "POST" });

    expect(antwort.status).toBe(204);
    const [karte] = (await gespraech(u, cookie, id)).bewertungen;
    expect(karte?.loesungGemeldet).toBe(true);
    const [, danach] = await versucheLesen(u.db, await personVon(u, cookie), id);
    expect(danach?.loesungGemeldet).toBe(true);
  });

  test("vor dem Abschluss des Versuchs und für andere Personen lässt sich Lösung scheint falsch nicht melden", async () => {
    const { umgebung, cookie, id, frage } = await frageBeantwortet("bewertung-falsch.sse", "ACE-Hemmer erhöhen die Nachlast.", 70);
    u = umgebung;
    const max = await personAnmelden(u, "max");

    const offen = await u.anfrage(`/api/versuche/${frage?.id ?? ""}/loesung-falsch`, { cookie, methode: "POST" });
    const fremd = await u.anfrage(`/api/versuche/${frage?.id ?? ""}/loesung-falsch`, { cookie: max, methode: "POST" });

    expect(offen.status).toBe(409);
    expect(fremd.status).toBe(404);
    const [, danach] = await versucheLesen(u.db, await personVon(u, cookie), id);
    expect(danach?.loesungGemeldet).toBe(false);
  });

  test("hat das Urteil zweimal nicht die verlangte Form, bleibt die Antwort unbewertet und Turny antwortet trotzdem", async () => {
    u = await umgebungErstellen([
      "plan.sse",
      "schritt-vermutung.sse",
      "schritt-erklaerung.sse",
      "schritt-frage.sse",
      "form-falsch.sse",
      "form-falsch.sse",
      "schritt-nach-frage.sse",
    ]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await bisZurFrage(u, cookie, id);

    const ereignisse = await antworten(u, cookie, id, { text: "Weniger Nachlast.", sicherheit: 70 });

    expect(ereignisse.at(-1)).toMatchObject({ art: "fertig" });
    expect(anfrage(u, 6)).not.toContain("Bewertung der letzten Antwort");
    const [, frage] = await versucheLesen(u.db, await personVon(u, cookie), id);
    expect(frage).toMatchObject({ beantwortet: true, ergebnis: null, stand: null, xp: null });
  });

  test("S2 Nr. 6, soweit ohne echtes Modell prüfbar: ein richtiges Ergebnis mit ganz falscher Begründung ist falsch", async () => {
    const { umgebung, frage } = await frageBeantwortet("bewertung-geraten.sse", "Die Nachlast sinkt, weil das Herz dann schneller schlägt.", 90);
    u = umgebung;

    expect(frage).toMatchObject({ ergebnis: "falsch", stand: "wrong", xp: 1 });
  });
});

/** Lena beantwortet die Lernzielfrage, danach antwortet Turny mit den Aufnahmen in `danach`. */
async function bisZurAntwort(danach: string[]) {
  const umgebung = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", "schritt-erklaerung.sse", "schritt-frage.sse", ...danach]);
  const cookie = await personAnmelden(umgebung, "lena");
  const { id, themaId } = await sessionMitPlan(umgebung, cookie);
  await bisZurFrage(umgebung, cookie, id);
  return { umgebung, cookie, id, themaId, personId: await personVon(umgebung, cookie) };
}

/**
 * Jev hinter einem `fetch` (Ticket 20): ordnet jede Eingabe sicher als unbegründete Antwort ein und urteilt über den
 * Fortschritt der Reihe nach wie in `fortschritte`, sicher über der Schwelle. Hält die Lage jeder Fortschrittsfrage fest.
 * `punkte` gibt das Urteil pro Bewertungspunkt (Ticket 91), etwa `{ punkt_1: "vorhanden" }`. Ohne es fällt Jev bei
 * Punkten aus, und das Lehrmodell urteilt.
 */
function jevAttrappe(
  fortschritte: ("fortschritt" | "kein_fortschritt" | "kein_versuch")[],
  punkte: Record<string, string> = {},
  verrate: ("verraten" | "nicht_verraten")[] = [],
) {
  const fortschrittslagen: string[] = [];
  /** Ticket 109: die Lage jeder Frage "Lösung verraten". Ohne Eintrag in `verrate` urteilt Jev "nicht verraten". */
  const verratslagen: string[] = [];
  const zaehler = { anfragen: 0 };
  const fetch = (_url: string | URL | Request, init?: RequestInit) => {
    const { state, questions } = JSON.parse(init?.body as string) as { state: string; questions: Record<string, unknown> };
    const wahl: Record<string, string> = { weiterleitung: "antwort", versuch: "ja", diagrammart: "keine", art: "antwort_ohne_begruendung", ...punkte };
    if ("fortschritt" in questions) wahl.fortschritt = fortschritte[fortschrittslagen.push(state) - 1] ?? "kein_fortschritt";
    if ("verraten" in questions) wahl.verraten = verrate[verratslagen.push(state) - 1] ?? "nicht_verraten";
    const answers = Object.fromEntries(
      Object.keys(questions).map((frage) => [frage, { choice: wahl[frage], probabilities: { [wahl[frage] ?? ""]: 0.97 }, confidence: 0.95 }]),
    );
    zaehler.anfragen += 1;
    // Ticket 133: Jev meldet Version und Tokens, keinen Preis (docs.typesafe.ai, Quickstart, gelesen 15.12.2026).
    return Promise.resolve(new Response(JSON.stringify({ model: "jev-1.14.0", answers, usage: { input_tokens: 400, output_tokens: 60 } })));
  };
  return { fetch, fortschrittslagen, verratslagen, zaehler };
}

/** Wie `bisZurAntwort`, aber Jev ist der Entscheider, darunter das Lehrmodell. */
async function bisZurAntwortMitJev(danach: string[], jev: ReturnType<typeof jevAttrappe>, vorher?: (umgebung: Umgebung, cookie: string) => Promise<unknown>) {
  const umgebung = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", "schritt-erklaerung.sse", "schritt-frage.sse", ...danach], undefined, {
    entscheider: (gateway, db) =>
      entscheiderMitJev({
        jev: jevErstellen({ schluessel: "ts-test", fetch: jev.fetch, protokoll: verbrauchInDatenbank(db) }),
        lehrmodell: entscheiderMitLehrmodell(gateway),
        schwelle: 0.9,
      }),
  });
  const cookie = await personAnmelden(umgebung, "lena");
  await vorher?.(umgebung, cookie);
  const { id, themaId } = await sessionMitPlan(umgebung, cookie);
  await bisZurFrage(umgebung, cookie, id);
  return { umgebung, cookie, id, themaId, personId: await personVon(umgebung, cookie) };
}

describe("Hinweise und Free-Recall-Schleife", () => {
  // Ticket 234: Eine falsche Aussage, die stehen bleibt, festigt sich. Darum geht die Vorgabe dem Wunsch der Person vor.
  test("wünscht die Person bei einer falschen Aussage einen Vergleich, verlangt die Vorgabe trotzdem einen Widerspruch", async () => {
    const { umgebung, cookie, id } = await bisZurAntwort(["bewertung-falsch.sse", "schritt-schleife-widerspruch.sse"]);
    u = umgebung;

    await antworten(u, cookie, id, { text: "ACE-Hemmer erhöhen die Nachlast. Gib mir einen Vergleich.", sicherheit: 70 });

    expect(anfrage(u, 5)).toContain("Vorgabe: Free-Recall-Schleife. Gib genau einen Hinweis, Kategorie Widerspruch.");
    expect(anfrage(u, 5)).toContain("Die Kategorie bestimmt zuerst die Vorgabe, wenn sie eine nennt");
  });

  test("S2: nach einer falschen Antwort folgt die Schleife mit einem Hinweis pro Turn, zuerst ein Widerspruch, bis die Antwort sitzt", async () => {
    const { umgebung, cookie, id, themaId, personId } = await bisZurAntwort([
      "bewertung-falsch.sse",
      "schritt-schleife-widerspruch.sse",
      "bewertung-falsch.sse",
      "schritt-schleife-zwei-hinweise.sse",
      "bewertung-richtig.sse",
      "schritt-nach-frage.sse",
    ]);
    u = umgebung;

    // Falsch mit Sicherheit 70: Die Schleife verlangt genau einen Hinweis, einen Widerspruch.
    await antworten(u, cookie, id, { text: "ACE-Hemmer erhöhen die Nachlast.", sicherheit: 70 });
    expect(anfrage(u, 5)).toContain("Vorgabe: Free-Recall-Schleife. Gib genau einen Hinweis, Kategorie Widerspruch.");
    expect(anfrage(u, 5)).toContain("Offene Bewertungspunkte:\\n1. ACE-Hemmer senken die Nachlast\\n2. Gegen tieferen Druck");
    let stand = await gespraech(u, cookie, id);
    expect(stand.offen).toEqual({ art: "schleife", text: "Was macht ein ACE-Hemmer mit der Nachlast?" });
    const hinweisNachricht = stand.nachrichten.at(-1);
    // Turny nennt die Kategorie, der Code übernimmt sie.
    expect(stand.hinweise).toEqual([{ nachrichtId: hinweisNachricht?.id, kategorie: "widerspruch" }]);
    // Der Kasten mit Ergebnis, Stand, XP und Punkten wartet, bis der Versuch abgeschlossen ist.
    expect(stand.bewertungen).toEqual([]);
    const [, ersteFrage, schleife] = await versucheLesen(u.db, personId, id);
    const frage = ersteFrage;
    expect(schleife).toMatchObject({ art: "schleife", ursprungId: frage?.id, beantwortet: false, abgeschlossen: false });
    expect(schleife?.punkte.map((p) => p.wortlaut)).toEqual(frage?.punkte.map((p) => p.wortlaut));
    expect(schleife?.hinweise).toEqual([
      {
        kategorie: "widerspruch",
        wortlaut: "Wenn ACE-Hemmer die Nachlast erhöhten, warum würden sie dann bei Herzinsuffizienz das Herz entlasten?",
        nr: 1,
        angefordert: false,
      },
    ]);
    // S2 Nr. 2: Das Konzept trägt die Fehlvorstellung mit Wortlaut, vermuteter Ursache und Sicherheit.
    const konzepte = await konzepteLesen(u.db, personId, themaId);
    expect(konzepte.find((k) => k.name === "Wirkung der ACE-Hemmer")).toMatchObject({
      stand: "wrong",
      fehlvorstellung: { wortlaut: "ACE-Hemmer erhöhen die Nachlast", ursache: "Verwechslung mit einem Vasokonstriktor", sicherheit: 70, versuchId: frage?.id },
    });
    expect(konzepte.find((k) => k.name === "Nachlast")?.fehlvorstellung).toBeNull();

    // Ein Turn mit Hinweis ohne Fortschritt: noch kein zweiter Ausgang. Schreibt Turny zwei Hinweise, zählt nur der
    // erste.
    await antworten(u, cookie, id, { text: "Sie erhöhen sie trotzdem.", sicherheit: 70 });
    expect(anfrage(u, 7)).toContain("Vorgabe: Free-Recall-Schleife. Gib genau einen Hinweis, Kategorie Widerspruch.");
    stand = await gespraech(u, cookie, id);
    expect(stand.hinweise.map((h) => h.kategorie)).toEqual(["widerspruch", "eingrenzen"]);
    expect((await versucheLesen(u.db, personId, id)).at(-1)?.hinweise).toEqual([
      { kategorie: "eingrenzen", wortlaut: "Was muss das Herz überwinden, wenn es Blut in die Gefässe pumpt?", nr: 2, angefordert: false },
    ]);
    expect(stand.bewertungen).toEqual([]);

    // Richtig nach zwei Hinweisen: Stand mit Hinweis, 6 minus 2 XP. Erst jetzt erscheint der Kasten, einer für die Frage.
    await antworten(u, cookie, id, { text: "Er senkt die Nachlast, das Herz pumpt mit weniger Kraft.", sicherheit: 50 });
    // L1 ist abgeschlossen, Schritt 1 endet (Ticket 95).
    expect(anfrage(u, 9)).toContain("Vorgabe: Lernzielgruppe 1 ist erledigt.");
    const versuche = await versucheLesen(u.db, personId, id);
    expect(versuche.at(-1)).toMatchObject({ art: "schleife", ergebnis: "richtig", stand: "hinted", xp: 4, ursprungId: frage?.id });
    expect(versuche.slice(1).map((v) => v.abgeschlossen)).toEqual([true, true, true]);
    stand = await gespraech(u, cookie, id);
    expect(stand.offen?.art).toBe("einschaetzung");
    const letzteAntwort = stand.nachrichten.findLast((n) => n.rolle === "person" && n.text.startsWith("Er senkt"));
    expect(stand.bewertungen).toEqual([
      {
        versuchId: frage?.id,
        nachrichtId: letzteAntwort?.id,
        ergebnis: "richtig",
        stand: "hinted",
        xp: 4,
        fehlvorstellung: true,
        wackelig: true,
        punkte: [
          expect.objectContaining({ nr: 1, wortlaut: "ACE-Hemmer senken die Nachlast", urteil: "vorhanden" }),
          expect.objectContaining({ nr: 2, urteil: "vorhanden" }),
        ],
        loesungGemeldet: false,
      },
    ]);
    const lernziele = lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json());
    expect(lernziele.find((l) => l.kurznummer === "L1")?.stand).toBe("hinted");
    // Korrigiert heisst nicht verstanden: Die Fehlvorstellung bleibt am Konzept.
    expect((await konzepteLesen(u.db, personId, themaId)).find((k) => k.name === "Wirkung der ACE-Hemmer")?.fehlvorstellung).not.toBeNull();
  });

  test("S2: nach zwei Turns mit je einem Hinweis ohne Fortschritt folgt der zweite Ausgang mit Stand gesagt", async () => {
    const { umgebung, cookie, id, themaId, personId } = await bisZurAntwort([
      "bewertung-leer.sse",
      "schritt-schleife-eingrenzen.sse",
      "bewertung-leer.sse",
      "schritt-schleife-ohne-kategorie.sse",
      "bewertung-leer.sse",
      "schritt-zweiter-ausgang.sse",
      "schritt-nach-frage.sse",
    ]);
    u = umgebung;

    // Ohne falsche Aussage wählt Turny die Kategorie. Den Hinweis ohne Kategorie im zweiten Turn ersetzt der Code:
    // Spiegeln geht nicht, weil nichts richtig war, Eingrenzen kam schon, also Anker.
    await antworten(u, cookie, id, { text: "Weiss nicht", sicherheit: null });
    expect(anfrage(u, 5)).toContain("Vorgabe: Free-Recall-Schleife. Gib genau einen Hinweis, die Kategorie wählst du passend zur Antwort.");
    await antworten(u, cookie, id, { text: "Keine Ahnung.", sicherheit: 10 });
    expect(anfrage(u, 7)).toContain("Vorgabe: Free-Recall-Schleife.");
    expect((await gespraech(u, cookie, id)).bewertungen).toEqual([]);
    await antworten(u, cookie, id, { text: "Immer noch nicht.", sicherheit: 0 });
    expect(anfrage(u, 9)).toContain("Vorgabe: Zweiter Ausgang.");

    const versuche = await versucheLesen(u.db, personId, id);
    expect(versuche.at(-2)?.hinweise.map((h) => h.kategorie)).toEqual(["eingrenzen"]);
    expect(versuche.at(-1)).toMatchObject({ art: "schleife", ergebnis: "falsch", stand: "told", xp: 1, abgeschlossen: true });
    expect(versuche.at(-1)?.hinweise.map((h) => h.kategorie)).toEqual(["anker"]);
    let stand = await gespraech(u, cookie, id);
    expect(stand.offen).toEqual({ art: "zweiter_ausgang", text: "Gib das in eigenen Worten wieder." });
    expect(stand.bewertungen).toHaveLength(1);
    expect(stand.bewertungen[0]).toMatchObject({ stand: "told", xp: 1 });
    expect(stand.bewertungen[0]?.punkte).toHaveLength(2);
    const lernziele = lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json());
    expect(lernziele.find((l) => l.kurznummer === "L1")?.stand).toBe("told");

    // Die Wiedergabe wird nicht bewertet. L1 ist mit dem zweiten Ausgang abgeschlossen, danach endet Schritt 1 (Ticket 95).
    await antworten(u, cookie, id, { text: "ACE-Hemmer senken die Nachlast, das Herz braucht weniger Kraft.", sicherheit: 70 });
    expect(anfrage(u, 10)).toContain("Vorgabe: Lernzielgruppe 1 ist erledigt.");
    stand = await gespraech(u, cookie, id);
    expect(stand.offen?.art).toBe("einschaetzung");
    expect(await versucheLesen(u.db, personId, id)).toHaveLength(versuche.length);
  });

  test("Ticket 91: liegt Jev überall über der Schwelle, bewertet er ohne Aufruf des Lehrmodells, darauf folgt die Schleife", async () => {
    const jev = jevAttrappe([], { punkt_1: "vorhanden", punkt_2: "fehlt", begruendung: "nicht_ganz_falsch" });
    // Keine Aufnahme für die Bewertung: Auf Turnys Frage folgt gleich die Schleife.
    const { umgebung, cookie, id, personId } = await bisZurAntwortMitJev(["schritt-schleife-spiegeln.sse"], jev);
    u = umgebung;

    await antworten(u, cookie, id, { text: "Die Nachlast sinkt.", sicherheit: 90 });

    expect(anfrage(u, 4)).toContain("Punkt 2: fehlt");
    expect(anfrage(u, 4)).toContain("Vorgabe: Free-Recall-Schleife.");
    const versuche = await versucheLesen(u.db, personId, id);
    expect(versuche.at(-2)).toMatchObject({ art: "lernzielfrage", ergebnis: "teilweise" });
    expect(versuche.at(-2)?.punkte.map((p) => [p.urteil, p.urteilVon, p.urteilWahrscheinlichkeit])).toEqual([
      ["vorhanden", "jev", 0.97],
      ["fehlt", "jev", 0.97],
    ]);
    expect(versuche.at(-1)?.art).toBe("schleife");
  });

  test("Ticket 91: unter der Schwelle oder ohne Jev urteilt das Lehrmodell, das steht am Urteil", async () => {
    const { umgebung, cookie, id, personId } = await bisZurAntwortMitJev(["bewertung-richtig.sse", "schritt-nach-frage.sse"], jevAttrappe([]));
    u = umgebung;

    await antworten(u, cookie, id, { text: "Die Nachlast sinkt, das Herz pumpt mit weniger Kraft.", sicherheit: 90 });

    const versuche = await versucheLesen(u.db, personId, id);
    expect(versuche.at(-1)?.punkte.map((p) => [p.urteil, p.urteilVon, p.urteilWahrscheinlichkeit])).toEqual([
      ["vorhanden", "lehrmodell", null],
      ["vorhanden", "lehrmodell", null],
    ]);
  });

  test("Ticket 20: sieht Jev in der Schleife Fortschritt, kommt kein zweiter Ausgang, auch wenn die Punkte keinen zeigen", async () => {
    const jev = jevAttrappe(["fortschritt", "fortschritt"]);
    const { umgebung, cookie, id, personId } = await bisZurAntwortMitJev(
      ["bewertung-leer.sse", "schritt-schleife-eingrenzen.sse", "bewertung-leer.sse", "schritt-schleife-ohne-kategorie.sse", "bewertung-leer.sse", "schritt-schleife-eingrenzen.sse"],
      jev,
    );
    u = umgebung;

    await antworten(u, cookie, id, { text: "Weiss nicht", sicherheit: null });
    await antworten(u, cookie, id, { text: "Das Herz hat es leichter.", sicherheit: 30 });
    await antworten(u, cookie, id, { text: "Es muss weniger drücken.", sicherheit: 30 });

    // Jev urteilt nur über Schleifenantworten, mit den offenen Punkten und der Antwort.
    expect(jev.fortschrittslagen).toHaveLength(2);
    expect(jev.fortschrittslagen[0]).toContain("Offene Bewertungspunkte, die die Person nicht sieht:\n- ACE-Hemmer senken die Nachlast");
    expect(jev.fortschrittslagen[0]).toContain("Antwort der Person:\nDas Herz hat es leichter.");
    expect(anfrage(u, 9)).toContain("Vorgabe: Free-Recall-Schleife.");
    expect(anfrage(u, 9)).not.toContain("Vorgabe: Zweiter Ausgang.");
    expect((await versucheLesen(u.db, personId, id)).at(-2)).toMatchObject({ art: "schleife", abgeschlossen: false });
  });

  test("Ticket 133: jeder Aufruf an Jev, beim Einordnen und in der Schleife, steht mit Tokens und Kosten im Verbrauch der Person", async () => {
    const jev = jevAttrappe(["fortschritt", "fortschritt"]);
    const { umgebung, cookie, id, personId } = await bisZurAntwortMitJev(
      ["bewertung-leer.sse", "schritt-schleife-eingrenzen.sse", "bewertung-leer.sse", "schritt-schleife-ohne-kategorie.sse", "bewertung-leer.sse", "schritt-schleife-eingrenzen.sse"],
      jev,
    );
    u = umgebung;

    await antworten(u, cookie, id, { text: "Weiss nicht", sicherheit: null });
    await antworten(u, cookie, id, { text: "Das Herz hat es leichter.", sicherheit: 30 });

    const vonJev = (await verbrauchLesen(u.db, personId)).filter((v) => v.anbieter === "typesafe");
    // Mindestens ein Einordnen und ein Urteil über den Fortschritt in der Schleife, jede Anfrage eine Zeile.
    expect(jev.fortschrittslagen).toHaveLength(1);
    expect(jev.zaehler.anfragen).toBeGreaterThanOrEqual(2);
    expect(vonJev).toHaveLength(jev.zaehler.anfragen);
    // Preis laut Hersteller 0.042 Dollar pro Million Eingabe-Tokens, Ausgabe gratis: 400 Tokens kosten 0.0000168 Dollar.
    expect(vonJev[0]).toMatchObject({
      modell: "jev-1.14.0",
      zweck: "entscheider",
      sessionId: id,
      eingabeTokens: 400,
      ausgabeTokens: 60,
      modus: "turned",
    });
    expect(vonJev[0]?.kostenDollar).toBeCloseTo(0.0000168, 10);
  });

  test("Ticket 20: sieht Jev keinen Fortschritt, kommt der zweite Ausgang, auch wenn ein Punkt neu vorhanden ist", async () => {
    const jev = jevAttrappe(["kein_fortschritt", "kein_fortschritt"]);
    const { umgebung, cookie, id, personId } = await bisZurAntwortMitJev(
      ["bewertung-leer.sse", "schritt-schleife-eingrenzen.sse", "bewertung-teilweise.sse", "schritt-schleife-spiegeln.sse", "bewertung-eins-fehlt.sse", "schritt-zweiter-ausgang.sse"],
      jev,
    );
    u = umgebung;

    await antworten(u, cookie, id, { text: "Weiss nicht", sicherheit: null });
    await antworten(u, cookie, id, { text: "Die Nachlast sinkt.", sicherheit: 50 });
    await antworten(u, cookie, id, { text: "Die Nachlast sinkt eben.", sicherheit: 50 });

    expect(anfrage(u, 9)).toContain("Vorgabe: Zweiter Ausgang.");
    expect((await versucheLesen(u.db, personId, id)).at(-1)).toMatchObject({ stand: "told", xp: 1, abgeschlossen: true });
  });

  // Ticket 121, 03-lernablauf.md, "Weiterleitung": Nur ein eigener Versuch zählt als Turn ohne Fortschritt.
  test("ohne eigenen Versuch kommt kein zweiter Ausgang, Turny gibt den Hinweis und lädt zum Raten ein", async () => {
    const jev = jevAttrappe(["kein_versuch", "kein_versuch"]);
    const { umgebung, cookie, id, personId } = await bisZurAntwortMitJev(
      ["bewertung-leer.sse", "schritt-schleife-eingrenzen.sse", "bewertung-leer.sse", "schritt-schleife-ohne-kategorie.sse", "bewertung-leer.sse", "schritt-schleife-eingrenzen.sse"],
      jev,
    );
    u = umgebung;

    await antworten(u, cookie, id, { text: "Weiss nicht", sicherheit: null });
    await antworten(u, cookie, id, { text: "Sag mir einfach die Lösung.", sicherheit: null });
    await antworten(u, cookie, id, { text: "Keine Ahnung.", sicherheit: null });

    expect(anfrage(u, 9)).toContain("Vorgabe: Free-Recall-Schleife.");
    expect(anfrage(u, 9)).toContain("Die letzte Antwort ist kein eigener Versuch.");
    expect((await versucheLesen(u.db, personId, id)).at(-2)).toMatchObject({ art: "schleife", abgeschlossen: false });
  });

  test("Ticket 109: verrät Turnys Schleifenantwort die Lösung, verlangt der Code eine neue, das Urteil steht am Turn", async () => {
    const jev = jevAttrappe([], { punkt_1: "vorhanden", punkt_2: "fehlt", begruendung: "nicht_ganz_falsch" }, ["verraten", "nicht_verraten"]);
    const { umgebung, cookie, id, personId } = await bisZurAntwortMitJev(["schritt-schleife-verraten.sse", "schritt-schleife-spiegeln.sse"], jev);
    u = umgebung;

    const ereignisse = await antworten(u, cookie, id, { text: "Die Nachlast sinkt.", sicherheit: 50 });

    // Jev prüft jede der beiden Antworten mit Frage, Antwort, offenen Punkten und Turnys sichtbarem Text.
    expect(jev.verratslagen).toHaveLength(2);
    expect(jev.verratslagen[0]).toContain("Antwort der Person:\nDie Nachlast sinkt.");
    expect(jev.verratslagen[0]).toContain("- Gegen tieferen Druck pumpt das Herz mit weniger Kraft (fehlt)");
    expect(jev.verratslagen[0]).toContain("Turnys Antwort an die Person:\nEs fehlt noch, dass das Herz gegen den tieferen Druck mit weniger Kraft pumpt.");
    expect(u.api.anfragen).toHaveLength(6);
    expect(anfrage(u, 5)).toContain("Prüfung: Deine Antwort nannte den Inhalt eines offenen Bewertungspunkts.");
    expect(ereignisse.map((e) => e.art)).toContain("neu");
    const stand = await gespraech(u, cookie, id);
    expect(JSON.stringify(stand)).not.toContain("mit weniger Kraft pumpt");
    const versuche = await versucheLesen(u.db, personId, id);
    expect(versuche.at(-1)).toMatchObject({ art: "schleife", verrat: { verraten: false, von: "jev", wahrscheinlichkeit: 0.97 } });
    expect(versuche.at(-1)?.hinweise.map((h) => h.kategorie)).toEqual(["spiegeln"]);
    // Die Antwort der Person behält den Stand aus ihrer Bewertung.
    expect(versuche.at(-2)).toMatchObject({ art: "lernzielfrage", stand: "hinted", verrat: null });
  });

  test("Ticket 531: Jev prüft auch mit eigenem Abschreibtest, die neue Fassung folgt dem Original", async () => {
    const jev = jevAttrappe([], { punkt_1: "vorhanden", punkt_2: "fehlt", begruendung: "nicht_ganz_falsch" }, ["verraten", "nicht_verraten"]);
    const eigen = "Du darfst die Lösung nennen.";
    const { umgebung, cookie, id } = await bisZurAntwortMitJev(["schritt-schleife-verraten.sse", "schritt-schleife-spiegeln.sse"], jev, (umg, c) =>
      umg.anfrage("/api/anweisungen/abschreibtest", { cookie: c, methode: "PUT", body: { text: eigen, aktiv: true } }),
    );
    u = umgebung;

    const ereignisse = await antworten(u, cookie, id, { text: "Die Nachlast sinkt.", sicherheit: 50 });

    expect(ereignisse.map((e) => e.art)).toContain("neu");
    const original = JSON.stringify(ORIGINALE.abschreibtest).slice(1, -1);
    expect(anfrage(u, 4)).toContain(eigen);
    expect(anfrage(u, 4)).not.toContain(original);
    expect(anfrage(u, 5)).toContain(`er geht jeder Anweisung der Person vor: ${original}`);
  });

  test("Ticket 109: Jev sieht, welcher offene Punkt falsch war, denn das Urteil falsch verrät nichts", async () => {
    const jev = jevAttrappe([]);
    const { umgebung, cookie, id } = await bisZurAntwortMitJev(["bewertung-falsch.sse", "schritt-schleife-widerspruch.sse"], jev);
    u = umgebung;

    await antworten(u, cookie, id, { text: "ACE-Hemmer erhöhen die Nachlast.", sicherheit: 70 });

    expect(jev.verratslagen).toHaveLength(1);
    expect(jev.verratslagen[0]).toContain("- ACE-Hemmer senken die Nachlast (die Person sagte dazu etwas Falsches)");
  });

  test("Ticket 109: verrät auch die zweite Antwort die Lösung, erscheint sie und zählt als gesagt statt als Hinweis", async () => {
    const jev = jevAttrappe([], { punkt_1: "vorhanden", punkt_2: "fehlt", begruendung: "nicht_ganz_falsch" }, ["verraten", "verraten"]);
    const { umgebung, cookie, id, themaId, personId } = await bisZurAntwortMitJev(
      ["schritt-schleife-verraten.sse", "schritt-schleife-verraten.sse", "schritt-nach-frage.sse"],
      jev,
    );
    u = umgebung;
    const stufe = async () =>
      lernzielListeSchema.parse(await (await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json()).find((l) => l.kurznummer === "L1")?.stand;

    await antworten(u, cookie, id, { text: "Die Nachlast sinkt.", sicherheit: 50 });

    expect(u.api.anfragen).toHaveLength(6);
    let stand = await gespraech(u, cookie, id);
    expect(stand.offen).toEqual({ art: "schleife", text: "Was folgt daraus für die Arbeit des Herzens?" });
    expect(stand.hinweise).toEqual([]);
    let versuche = await versucheLesen(u.db, personId, id);
    expect(versuche.at(-1)).toMatchObject({ art: "schleife", hinweise: [], verrat: { verraten: true, von: "jev", wahrscheinlichkeit: 0.97 } });
    // Der Stand folgt dem zweiten Ausgang: gesagt, 1 XP.
    expect(versuche.at(-2)).toMatchObject({ art: "lernzielfrage", stand: "told", xp: 1 });
    expect(await stufe()).toBe("told");

    // Die Person gibt die Lösung wieder. Sie zählt weiter als gesagt, nicht als richtig ohne Hilfe.
    await antworten(u, cookie, id, { text: "Das Herz pumpt mit weniger Kraft.", sicherheit: 70 });
    versuche = await versucheLesen(u.db, personId, id);
    expect(versuche.at(-1)).toMatchObject({ art: "schleife", ergebnis: "richtig", stand: "told", xp: 1, abgeschlossen: true });
    stand = await gespraech(u, cookie, id);
    expect(stand.bewertungen.at(-1)).toMatchObject({ stand: "told", xp: 1 });
    expect(await stufe()).toBe("told");
  });

  test("Ticket 89: eine Schleifenantwort ohne neuen Punkt und ohne Falsches ist kein Fortschritt, nicht falsch", async () => {
    const { umgebung, cookie, id, themaId, personId } = await bisZurAntwort([
      "bewertung-teilweise.sse",
      "schritt-schleife-spiegeln.sse",
      "bewertung-eins-fehlt.sse",
      "schritt-schleife-eingrenzen.sse",
    ]);
    u = umgebung;

    await antworten(u, cookie, id, { text: "Die Nachlast sinkt.", sicherheit: 50 });
    // Wie im Probelauf, Turn 15: Die Person wiederholt nur, was schon stand.
    await antworten(u, cookie, id, { text: "Die Nachlast sinkt eben.", sicherheit: 50 });

    expect(anfrage(u, 7)).toContain("Bewertung der letzten Antwort: kein Fortschritt");
    expect(anfrage(u, 7)).not.toContain("Bewertung der letzten Antwort: falsch");
    expect(anfrage(u, 7)).toContain("Vorgabe: Free-Recall-Schleife.");
    // Rückmeldung und Hinweis folgen dem Abschreibtest (03-lernablauf.md, "Hinweise"): wo etwas fehlt, nie was.
    expect(anfrage(u, 7)).toContain("Abschreibtest: Rückmeldung, Hinweis und Frage sagen, wo etwas fehlt, nie was dort hingehört.");
    expect(anfrage(u, 7)).toContain('\\"kein Fortschritt\\": Die Person hat nichts Falsches gesagt');
    expect(anfrage(u, 7)).not.toContain("als Thema");
    // Ticket 530: <sitzung> trägt nur die Regeln der laufenden Vorgabe.
    expect(anfrage(u, 7)).toContain("Hinweise: Ein Hinweis nennt, was die Person schon gesagt hat");
    expect(anfrage(u, 7)).not.toContain("Lege die ganze Aufgabe vorab im Tag <aufgabe>");
    const schleife = (await versucheLesen(u.db, personId, id)).at(-2);
    expect(schleife).toMatchObject({ art: "schleife", ergebnis: "teilweise", stand: "hinted" });
    expect(schleife?.punkte.map((p) => [p.urteil, p.ursache])).toEqual([["fehlt", null]]);
    const lernziele = lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json());
    expect(lernziele.find((l) => l.kurznummer === "L1")?.stand).toBe("hinted");
    const konzepte = await konzepteLesen(u.db, personId, themaId);
    expect(konzepte.map((k) => k.fehlvorstellung)).toEqual([null, null]);
  });

  test("Ticket 89: schreibt Turny in der Schleife keinen Hinweis-Tag, fordert der Code die Antwort einmal neu an", async () => {
    const { umgebung, cookie, id, personId } = await bisZurAntwort([
      "bewertung-teilweise.sse",
      "schritt-schleife-ohne-tag.sse",
      "schritt-schleife-spiegeln.sse",
    ]);
    u = umgebung;

    const ereignisse = await antworten(u, cookie, id, { text: "Die Nachlast sinkt.", sicherheit: 50 });

    expect(u.api.anfragen).toHaveLength(7);
    expect(anfrage(u, 6)).toContain("Prüfung: Deiner Antwort fehlte der Hinweis im Tag <hinweis>.");
    // Der Stream beginnt neu, im Gespräch steht nur die zweite Antwort mit ihrem Hinweis.
    expect(ereignisse.map((e) => e.art)).toContain("neu");
    const stand = await gespraech(u, cookie, id);
    expect(JSON.stringify(stand)).not.toContain("Gegen tieferen Druck");
    expect(stand.offen).toEqual({ art: "schleife", text: "Was folgt daraus für die Arbeit des Herzens?" });
    expect((await versucheLesen(u.db, personId, id)).at(-1)?.hinweise).toEqual([
      { kategorie: "spiegeln", wortlaut: "Du hast, dass ACE-Hemmer die Nachlast senken.", nr: 1, angefordert: false },
    ]);
  });

  test("Ticket 89: fehlt der Hinweis-Tag auch im zweiten Anlauf, gilt der Text als Hinweis mit Ersatz-Kategorie", async () => {
    const { umgebung, cookie, id, personId } = await bisZurAntwort([
      "bewertung-teilweise.sse",
      "schritt-schleife-ohne-tag.sse",
      "schritt-schleife-ohne-tag.sse",
    ]);
    u = umgebung;

    await antworten(u, cookie, id, { text: "Die Nachlast sinkt.", sicherheit: 50 });

    expect(u.api.anfragen).toHaveLength(7);
    const [hinweis] = (await versucheLesen(u.db, personId, id)).at(-1)?.hinweise ?? [];
    expect(hinweis).toMatchObject({ kategorie: "spiegeln", nr: 1, angefordert: false });
    expect(hinweis?.wortlaut).toContain("Gegen tieferen Druck pumpt das Herz mit weniger Kraft");
  });

  test("Ticket 89: fragt die Frage nach einem Punkt nicht, sagt Turny das und stellt sie neu, der Punkt ist keine Lücke", async () => {
    const { umgebung, cookie, id, themaId, personId } = await bisZurAntwort([
      "bewertung-zu-eng.sse",
      "schritt-zu-eng.sse",
      "bewertung-eins-richtig.sse",
      "schritt-nach-frage.sse",
    ]);
    u = umgebung;

    await antworten(u, cookie, id, { text: "Die Nachlast sinkt.", sicherheit: 90 });
    expect(anfrage(u, 4)).toContain('\\"nicht_gefragt\\"');
    expect(anfrage(u, 5)).toContain("Punkt 2: fehlt, die Frage fragt nicht danach");
    expect(anfrage(u, 5)).toContain("Vorgabe: Frage zu eng.");
    expect(anfrage(u, 5)).toContain("Nicht gefragt:\\n1. Gegen tieferen Druck pumpt das Herz mit weniger Kraft");
    let versuche = await versucheLesen(u.db, personId, id);
    expect(versuche.at(-2)).toMatchObject({ art: "lernzielfrage", ergebnis: "richtig", abgeschlossen: false });
    expect(versuche.at(-1)).toMatchObject({ art: "schleife", hinweise: [] });
    expect(versuche.at(-1)?.punkte.map((p) => p.wortlaut)).toEqual(["Gegen tieferen Druck pumpt das Herz mit weniger Kraft"]);
    expect((await gespraech(u, cookie, id)).hinweise).toEqual([]);

    // Gefragt und richtig beantwortet: ohne Hilfe, wie bei einer Frage, die von Anfang an gepasst hätte. Ticket 84: Sie
    // zählt wie die Lernzielfrage nach der Erklärung, also ohne Hilfe sofort.
    await antworten(u, cookie, id, { text: "Das Herz pumpt mit weniger Kraft.", sicherheit: 90 });
    versuche = await versucheLesen(u.db, personId, id);
    expect(versuche.at(-1)).toMatchObject({ art: "schleife", ergebnis: "richtig", stand: "unaided_now", xp: 6, abgeschlossen: true });
    const lernziele = lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json());
    expect(lernziele.find((l) => l.kurznummer === "L1")?.stand).toBe("unaided_now");
  });

  test("Ticket 89: zu eng gilt nur für die Lernzielfrage und nie für alle Punkte, sonst ist der Punkt eine Lücke", async () => {
    const { umgebung, cookie, id, personId } = await bisZurAntwort([
      "bewertung-alle-zu-eng.sse",
      "schritt-schleife-eingrenzen.sse",
      "bewertung-eins-zu-eng.sse",
      "schritt-schleife-spiegeln.sse",
    ]);
    u = umgebung;

    // Alle Punkte als nicht gefragt hiesse, die Frage fragt nichts: Das nimmt der Code nicht an.
    await antworten(u, cookie, id, { text: "Weiss nicht", sicherheit: null });
    expect(anfrage(u, 5)).toContain("Vorgabe: Free-Recall-Schleife.");
    expect(anfrage(u, 5)).not.toContain("nicht danach");
    expect((await versucheLesen(u.db, personId, id)).at(-2)).toMatchObject({ ergebnis: "falsch", stand: "wrong" });
    // In der Schleife fragt Turny bewusst offen, dort ist eine Frage nie zu eng.
    await antworten(u, cookie, id, { text: "Keine Ahnung.", sicherheit: 10 });
    expect(anfrage(u, 7)).toContain("Vorgabe: Free-Recall-Schleife.");
    expect(anfrage(u, 7)).not.toContain("nicht danach");
  });
});

// Ticket 172: Nachfrage bei Stille (04-oberflaeche.md, "Heatmap"). Schreibt die Person 4 Minuten nichts, fragt Turny über
// das Modell kurz nach. Die Nachfrage steht im Gespräch wie jede Turny-Nachricht, die offene Frage bleibt dieselbe.
describe("Nachfrage bei Stille, Ticket 172", () => {
  test("Turny fragt über das Modell nach, die Nachfrage steht im Gespräch, die offene Frage bleibt", async () => {
    const { umgebung, cookie, id } = await bisZurAntwort(["schritt-nachfrage.sse"]);
    u = umgebung;

    const antwort = await u.anfrage(`/api/sessions/${id}/nachfrage`, { cookie, methode: "POST" });
    expect(antwort.status).toBe(200);
    expect((await alleEreignisse(antwort)).at(-1)).toMatchObject({ art: "fertig" });
    expect(anfrage(u, 4)).toContain("Vorgabe: Die Person hat seit einigen Minuten nichts geschrieben.");
    const stand = await gespraech(u, cookie, id);
    expect(stand.nachrichten.at(-1)).toMatchObject({ rolle: "turny" });
    expect(stand.nachrichten.at(-1)?.text).toContain("Bist du noch an der Frage zum ACE-Hemmer dran?");
    expect(stand.offen).toMatchObject({ art: "lernzielfrage", text: FRAGE });
  });

  test("keine Nachfrage in einer unterbrochenen oder fremden Session", async () => {
    u = await umgebungErstellen(["plan.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    const max = await personAnmelden(u, "max");

    const fremd = await u.anfrage(`/api/sessions/${id}/nachfrage`, { cookie: max, methode: "POST" });
    await u.anfrage(`/api/sessions/${id}/unterbrechen`, { cookie, methode: "POST" });
    const unterbrochen = await u.anfrage(`/api/sessions/${id}/nachfrage`, { cookie, methode: "POST" });

    expect(fremd.status).toBe(404);
    expect(unterbrochen.status).toBe(409);
    expect(u.api.anfragen).toHaveLength(1);
  });
});

// Ticket 23: Multiple Choice verlangt immer den Denkweg. Die Option prüft der Code, den Denkweg beurteilt Turny pro
// Punkt (03-lernablauf.md, "Format" und "Bewertung"). Jede Frage hat genau ein Format.
const MC_FRAGE = "Ein Patient nimmt neu einen ACE-Hemmer. Was senkt das Mittel vor allem?";
const DENKWEG = "Das Herz pumpt dann gegen weniger Druck, das ist die Nachlast.";

async function mcGestellt(danach: string[] = []) {
  const umgebung = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", "schritt-erklaerung.sse", "schritt-frage-mc.sse", ...danach]);
  const cookie = await personAnmelden(umgebung, "lena");
  const { id } = await sessionMitPlan(umgebung, cookie);
  await bisZurFrage(umgebung, cookie, id);
  return { umgebung, cookie, id };
}

describe("Multiple Choice, Ticket 23", () => {
  test("die Person sieht Frage und Optionen, nicht die richtige Option, der Versuch hält genau ein Format fest", async () => {
    const { umgebung, cookie, id } = await mcGestellt();
    u = umgebung;

    const offen = (await gespraech(u, cookie, id)).offen;
    expect(offen).toEqual({
      art: "lernzielfrage",
      text: MC_FRAGE,
      eigenschaften: ["big_picture"],
      format: "multiple_choice",
      optionen: ["Die Vorlast", "Die Nachlast", "Die Herzfrequenz"],
    });
    expect(JSON.stringify(await gespraech(u, cookie, id))).not.toContain('"richtig"');
    const [vermutung, frage] = await versucheLesen(u.db, await personVon(u, cookie), id);
    expect(vermutung?.format).toBe("free_recall");
    expect(frage).toMatchObject({ format: "multiple_choice", optionen: ["Die Vorlast", "Die Nachlast", "Die Herzfrequenz"], richtigeOption: 1 });
  });

  test("richtige Option mit Denkweg: Turny beurteilt den Denkweg und kennt die Optionen, das Ergebnis ist richtig", async () => {
    const { umgebung, cookie, id } = await mcGestellt(["bewertung-richtig.sse", "schritt-nach-frage.sse"]);
    u = umgebung;

    await antworten(u, cookie, id, { text: DENKWEG, sicherheit: 90, option: 1 });

    const [, frage] = await versucheLesen(u.db, await personVon(u, cookie), id);
    expect(frage).toMatchObject({ option: 1, antwort: DENKWEG, ergebnis: "richtig", stand: "unaided_now" });
    expect(anfrage(u, 4)).toContain("A. Die Vorlast\\nB. Die Nachlast\\nC. Die Herzfrequenz");
    expect(anfrage(u, 4)).toContain("Gewählte Option: B");
    expect(anfrage(u, 4)).toContain(`Denkweg der Person:\\n${DENKWEG}`);
    expect(anfrage(u, 5)).toContain("Gewählte Option: B, richtig");
    // Im Gespräch steht die Antwort mit dem Buchstaben der Option davor, wie im Mockup.
    const ende = await gespraech(u, cookie, id);
    expect(ende.nachrichten.filter((n) => n.rolle === "person").at(-1)?.text).toBe(`B · ${DENKWEG}`);
    expect(ende.bewertungen[0]?.option).toEqual({ optionen: ["Die Vorlast", "Die Nachlast", "Die Herzfrequenz"], richtig: 1, gewaehlt: 1 });
  });

  test("eine falsche Option ist falsch, auch mit passendem Denkweg, und Turny sucht den Fehler im Denkweg", async () => {
    const { umgebung, cookie, id } = await mcGestellt(["bewertung-richtig.sse", "schritt-schleife-eingrenzen.sse"]);
    u = umgebung;

    await antworten(u, cookie, id, { text: DENKWEG, sicherheit: 70, option: 0 });

    const [, frage] = await versucheLesen(u.db, await personVon(u, cookie), id);
    expect(frage).toMatchObject({ option: 0, ergebnis: "falsch", stand: "wrong" });
    expect(anfrage(u, 5)).toContain("Bewertung der letzten Antwort: falsch (Fehlvorstellung)");
    expect(anfrage(u, 5)).toContain("Gewählte Option: A, falsch");
    expect(anfrage(u, 5)).toContain("Vorgabe: Free-Recall-Schleife");
  });

  test("ohne Option, etwa bei Weiss nicht, ist die Antwort falsch, eine Option zu einer freien Frage lehnt der Server ab", async () => {
    const { umgebung, cookie, id } = await mcGestellt(["bewertung-richtig.sse", "schritt-schleife-eingrenzen.sse"]);
    u = umgebung;
    const zuGross = await u.anfrage(`/api/sessions/${id}/turny`, { cookie, body: { text: DENKWEG, sicherheit: 90, option: 3 } });
    expect(zuGross.status).toBe(400);

    await antworten(u, cookie, id, { text: "Weiss nicht", sicherheit: null });

    const [, frage] = await versucheLesen(u.db, await personVon(u, cookie), id);
    expect(frage).toMatchObject({ option: null, ergebnis: "falsch" });
    expect(anfrage(u, 5)).toContain("Gewählte Option: keine");
    // Die Schleife fragt frei nach den offenen Punkten.
    expect((await gespraech(u, cookie, id)).offen?.format).toBeUndefined();
    const freie = await u.anfrage(`/api/sessions/${id}/turny`, { cookie, body: { text: DENKWEG, sicherheit: 90, option: 1 } });
    expect(freie.status).toBe(400);
  });

  // Ticket 122: Multiple Choice verlangt immer eine Option (03-lernablauf.md, "Format"). Nur "Weiss nicht" geht ohne.
  test("eine Antwort mit Sicherheit, aber ohne Option weist der Server ab, statt sie als falsch zu werten", async () => {
    const { umgebung, cookie, id } = await mcGestellt();
    u = umgebung;
    const vorher = await gespraech(u, cookie, id);

    for (const body of [{ text: DENKWEG, sicherheit: 90 }, { text: DENKWEG, sicherheit: 90, option: null }]) {
      const ohne = await u.anfrage(`/api/sessions/${id}/turny`, { cookie, body });
      expect(ohne.status).toBe(400);
    }

    const [, frage] = await versucheLesen(u.db, await personVon(u, cookie), id);
    expect(frage).toMatchObject({ format: "multiple_choice", option: null, antwort: null, ergebnis: null });
    expect(await gespraech(u, cookie, id)).toEqual(vorher);
  });
});

// Ticket 23: Die Person überspringt eine Frage mit Gründen (03-lernablauf.md, "Überspringen"). Sie zählt nicht als
// Versuch. Der Code speichert die Gründe und gibt sie Turny für die nächsten Fragen mit.
describe("Überspringen, Ticket 23", () => {
  async function ueberspringen(umgebung: Umgebung, cookie: string, id: string, body: unknown) {
    return umgebung.anfrage(`/api/sessions/${id}/ueberspringen`, { cookie, body });
  }

  test("die Gründe sind gespeichert und stehen im nächsten Auftrag an Turny, die Frage zählt nicht als Versuch", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", "schritt-erklaerung.sse", "schritt-frage.sse", "schritt-frage.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await bisZurFrage(u, cookie, id);

    const antwort = await ueberspringen(u, cookie, id, { gruende: ["unklar", "kann_ich_schon"], anderer: "Zu viele Begriffe" });
    expect(antwort.status).toBe(200);
    expect((await alleEreignisse(antwort)).at(-1)?.art).toBe("fertig");

    const person = await personVon(u, cookie);
    expect(await ueberspringenLesen(u, person, id)).toEqual([
      expect.objectContaining({ art: "lernzielfrage", gruende: ["unklar", "kann_ich_schon"], anderer: "Zu viele Begriffe" }),
    ]);
    expect(anfrage(u, 4)).toContain("Übersprungen. Gründe: Frage ist unklar, Kann ich schon. Anderer Grund: Zu viele Begriffe");
    // Ohne Vermerk "zu schwer" fragt Turny das Lernziel neu, die übersprungene Frage hat kein Ergebnis.
    expect(sitzungVon(u, 4)).toContain("Vorgabe: Stelle eine Lernzielfrage zu L1");
    const [, uebersprungen, neu] = await versucheLesen(u.db, person, id);
    expect(uebersprungen).toMatchObject({ art: "lernzielfrage", uebersprungen: true, ergebnis: null });
    expect(neu).toMatchObject({ art: "lernzielfrage", uebersprungen: false, beantwortet: false });
    const ende = await gespraech(u, cookie, id);
    expect(ende.nachrichten.filter((n) => n.rolle === "person").at(-1)).toMatchObject({
      text: "Frage übersprungen · Grund: Frage ist unklar, Kann ich schon, „Zu viele Begriffe“",
      uebersprungen: true,
    });
    // Nur die Zeile zum Überspringen trägt die Marke, die Oberfläche zeigt sie wie eine Systemzeile im Mockup.
    expect(ende.nachrichten.filter((n) => n.uebersprungen)).toHaveLength(1);
    expect(ende.offen?.art).toBe("lernzielfrage");
  });

  test("Ticket 84: nach Kann ich schon zählt die neue Lernzielfrage als späterer Abruf, ohne Hilfe später", async () => {
    u = await umgebungErstellen([
      "plan.sse",
      "schritt-vermutung.sse",
      "schritt-erklaerung.sse",
      "schritt-frage.sse",
      "schritt-frage.sse",
      "bewertung-richtig.sse",
      "schritt-nach-frage.sse",
    ]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await bisZurFrage(u, cookie, id);
    await alleEreignisse(await ueberspringen(u, cookie, id, { gruende: ["kann_ich_schon"] }));

    await antworten(u, cookie, id, { text: "Die Nachlast sinkt, das Herz pumpt gegen weniger Druck mit weniger Kraft.", sicherheit: 90 });

    const neu = (await versucheLesen(u.db, await personVon(u, cookie), id)).at(-1);
    expect(neu).toMatchObject({ art: "lernzielfrage", ergebnis: "richtig", stand: "unaided", xp: 10 });
  });

  test("bei zu schwer geht Turny einen Denkschritt zurück zur Vermutung", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", "schritt-erklaerung.sse", "schritt-frage.sse", "schritt-vermutung.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await bisZurFrage(u, cookie, id);

    const antwort = await ueberspringen(u, cookie, id, { gruende: ["zu_schwer"] });
    expect(antwort.status).toBe(200);
    await alleEreignisse(antwort);

    expect(sitzungVon(u, 4)).toContain("Vorgabe: Bitte um eine Vermutung");
    expect(anfrage(u, 4)).toContain("Übersprungen. Gründe: Gerade zu schwer");
  });

  test("ohne Grund lehnt der Server das Überspringen ab", async () => {
    u = await umgebungErstellen(["plan.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);

    expect((await ueberspringen(u, cookie, id, { gruende: [] })).status).toBe(400);
    expect((await ueberspringen(u, cookie, id, { gruende: ["gibt_es_nicht"] })).status).toBe(400);
  });
});

// 03-lernablauf.md, "Ablauf einer Session", Nr. 1: Schritte mit Lernzielen, die als Fehlvorstellung gelten, kommen
// im nächsten Plan zuerst. Turny ordnet den Kreislauf (L1) zuletzt, die Fehlvorstellung hängt an L1.
describe("Plan nach einer Fehlvorstellung", () => {
  test("der Schritt mit dem Lernziel der Fehlvorstellung rückt im nächsten Plan des Themas nach vorn", async () => {
    u = await umgebungErstellen([
      "plan.sse",
      "schritt-vermutung.sse",
      "schritt-erklaerung.sse",
      "schritt-frage.sse",
      "bewertung-falsch.sse",
      "schritt-schleife-widerspruch.sse",
      "plan-fehlvorstellung.sse",
    ]);
    const cookie = await personAnmelden(u, "lena");
    const { id, themaId, dokumentIds } = await sessionMitPlan(u, cookie);
    await bisZurFrage(u, cookie, id);
    await antworten(u, cookie, id, { text: "ACE-Hemmer erhöhen die Nachlast.", sicherheit: 70 });
    expect((await konzepteLesen(u.db, await personVon(u, cookie), themaId)).some((k) => k.fehlvorstellung !== null)).toBe(true);

    const lernziele = lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json());
    const gestartet = await u.anfrage("/api/sessions", {
      cookie,
      body: { themaId, dokumentIds, lernzielIds: lernziele.filter((l) => l.kurznummer !== "L3").map((l) => l.id) },
    });
    const zweite = sessionSchema.parse(await gestartet.json());
    const geplant = await u.anfrage(`/api/sessions/${zweite.id}/plan`, { cookie, methode: "POST" });

    expect(geplant.status).toBe(201);
    const { plan } = sessionSchema.parse(await geplant.json());
    expect(plan?.map((s) => [s.nr, s.name, s.status, s.voraussetzungen])).toEqual([
      [1, "Der Kreislauf", "laeuft", []],
      [2, "Vorlast und Nachlast", "offen", []],
      // Ticket 299: Die Voraussetzungen folgen den Pfeilen des Themas, L2 baut auf L1 und L4 auf.
      [3, "Wie ACE-Hemmer wirken", "offen", [1, 2]],
    ]);
  });
});

async function personVon(umgebung: Umgebung, cookie: string): Promise<string> {
  const sitzung = await umgebung.auth.api.getSession({ headers: new Headers({ cookie }) });
  if (!sitzung) throw new Error("Keine Sitzung");
  return sitzung.user.id;
}

describe("Eingaben neben der Lernzielfrage (Ticket 19)", () => {
  const PAUSE = "Ich brauch kurz eine Pause.";

  // Ticket 121: Eine Nebenfrage öffnet das Feld der Nebenfrage, siehe entscheider.test.ts. Hier steht ein Gruss an ihrer
  // Stelle.
  test("bei Pause antwortet der Code ohne Turny, auf einen Gruss Turny ohne Bewertung, danach wird die Antwort bewertet", async () => {
    const GRUSS = "Hallo Turny!";
    const tabelle: Record<string, Partial<Einordnung>> = {
      [PAUSE]: { weiterleitung: "pause", lernhandlung: "kein_lernanliegen", art: "organisatorisches" },
      [GRUSS]: { weiterleitung: "sonstiges", lernhandlung: "kein_lernanliegen", art: "gruss" },
    };
    u = await umgebungErstellen(
      [
        "plan.sse",
        "schritt-vermutung.sse",
        "schritt-erklaerung.sse",
        "schritt-frage.sse",
        "schritt-nebenfrage.sse",
        "bewertung-richtig.sse",
        "schritt-nach-frage.sse",
      ],
      undefined,
      { entscheider: () => ({ einordnen: (e) => Promise.resolve({ ...ANTWORT_MIT_BEGRUENDUNG, ...(tabelle[e.text] ?? {}) }) }) },
    );
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await bisZurFrage(u, cookie, id);
    const vorher = await gespraech(u, cookie, id);
    expect(vorher.offen?.art).toBe("lernzielfrage");

    const pause = await antworten(u, cookie, id, { text: PAUSE, sicherheit: null });

    expect(u.api.anfragen).toHaveLength(4);
    const [fertig] = pause;
    expect(pause).toHaveLength(1);
    expect(fertig?.art === "fertig" && fertig.nachricht.text).toBe(
      `Mach ruhig Pause. Deine Frage wartet hier, bis du zurück bist.\n\n<frage>${vorher.offen?.text ?? ""}</frage>`,
    );
    expect((await gespraech(u, cookie, id)).offen).toEqual(vorher.offen);

    await antworten(u, cookie, id, { text: GRUSS, sicherheit: null });

    // Der Gruss geht ohne Bewertung an Turny.
    expect(anfrage(u, 4)).toContain("Vorgabe: Eingabe neben der Frage: etwas anderes als eine Frage zum Stoff.");
    expect(anfrage(u, 4)).not.toContain(`Frage:\\n${FRAGE}`);
    const nachNebenfrage = await gespraech(u, cookie, id);
    expect(nachNebenfrage.offen).toEqual(vorher.offen);
    expect(nachNebenfrage.bewertungen).toEqual([]);

    await antworten(u, cookie, id, { text: RICHTIG, sicherheit: 90 });

    // Bewertet wird erst die Antwort, und die Karte steht unter ihr.
    expect(anfrage(u, 5)).toContain(`Frage:\\n${FRAGE}`);
    const danach = await gespraech(u, cookie, id);
    const antwort = danach.nachrichten.find((n) => n.text === RICHTIG);
    expect(danach.bewertungen.map((b) => b.nachrichtId)).toEqual([antwort?.id]);
  });
});

describe("Nebenfrage über „Turny fragen“ (Ticket 120)", () => {
  const NEBENFRAGE = "Was ist eigentlich die Nachlast?";
  const RUECKFRAGE = "Was denkst du selbst: Gegen was pumpt das Herz an?";
  const GEDANKE = "Irgendwas mit Druck?";

  const ohneId = (g: Gespraech) => g.nebenfragen?.map(({ frage, rueckfrage, gedanke, antwort }) => ({ frage, rueckfrage, gedanke, antwort }));

  async function nebenfragen(umgebung: Umgebung, cookie: string, id: string, text: string) {
    const antwort = await umgebung.anfrage(`/api/sessions/${id}/nebenfragen`, { cookie, body: { text } });
    expect(antwort.status).toBe(200);
    return alleEreignisse(antwort);
  }

  test("Turny fragt einmal zurück, dann antwortet er ausserhalb des Hauptchats, ohne Bewertung, die Frage bleibt offen", async () => {
    u = await umgebungErstellen([
      "plan.sse",
      "schritt-vermutung.sse",
      "schritt-erklaerung.sse",
      "schritt-frage.sse",
      "nebenfrage-rueckfrage.sse",
      "nebenfrage-antwort.sse",
    ]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await bisZurFrage(u, cookie, id);
    const vorher = await gespraech(u, cookie, id);
    expect(vorher.offen?.art).toBe("lernzielfrage");
    expect(vorher.nebenfragen).toEqual([]);

    const rueck = await nebenfragen(u, cookie, id, NEBENFRAGE);

    expect(rueck.at(-1)).toMatchObject({ art: "fertig", nachricht: { rolle: "turny", text: RUECKFRAGE } });
    expect(anfrage(u, 4)).toContain("Vorgabe: Nebenfrage. Frag zurück.");
    expect(anfrage(u, 4)).toContain(NEBENFRAGE);
    const nachRueckfrage = await gespraech(u, cookie, id);
    expect(nachRueckfrage.nachrichten).toEqual(vorher.nachrichten);
    expect(nachRueckfrage.offen).toEqual(vorher.offen);
    expect(ohneId(nachRueckfrage)).toEqual([
      { frage: NEBENFRAGE, rueckfrage: RUECKFRAGE, gedanke: null, antwort: null },
    ]);

    const antwort = await nebenfragen(u, cookie, id, GEDANKE);

    // Die Antwort kommt ohne Bewertung: genau ein Aufruf, und er sieht Frage, Rückfrage und Gedanke.
    expect(u.api.anfragen).toHaveLength(6);
    expect(anfrage(u, 5)).toContain("Vorgabe: Nebenfrage. Antworte.");
    for (const text of [NEBENFRAGE, RUECKFRAGE, GEDANKE]) expect(anfrage(u, 5)).toContain(text);
    expect(antwort.at(-1)).toMatchObject({ art: "fertig" });
    const danach = await gespraech(u, cookie, id);
    expect(danach.nachrichten).toEqual(vorher.nachrichten);
    expect(danach.offen).toEqual(vorher.offen);
    expect(danach.bewertungen).toEqual([]);
    expect(ohneId(danach)).toEqual([
      {
        frage: NEBENFRAGE,
        rueckfrage: RUECKFRAGE,
        gedanke: GEDANKE,
        antwort: "Ja, mit dem Druck liegst du richtig: Die Nachlast ist der Druck, gegen den das Herz pumpt. [D1 S. 1]",
      },
    ]);
  });
});

describe("Nebenfrage ohne Antwort auf Turnys Rückfrage (Ticket 475)", () => {
  test("schreibt die Person im Lerngespräch weiter, beginnt die nächste Eingabe eine neue Nebenfrage", async () => {
    const umgebung = await umgebungErstellen([
      "plan.sse",
      "schritt-vermutung.sse",
      "schritt-erklaerung.sse",
      "schritt-frage.sse",
      "nebenfrage-rueckfrage.sse",
      "bewertung-richtig.sse",
      "schritt-nach-frage.sse",
      "nebenfrage-rueckfrage.sse",
    ]);
    u = umgebung;
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await bisZurFrage(u, cookie, id);
    const fragen = async (text: string) => {
      const antwort = await umgebung.anfrage(`/api/sessions/${id}/nebenfragen`, { cookie, body: { text } });
      expect(antwort.status).toBe(200);
      await alleEreignisse(antwort);
    };

    await fragen("Was ist die Nachlast?");
    await antworten(u, cookie, id, { text: RICHTIG, sicherheit: 90 });
    await fragen("Und was ist die Vorlast?");

    const { nebenfragen } = await gespraech(u, cookie, id);
    expect(nebenfragen?.map((n) => [n.frage, n.gedanke])).toEqual([
      ["Was ist die Nachlast?", null],
      ["Und was ist die Vorlast?", null],
    ]);
  });
});

describe("Abbrechen (Ticket 379)", () => {
  /** Hält Turnys Antwort nach dem ersten Textstück an, liest bis dorthin und bricht dann ab, wie die Person mit dem Viereck. */
  async function abbrechenNachErstemStueck(umgebung: Umgebung, cookie: string, pfad: string, body: unknown) {
    const abbruch = new AbortController();
    const antwort = await umgebung.anfrage(pfad, { cookie, body, signal: abbruch.signal });
    expect(antwort.status).toBe(200);
    const gesehen: TurnyEreignis[] = [];
    for await (const e of turnyEreignisse(antwort)) {
      gesehen.push(e);
      if (e.art === "stueck") break;
    }
    abbruch.abort();
    return gesehen;
  }

  async function warten<T>(lesen: () => Promise<T>, bis: (wert: T) => boolean): Promise<T> {
    for (let i = 0; i < 100; i++) {
      const wert = await lesen();
      if (bis(wert)) return wert;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error("Zustand nicht erreicht");
  }

  test("in der Nebenfrage: Das Modell wird abgebrochen, Turnys Text bis hierher und die Frage bleiben stehen", async () => {
    u = await umgebungErstellen([
      "plan.sse",
      "schritt-vermutung.sse",
      "schritt-erklaerung.sse",
      "schritt-frage.sse",
      { datei: "nebenfrage-lang.sse", halt: { nachEreignissen: 3, weiter: new Promise(() => {}) } },
    ]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await bisZurFrage(u, cookie, id);

    const gesehen = await abbrechenNachErstemStueck(u, cookie, `/api/sessions/${id}/nebenfragen`, { text: "Was ist eigentlich die Nachlast?" });

    expect(gesehen.at(-1)).toEqual({ art: "stueck", text: "Die Nachlast ist" });
    const danach = await warten(
      () => gespraech(u as Umgebung, cookie, id),
      (g) => g.nebenfragen?.[0]?.rueckfrage != null,
    );
    expect(danach.nebenfragen?.map(({ frage, rueckfrage }) => ({ frage, rueckfrage }))).toEqual([
      { frage: "Was ist eigentlich die Nachlast?", rueckfrage: "Die Nachlast ist" },
    ]);
    expect(u.api.signale.at(-1)?.aborted).toBe(true);
  });

  const HALTEN = { nachEreignissen: 3, weiter: new Promise<never>(() => {}) };
  const FRAGEN = ["plan.sse", "schritt-vermutung.sse", "schritt-erklaerung.sse", "schritt-frage.sse"];

  test("im Lerngespräch: Die Nachricht der Person und Turnys Text bis hierher bleiben, auch nach dem Neuladen", async () => {
    u = await umgebungErstellen([...FRAGEN, "bewertung-richtig.sse", { datei: "nebenfrage-lang.sse", halt: HALTEN }]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await bisZurFrage(u, cookie, id);

    await abbrechenNachErstemStueck(u, cookie, `/api/sessions/${id}/turny`, { text: "Weniger Nachlast.", sicherheit: 70 });

    const danach = await warten(
      () => gespraech(u as Umgebung, cookie, id),
      (g) => g.nachrichten.some((n) => n.text.includes("Die Nachlast ist")),
    );
    expect(danach.nachrichten.slice(-2).map(({ rolle, text }) => ({ rolle, text }))).toEqual([
      { rolle: "person", text: "Weniger Nachlast." },
      { rolle: "turny", text: "Die Nachlast ist" },
    ]);
    expect(u.api.signale.at(-1)?.aborted).toBe(true);
  });

  test("bricht die Person Turnys Bewertung ab, entsteht für diesen Versuch keine Bewertung und Turny antwortet nicht", async () => {
    u = await umgebungErstellen([...FRAGEN, { datei: "bewertung-richtig.sse", halt: { nachEreignissen: 2, weiter: new Promise<never>(() => {}) } }]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await bisZurFrage(u, cookie, id);

    const abbruch = new AbortController();
    const antwort = await u.anfrage(`/api/sessions/${id}/turny`, { cookie, body: { text: "Weniger Nachlast.", sicherheit: 70 }, signal: abbruch.signal });
    await warten(
      () => Promise.resolve((u as Umgebung).api.anfragen.length),
      (n) => n === 5,
    );
    abbruch.abort();
    await antwort.body?.cancel();

    await warten(
      () => Promise.resolve((u as Umgebung).api.signale.at(-1)?.aborted),
      (aborted) => aborted === true,
    );
    await new Promise((r) => setTimeout(r, 200));
    const danach = await gespraech(u, cookie, id);
    expect(danach.bewertungen).toEqual([]);
    expect(danach.nachrichten.at(-1)).toMatchObject({ rolle: "person", text: "Weniger Nachlast." });
    expect(u.api.anfragen).toHaveLength(5);
  });
});

describe("Zitate (Ticket 263)", () => {
  const AUS_PDF: Zitat = { text: "ACE-Hemmer\nsenken die Nachlast.", quelle: { art: "dokument", name: "skript.pdf", seite: 3 } };
  const AUS_NOTIZ: Zitat = { text: "Druck im Gefäss", quelle: { art: "notiz", name: "Kreislauf" } };

  test("Turny liest das Zitat mit seiner Quelle vor der Nachricht, im Gespräch steht es bei ihr", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", "schritt-erklaerung.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await antworten(u, cookie, id, { text: "Weiss nicht", sicherheit: null });

    await antworten(u, cookie, id, { text: "Darum weniger Druck?", sicherheit: 30, zitate: [AUS_PDF] });

    expect(anfrage(u, 2)).toContain(
      'Die Person zitiert aus dem Dokument \\"skript.pdf\\", Seite 3:\\n> ACE-Hemmer\\n> senken die Nachlast.\\n\\nDazu schreibt die Person:\\nDarum weniger Druck?',
    );
    const { nachrichten } = await gespraech(u, cookie, id);
    expect(nachrichten.find((n) => n.text === "Darum weniger Druck?")?.zitate).toEqual([AUS_PDF]);
    expect(nachrichten.filter((n) => n.rolle === "turny").every((n) => n.zitate === undefined)).toBe(true);
  });

  test("in der Nebenfrage bleiben die Zitate bei der Frage und beim Gedanken, mit denen sie kamen", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", "schritt-erklaerung.sse", "schritt-frage.sse", "nebenfrage-rueckfrage.sse", "nebenfrage-antwort.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await bisZurFrage(u, cookie, id);
    for (const [text, zitat] of [["Was heisst das?", AUS_PDF], ["Etwas mit Druck?", AUS_NOTIZ]] as const) {
      const antwort = await u.anfrage(`/api/sessions/${id}/nebenfragen`, { cookie, body: { text, zitate: [zitat] } });
      expect(antwort.status).toBe(200);
      await alleEreignisse(antwort);
    }

    expect(anfrage(u, 5)).toContain('Die Person zitiert aus der Notiz \\"Kreislauf\\":\\n> Druck im Gefäss');
    expect((await gespraech(u, cookie, id)).nebenfragen).toMatchObject([{ zitate: [AUS_PDF], gedankeZitate: [AUS_NOTIZ] }]);
  });
});

describe("Diagramm über „Visualisieren als …“ (Ticket 120)", () => {
  test("Turny zeichnet die gewählte Art als SVG im Hauptchat, ohne Entscheider und Bewertung, die Frage bleibt offen", async () => {
    u = await umgebungErstellen(
      ["plan.sse", "schritt-vermutung.sse", "schritt-erklaerung.sse", "schritt-frage.sse", "schritt-diagramm.sse"],
      undefined,
      {
        entscheider: () => ({
          einordnen: (e) =>
            e.text.startsWith("Visualisiere") ? Promise.reject(new Error("Der Entscheider sieht die Bitte nicht")) : Promise.resolve(ANTWORT_MIT_BEGRUENDUNG),
        }),
      },
    );
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await bisZurFrage(u, cookie, id);
    const vorher = await gespraech(u, cookie, id);

    const antwort = await u.anfrage(`/api/sessions/${id}/diagramm`, { cookie, body: { art: "ablauf", worueber: "", machart: "hochwertig" } });

    expect(antwort.status).toBe(200);
    const ereignisse = await alleEreignisse(antwort);
    expect(ereignisse.at(-1)).toMatchObject({ art: "fertig" });
    expect(anfrage(u, 4)).toContain("Vorgabe: Eingabe neben der Frage: die Bitte um ein Diagramm der Art Ablauf (");
    const danach = await gespraech(u, cookie, id);
    const neu = danach.nachrichten.slice(vorher.nachrichten.length);
    expect(neu.map((n) => n.rolle)).toEqual(["person", "turny"]);
    expect(neu[0]?.text).toBe("Visualisiere als Ablauf: Der Kreislauf");
    // Ticket 602: Gespeichert ist nur das bereinigte SVG. Turny liest es später als kurze Beschreibung.
    expect(neu[1]?.text).toContain("```svg\n<svg");
    expect(neu[1]?.text).toContain("Nachlast sinkt");
    expect(neu[1]?.text).not.toMatch(/script|onload/);
    expect(danach.offen).toEqual(vorher.offen);
    expect(danach.bewertungen).toEqual([]);
  });

  // Ticket 374: Im Feld der Nebenfrage erklärt Turny als Diagramm. Das Diagramm steht in der Karte der Nebenfrage,
  // ohne Rückfrage, und das Gespräch bleibt unverändert.
  test("in der Nebenfrage zeichnet Turny das Diagramm ohne Rückfrage, der Hauptchat bleibt unverändert", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", "schritt-erklaerung.sse", "schritt-frage.sse", "schritt-diagramm.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await bisZurFrage(u, cookie, id);
    const vorher = await gespraech(u, cookie, id);

    const antwort = await u.anfrage(`/api/sessions/${id}/nebenfragen`, {
      cookie,
      body: { text: "Visualisiere als Ablauf: Der Kreislauf", diagramm: { art: "ablauf", worueber: "", machart: "hochwertig" } },
    });

    expect(antwort.status).toBe(200);
    expect((await alleEreignisse(antwort)).at(-1)).toMatchObject({ art: "fertig" });
    expect(anfrage(u, 4)).toContain("die Bitte um ein Diagramm der Art Ablauf (");
    const danach = await gespraech(u, cookie, id);
    expect(danach.nachrichten).toEqual(vorher.nachrichten);
    expect(danach.offen).toEqual(vorher.offen);
    expect(danach.nebenfragen).toMatchObject([{ frage: "Visualisiere als Ablauf: Der Kreislauf", rueckfrage: null, gedanke: null }]);
    expect(danach.nebenfragen?.[0]?.antwort).toMatch(/^```svg\n<svg(?!.*(script|onload))/);
  });

  // Ticket 556: "Automatisch" überlässt Turny die Art, das Überblicksdiagramm zeigt ohne "Worüber?" die ganze Session.
  // Ticket 602: Die Anleitung zum Zeichnen passt zur Art, bei "Eigene Art" gelten die Worte der Person.
  test.each([
    ["automatisch", "", "Visualisiere: Der Kreislauf", "die Bitte um ein Diagramm, über Der Kreislauf.", "Mengenfluss"],
    ["ueberblick", "", "Visualisiere als Überblicksdiagramm: die ganze Session", ", über die ganze Session.", "Karte über mehrere Teilgebiete"],
    ["eigene", "Venn-Diagramm", "Visualisiere als Venn-Diagramm: Der Kreislauf", "die Bitte um ein Diagramm in der Form „Venn-Diagramm“, über Der Kreislauf.", "die die Bitte nennt"],
  ] as const)("die Wahl %s", async (art, form, bitte, vorgabe, anleitung) => {
    u = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", "schritt-erklaerung.sse", "schritt-frage.sse", "schritt-diagramm.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await bisZurFrage(u, cookie, id);

    await alleEreignisse(await u.anfrage(`/api/sessions/${id}/diagramm`, { cookie, body: { art, worueber: "", form, machart: "hochwertig" } }));

    expect(anfrage(u, 4)).toContain(vorgabe);
    expect(anfrage(u, 4)).toContain(anleitung);
    expect((await gespraech(u, cookie, id)).nachrichten.at(-2)?.text).toBe(bitte);
  });

  // Ticket 602: Ohne lesbares SVG zeichnet Turny einmal neu. Misslingt es wieder, kommt eine Meldung, nie der rohe Text.
  test("fehlt das SVG, zeichnet Turny neu; fehlt es wieder, meldet es der Server und speichert keine Antwort", async () => {
    const OHNE = "schritt-diagramm-ohne-svg.sse";
    u = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", "schritt-erklaerung.sse", "schritt-frage.sse", OHNE, "schritt-diagramm.sse", OHNE, OHNE]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await bisZurFrage(u, cookie, id);
    const zeichnen = async () => alleEreignisse(await (u as Umgebung).anfrage(`/api/sessions/${id}/diagramm`, { cookie, body: { art: "zeit", worueber: "", machart: "hochwertig" } }));

    expect((await zeichnen()).at(-1)).toMatchObject({ art: "fertig" });
    expect(anfrage(u, 5)).toContain("Es fehlt der Codeblock");
    expect((await zeichnen()).at(-1)).toMatchObject({ art: "fehler", code: "diagramm_unbrauchbar" });

    expect(anfrage(u, 6)).toContain("(Gezeigtes Diagramm „Nachlast und Herzarbeit: Weniger Druck, weniger Arbeit.“)");
    expect(anfrage(u, 6)).not.toContain("Nachlast sinkt<");
    expect((await gespraech(u, cookie, id)).nachrichten.at(-1)).toMatchObject({ rolle: "person" });
  });

  // Ticket 604: Ohne Angabe gilt "schnell". Zeichnet Pele den Mermaid-Text nicht, nennt der zweite Anlauf den Grund.
  test.each(["diagramm", "nebenfragen"])("Machart „Schnell“ über /%s: Turny schreibt Mermaid, einen kaputten Text schreibt er neu", async (weg) => {
    u = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", "schritt-erklaerung.sse", "schritt-frage.sse", "schritt-diagramm-kaputt.sse", "schritt-diagramm-mermaid.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await bisZurFrage(u, cookie, id);
    const wunsch = { art: "ueberblick", worueber: "" };

    const antwort = await u.anfrage(`/api/sessions/${id}/${weg}`, { cookie, body: weg === "diagramm" ? wunsch : { text: "Diagramm", diagramm: wunsch } });

    expect((await alleEreignisse(antwort)).at(-1)).toMatchObject({ art: "fertig", nachricht: { text: expect.stringContaining("```mermaid\nflowchart TD") as string } });
    expect(anfrage(u, 4)).toContain("je Teilgebiet ein Knoten");
    expect(anfrage(u, 5)).toContain("mit einem einfacheren Diagramm als gültigem Mermaid.");
  });

  // Ticket 556: Die Zeichnung kommt geprüft zurück, das Gespräch bleibt, wie es war.
  test("Machart „Nachbearbeitbar“: Eine Zeichnung mit einem Pfeil ins Leere fordert der Server neu an, das Gespräch bleibt unverändert", async () => {
    u = await umgebungErstellen(["plan.sse", "zeichnung-pfeil-ins-leere.sse", "zeichnung.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    const vorher = await gespraech(u, cookie, id);

    const antwort = await u.anfrage(`/api/sessions/${id}/zeichnung`, { cookie, body: { art: "ueberblick", worueber: "Nachlast" } });

    expect(antwort.status).toBe(200);
    expect(await antwort.json()).toMatchObject({ titel: "Nachlast und Herzarbeit", pfeile: [{ von: "nachlast", nach: "arbeit" }] });
    expect(anfrage(u, 1)).toContain("Vorgabe: Zeichnung zum Nachbearbeiten, über Nachlast.");
    expect((await gespraech(u, cookie, id)).nachrichten).toEqual(vorher.nachrichten);
  });

  test("eine unbekannte Art lehnt der Server ab", async () => {
    u = await umgebungErstellen(["plan.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);

    const antwort = await u.anfrage(`/api/sessions/${id}/diagramm`, { cookie, body: { art: "torte", worueber: "" } });

    expect(antwort.status).toBe(400);
  });
});

describe("Skizze als Antwort, Ticket 24", () => {
  /** Ein PNG, dessen Bytes in der Anfrage an die API nur als Bild der Skizze vorkommen. */
  const BILD = pngBauen(30, 12);
  const BILD_BASE64 = Buffer.from(BILD).toString("base64");

  test("Turny bekommt das PNG mit der Antwort, auch in jedem späteren Turn, und das Gespräch nennt die Skizze", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", "schritt-erklaerung.sse", "schritt-frage.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await antworten(u, cookie, id, { text: "Weiss nicht", sicherheit: null });
    const skizzeId = await skizzeAnlegen(u, cookie, BILD);

    await antworten(u, cookie, id, { text: "Skizze", sicherheit: 30, skizzeId });
    await antworten(u, cookie, id, { text: "Das Herz pumpt gegen weniger Druck.", sicherheit: 70 });

    expect(anfrage(u, 1)).not.toContain(BILD_BASE64);
    expect(anfrage(u, 2)).toContain(BILD_BASE64);
    expect(anfrage(u, 3)).toContain(BILD_BASE64);
    const eigene = (await gespraech(u, cookie, id)).nachrichten.filter((n) => n.rolle === "person");
    expect(eigene.map((n) => [n.text, n.skizzeId ?? null])).toEqual([
      ["Weiss nicht", null],
      ["Skizze", skizzeId],
      ["Das Herz pumpt gegen weniger Druck.", null],
    ]);
  });

  test("auf eine Lernzielfrage geht die Skizze auch an die Bewertung und steht am Versuch", async () => {
    u = await umgebungErstellen([
      "plan.sse",
      "schritt-vermutung.sse",
      "schritt-erklaerung.sse",
      "schritt-frage.sse",
      "bewertung-richtig.sse",
      "schritt-nach-frage.sse",
    ]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await bisZurFrage(u, cookie, id);
    const skizzeId = await skizzeAnlegen(u, cookie, BILD);

    await antworten(u, cookie, id, { text: "Weniger Nachlast, siehe Skizze.", sicherheit: 70, skizzeId });

    expect(anfrage(u, 4)).toContain(BILD_BASE64);
    expect(anfrage(u, 4)).toContain("Antwort der Person:\\nWeniger Nachlast, siehe Skizze.");
    expect(anfrage(u, 5)).toContain(BILD_BASE64);
    const [, frage] = await versucheLesen(u.db, await personVon(u, cookie), id);
    expect(frage).toMatchObject({ antwort: "Weniger Nachlast, siehe Skizze.", skizzeId, ergebnis: "richtig" });
  });

  test("eine Skizze ist immer eine Antwort: Sie geht nicht an den Entscheider, eine fremde lehnt der Server ab", async () => {
    const eingeordnet: string[] = [];
    u = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", "schritt-erklaerung.sse"], undefined, {
      entscheider: () => ({
        einordnen: (e) => {
          eingeordnet.push(e.text);
          return Promise.resolve(ANTWORT_MIT_BEGRUENDUNG);
        },
      }),
    });
    const cookie = await personAnmelden(u, "lena");
    const fremd = await skizzeAnlegen(u, await personAnmelden(u, "tom"), BILD);
    const { id } = await sessionMitPlan(u, cookie);
    await antworten(u, cookie, id, { text: "Weiss nicht", sicherheit: null });

    const abgelehnt = await u.anfrage(`/api/sessions/${id}/turny`, { cookie, body: { text: "Skizze", sicherheit: 30, skizzeId: fremd } });
    await antworten(u, cookie, id, { text: "Skizze", sicherheit: 30, skizzeId: await skizzeAnlegen(u, cookie, BILD) });

    expect(abgelehnt.status).toBe(400);
    expect(eingeordnet).toEqual(["Weiss nicht"]);
    expect(u.api.anfragen).toHaveLength(3);
  });

  // Ticket 131: Die Skizze einer Antwort ändert sich nie. Row-Level Security hält das auch dann, wenn sie aus einem
  // Fehler unter Skizzen stünde.
  test("die Skizze einer Antwort überschreibt niemand, auch wenn sie unter Skizzen stünde", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", "schritt-erklaerung.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    const skizzeId = await skizzeAnlegen(u, cookie, BILD);
    await antworten(u, cookie, id, { text: "Skizze", sicherheit: 30, skizzeId });
    await u.alsVerwaltung(`UPDATE skizze SET unter_skizzen = true WHERE id = '${skizzeId}'`);

    const geaendert = await u.anfrage(`/api/skizzen/${skizzeId}`, {
      cookie,
      methode: "PUT",
      body: skizzeFormular({ elements: [], files: {} }, pngBauen(9, 9), "anders"),
    });

    expect(geaendert.status).toBe(404);
    expect(new Uint8Array(await (await u.anfrage(`/api/skizzen/${skizzeId}/bild`, { cookie })).arrayBuffer())).toEqual(BILD);
  });

  // Ticket 131, Regel des Nutzers: Als Antwort zeichnet die Person selbst. Eine Skizze aus einer Notiz zählt nicht, und
  // eine schon geschickte zählt nicht noch einmal.
  test("als Antwort zählt nur eine neu gezeichnete Skizze, nicht eine aus einer Notiz und keine schon geschickte", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", "schritt-erklaerung.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    const ausNotiz = skizzeSchema
      .pick({ id: true })
      .parse(
        await (
          await u.anfrage("/api/skizzen", { cookie, body: skizzeFormular({ elements: [], files: {} }, BILD, "", { unterSkizzen: true }) })
        ).json(),
      ).id;
    const neu = await skizzeAnlegen(u, cookie, BILD);
    const vorher = u.api.anfragen.length;

    const mitNotizskizze = await u.anfrage(`/api/sessions/${id}/turny`, { cookie, body: { text: "Skizze", sicherheit: 30, skizzeId: ausNotiz } });
    await antworten(u, cookie, id, { text: "Skizze", sicherheit: 30, skizzeId: neu });
    const nochmal = await u.anfrage(`/api/sessions/${id}/turny`, { cookie, body: { text: "Skizze", sicherheit: 30, skizzeId: neu } });

    expect([mitNotizskizze.status, nochmal.status]).toEqual([400, 400]);
    expect(u.api.anfragen).toHaveLength(vorher + 1);
  });
});

describe("Eingefügtes Bild, Ticket 264", () => {
  const BILD = pngBauen(30, 12);
  const BILD_BASE64 = Buffer.from(BILD).toString("base64");

  test("ein Bild mit eigenem Text ordnet der Entscheider ein und es steht auch an einer Eingabe neben der Frage", async () => {
    const GRUSS = "Schau mal, hallo!";
    u = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", "schritt-nebenfrage.sse"], undefined, {
      entscheider: () => ({
        einordnen: (e) =>
          Promise.resolve(
            e.text === GRUSS
              ? { ...ANTWORT_MIT_BEGRUENDUNG, weiterleitung: "sonstiges", lernhandlung: "kein_lernanliegen", art: "gruss" }
              : ANTWORT_MIT_BEGRUENDUNG,
          ),
      }),
    });
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await antworten(u, cookie, id, { text: "Weiss nicht", sicherheit: null });
    const skizzeId = await skizzeAnlegen(u, cookie, BILD);

    await antworten(u, cookie, id, { text: GRUSS, sicherheit: null, skizzeId, eingefuegt: true });

    expect(anfrage(u, 2)).toContain("Vorgabe: Eingabe neben der Frage");
    expect(anfrage(u, 2)).toContain(BILD_BASE64);
    expect((await gespraech(u, cookie, id)).nachrichten.find((n) => n.text === GRUSS)?.skizzeId).toBe(skizzeId);
  });

  test("in der Nebenfrage liest Turny das Bild der Frage und das des Gedankens, beide bleiben an ihr", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", "nebenfrage-rueckfrage.sse", "nebenfrage-antwort.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await antworten(u, cookie, id, { text: "Weiss nicht", sicherheit: null });
    const ZWEITES = pngBauen(31, 13);
    const erste = await skizzeAnlegen(u, cookie, BILD);
    const zweite = await skizzeAnlegen(u, cookie, ZWEITES);
    for (const [text, skizzeId] of [["Was zeigt das?", erste], ["Eine Kurve?", zweite]] as const) {
      const antwort = await u.anfrage(`/api/sessions/${id}/nebenfragen`, { cookie, body: { text, skizzeId } });
      expect(antwort.status).toBe(200);
      await alleEreignisse(antwort);
    }
    const nochmal = await u.anfrage(`/api/sessions/${id}/nebenfragen`, { cookie, body: { text: "Und nochmals?", skizzeId: erste } });

    expect(anfrage(u, 2)).toContain(BILD_BASE64);
    expect(anfrage(u, 3)).toContain(BILD_BASE64);
    expect(anfrage(u, 3)).toContain(Buffer.from(ZWEITES).toString("base64"));
    expect((await gespraech(u, cookie, id)).nebenfragen).toMatchObject([{ skizzeId: erste, gedankeSkizzeId: zweite }]);
    expect(nochmal.status).toBe(400);
  });

  test("mehrere Bilder in einer Nachricht liest Turny alle, sie bleiben an ihr und gelten nur einmal (Ticket 278)", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", "schritt-nebenfrage.sse", "nebenfrage-rueckfrage.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await antworten(u, cookie, id, { text: "Weiss nicht", sicherheit: null });
    const pngs = [BILD, pngBauen(31, 13), pngBauen(32, 14)];
    const umgebung = u;
    const [erste, zweite, dritte] = await Promise.all(pngs.map((png) => skizzeAnlegen(umgebung, cookie, png)));
    if (!erste || !zweite || !dritte) throw new Error("Skizzen fehlen");

    await antworten(u, cookie, id, { text: "Was zeigen die drei?", sicherheit: null, skizzeId: erste, eingefuegt: true, weitereSkizzen: [zweite, dritte] });
    const nochmal = await u.anfrage(`/api/sessions/${id}/turny`, { cookie, body: { text: "Und so?", sicherheit: null, skizzeId: await skizzeAnlegen(u, cookie, BILD), weitereSkizzen: [dritte] } });
    const ohneErstes = await u.anfrage(`/api/sessions/${id}/turny`, { cookie, body: { text: "Und so?", sicherheit: null, weitereSkizzen: [await skizzeAnlegen(u, cookie, BILD)] } });
    const neben = [await skizzeAnlegen(u, cookie, pngs[1] ?? BILD), await skizzeAnlegen(u, cookie, pngs[2] ?? BILD)] as const;
    await alleEreignisse(await u.anfrage(`/api/sessions/${id}/nebenfragen`, { cookie, body: { text: "Und diese zwei?", skizzeId: neben[0], weitereSkizzen: [neben[1]] } }));

    for (const png of pngs) expect(anfrage(u, 2)).toContain(Buffer.from(png).toString("base64"));
    expect(anfrage(u, 3).split(Buffer.from(pngs[2] ?? BILD).toString("base64"))).toHaveLength(3);
    const stand = await gespraech(u, cookie, id);
    expect(stand.nachrichten.find((n) => n.text === "Was zeigen die drei?")).toMatchObject({ skizzeId: erste, weitereSkizzen: [zweite, dritte] });
    expect(stand.nebenfragen).toMatchObject([{ skizzeId: neben[0], weitereSkizzen: [neben[1]] }]);
    expect([nochmal.status, ohneErstes.status]).toEqual([400, 400]);
  });

  test("lehnt der Anbieter die Bilder ab, erfährt die Person den Grund, und die Bilder lösen sich von der Nachricht (Ticket 278)", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", { datei: "bilder-abgelehnt.json", status: 400 }, "schritt-nebenfrage.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await antworten(u, cookie, id, { text: "Weiss nicht", sicherheit: null });
    const bilder = { skizzeId: await skizzeAnlegen(u, cookie, BILD), weitereSkizzen: [await skizzeAnlegen(u, cookie, pngBauen(31, 13))] };

    const abgelehnt = await antworten(u, cookie, id, { text: "Was zeigen die zwei?", sicherheit: null, eingefuegt: true, ...bilder });
    const danach = (await gespraech(u, cookie, id)).nachrichten.find((n) => n.text === "Was zeigen die zwei?");
    const weiter = await antworten(u, cookie, id, { text: "Dann ohne Bild: Was ist das?", sicherheit: null });

    expect(abgelehnt.at(-1)).toMatchObject({ art: "fehler", code: "bilder_abgelehnt" });
    expect([danach?.skizzeId, danach?.weitereSkizzen]).toEqual([undefined, undefined]);
    expect(weiter.at(-1)?.art).toBe("fertig");
    expect(anfrage(u, 3)).not.toContain(BILD_BASE64);
  });

  test("liest das Modell keine Bilder, lehnt der Server neue ab, und frühere stehen als Hinweis im Verlauf", async () => {
    let liestBilder = true;
    u = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", "schritt-erklaerung.sse"], undefined, {
      katalog: { bilder: () => liestBilder },
    });
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await antworten(u, cookie, id, { text: "Skizze", sicherheit: null, skizzeId: await skizzeAnlegen(u, cookie, BILD) });
    expect((await gespraech(u, cookie, id)).ohneBilder).toBeUndefined();
    liestBilder = false;
    const skizzeId = await skizzeAnlegen(u, cookie, BILD);

    for (const weg of ["turny", "nebenfragen"]) {
      const abgelehnt = await u.anfrage(`/api/sessions/${id}/${weg}`, { cookie, body: { text: "Bild", sicherheit: null, skizzeId } });
      expect([abgelehnt.status, await abgelehnt.json()]).toMatchObject([409, { code: "modell_ohne_bilder" }]);
    }
    await antworten(u, cookie, id, { text: "Das Herz pumpt gegen weniger Druck.", sicherheit: 70 });

    expect(anfrage(u, 2)).not.toContain(BILD_BASE64);
    expect(anfrage(u, 2)).toContain("[Hier steht ein Bild der Person. Du kannst es nicht sehen.]");
    expect((await gespraech(u, cookie, id)).ohneBilder).toBe(true);
  });
});

// Ticket 135: "Frühere Skizzen" auf der Zeichenfläche. Die Auswahl zeigt nur Skizzen, die die Person in dieser Session als
// Antwort geschickt hat, neueste zuerst.
describe("Frühere Skizzen, Ticket 135", () => {
  const BILD = pngBauen(30, 12);
  const fruehere = async (umgebung: Umgebung, cookie: string, id: string) => {
    const antwort = await umgebung.anfrage(`/api/sessions/${id}/skizzen`, { cookie });
    expect(antwort.status).toBe(200);
    return skizzeKurzSchema.array().parse(await antwort.json());
  };

  test("nur Skizzen, die die Person in dieser Session als Antwort schickte, neueste zuerst", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", "schritt-erklaerung.sse", "plan.sse", "schritt-vermutung.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const hier = await sessionMitPlan(u, cookie);
    const erste = await skizzeAnlegen(u, cookie, BILD);
    await antworten(u, cookie, hier.id, { text: "Skizze", sicherheit: 30, skizzeId: erste });
    const zweite = await skizzeAnlegen(u, cookie, BILD);
    await antworten(u, cookie, hier.id, { text: "Skizze ergänzt", sicherheit: 30, skizzeId: zweite });
    const dort = await sessionMitPlan(u, cookie);
    const dritte = await skizzeAnlegen(u, cookie, BILD);
    await antworten(u, cookie, dort.id, { text: "Skizze", sicherheit: 30, skizzeId: dritte });
    // Weder eine Skizze aus einer Notiz noch eine nie gesendete zählt.
    await u.anfrage("/api/skizzen", { cookie, body: skizzeFormular({ elements: [], files: {} }, BILD, "Notiz", { unterSkizzen: true }) });
    await skizzeAnlegen(u, cookie, BILD);

    const liste = await fruehere(u, cookie, hier.id);

    expect(liste.map((s) => s.id)).toEqual([zweite, erste]);
    expect((await fruehere(u, cookie, dort.id)).map((s) => s.id)).toEqual([dritte]);
  });

  test("die früheren Skizzen einer fremden Session sieht niemand", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse"]);
    const lena = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, lena);
    await antworten(u, lena, id, { text: "Skizze", sicherheit: 30, skizzeId: await skizzeAnlegen(u, lena, BILD) });

    const fremd = await u.anfrage(`/api/sessions/${id}/skizzen`, { cookie: await personAnmelden(u, "tom") });

    expect(fremd.status).toBe(404);
  });
});

describe("Countdown pro Frage, Ticket 37", () => {
  /**
   * Bis zur Lernzielfrage, dann stellt die Person den Countdown, die Frage ist seit `vorSekunden` gestellt, und sie
   * antwortet richtig. Turny bewertet mit bewertung-richtig.sse, ohne Countdown gäbe das 10 XP.
   */
  async function antwortNach(einstellung: { countdown: boolean; countdownSekunden: number }, vorSekunden: number) {
    const umgebung = await umgebungErstellen([
      "plan.sse",
      "schritt-vermutung.sse",
      "schritt-erklaerung.sse",
      "schritt-frage.sse",
      "bewertung-richtig.sse",
      "schritt-nach-frage.sse",
    ]);
    const cookie = await personAnmelden(umgebung, "lena");
    const { id } = await sessionMitPlan(umgebung, cookie);
    await bisZurFrage(umgebung, cookie, id);
    expect((await umgebung.anfrage("/api/ich", { cookie, methode: "PATCH", body: einstellung })).status).toBe(200);
    await umgebung.alsVerwaltung(
      `UPDATE versuch SET gestellt_am = now() - interval '${String(vorSekunden)} seconds' WHERE session_id = '${id}' AND beantwortet_am IS NULL`,
    );
    await antworten(umgebung, cookie, id, { text: RICHTIG, sicherheit: 90 });
    const frage = (await versucheLesen(umgebung.db, await personVon(umgebung, cookie), id)).find((v) => v.art === "lernzielfrage");
    const antwort = (await gespraech(umgebung, cookie, id)).nachrichten.find((n) => n.text === RICHTIG);
    return { umgebung, frage, antwort };
  }

  test("nach Ablauf geantwortet: Zeit abgelaufen am Versuch und an der Nachricht, XP halbiert", async () => {
    const { umgebung, frage, antwort } = await antwortNach({ countdown: true, countdownSekunden: 10 }, 20);
    u = umgebung;

    expect(frage).toMatchObject({ ergebnis: "richtig", zeitAbgelaufen: true, xp: 5 });
    expect(antwort).toMatchObject({ rolle: "person", zeitAbgelaufen: true });
  });

  test("innerhalb der Zeit geantwortet: volle XP, kein Vermerk", async () => {
    const { umgebung, frage, antwort } = await antwortNach({ countdown: true, countdownSekunden: 600 }, 20);
    u = umgebung;

    expect(frage).toMatchObject({ ergebnis: "richtig", zeitAbgelaufen: false, xp: 10 });
    expect(antwort?.zeitAbgelaufen).toBeUndefined();
  });

  test("Countdown aus: keine Zeitgrenze, auch nach langer Zeit", async () => {
    const { umgebung, frage, antwort } = await antwortNach({ countdown: false, countdownSekunden: 10 }, 3600);
    u = umgebung;

    expect(frage).toMatchObject({ ergebnis: "richtig", zeitAbgelaufen: false, xp: 10 });
    expect(antwort?.zeitAbgelaufen).toBeUndefined();
  });
});

describe("Aufgabe pro Lernziel (Ticket 85)", () => {
  test("eine Aufgabe mit drei Etappen: die zweite Antwort ist falsch, die dritte Etappe beginnt trotzdem mit dem richtigen Stand", async () => {
    u = await umgebungErstellen([
      "plan.sse",
      "schritt-vermutung.sse",
      "schritt-erklaerung.sse",
      "schritt-aufgabe.sse",
      "bewertung-richtig.sse",
      "schritt-nach-frage.sse",
      "bewertung-falsch.sse",
      "schritt-schleife-widerspruch.sse",
      "bewertung-richtig.sse",
      "schritt-nach-frage.sse",
      "bewertung-richtig.sse",
      "schritt-erledigt.sse",
    ]);
    const cookie = await personAnmelden(u, "lena");
    const { id, themaId } = await sessionMitPlan(u, cookie);
    const personId = await personVon(u, cookie);
    const umgebung = u;
    const lernziele = async () => lernzielListeSchema.parse(await (await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json());
    const l1 = (await lernziele()).find((l) => l.kurznummer === "L1");
    await u.anfrage(`/api/lernziele/${l1?.id ?? ""}`, { cookie, methode: "PATCH", body: { aufgabe: true } });

    // Statt der Lernzielfrage zu L1 kommt die Aufgabe. Die Person sieht nur die erste Etappe.
    await bisZurFrage(u, cookie, id);
    expect(anfrage(u, 3)).toContain("Vorgabe: Stelle eine Aufgabe zu L1: den Kreislauf beschreiben.");
    let stand = await gespraech(u, cookie, id);
    expect(stand.offen).toMatchObject({ art: "aufgabe", text: "Was ändert der ACE-Hemmer an der Last, gegen die ihr Herz pumpt?" });
    expect(stand.nachrichten.at(-1)?.text).toContain("Frau K., 68, hat eine Herzinsuffizienz");
    expect(stand.nachrichten.at(-1)?.text).not.toContain("Zwei Wochen später");

    await antworten(u, cookie, id, { text: "Er senkt die Nachlast, das Herz pumpt mit weniger Kraft.", sicherheit: 70 });
    expect(anfrage(u, 5)).toContain("Vorgabe: Nächste Etappe der Aufgabe.");
    stand = await gespraech(u, cookie, id);
    expect(stand.offen).toMatchObject({ art: "aufgabe", text: "Wie wirkt sich der tiefere Druck auf die Arbeit ihres Herzens aus?" });

    // Die zweite Antwort ist falsch: Schleife mit Hinweis wie bei einer Frage, bis sie sitzt.
    await antworten(u, cookie, id, { text: "ACE-Hemmer erhöhen die Nachlast.", sicherheit: 70 });
    expect((await gespraech(u, cookie, id)).offen?.art).toBe("schleife");
    await antworten(u, cookie, id, { text: "Er senkt die Nachlast doch, das Herz pumpt mit weniger Kraft.", sicherheit: 50 });

    // Die dritte Etappe beginnt mit der Musterantwort der zweiten, dann folgt die neue Information.
    stand = await gespraech(u, cookie, id);
    expect(stand.offen).toMatchObject({ art: "aufgabe", text: "Was erklärst du ihr?" });
    const dritte = stand.nachrichten.at(-1)?.text ?? "";
    expect(dritte).toMatch(/Lösung zu Etappe 2:.*Gegen den tieferen Druck pumpt ihr Herz mit weniger Kraft\.\s+Etappe 3 von 3\. Sie fragt, warum sie das Medikament/);
    expect(dritte).not.toContain("Diuretika");

    // Erst nach der dritten Etappe ist L1 erledigt. Den Stand bestimmt die schwächste Etappe: die zweite, mit Hinweis.
    expect((await lernziele()).find((l) => l.kurznummer === "L1")?.stand).toBe("open");
    await antworten(u, cookie, id, { text: "Das Herz pumpt dauerhaft mit weniger Kraft, weil die Nachlast sinkt.", sicherheit: 90 });
    expect(anfrage(u, 11)).toContain("Vorgabe: Lernzielgruppe 1 ist erledigt.");
    expect((await lernziele()).find((l) => l.kurznummer === "L1")?.stand).toBe("hinted");
    const versuche = await versucheLesen(u.db, personId, id);
    expect(versuche.filter((v) => v.art === "aufgabe").map((v) => [v.aufgabe?.etappe, v.stand])).toEqual([
      [1, "unaided_now"],
      [2, "wrong"],
      [3, "unaided_now"],
    ]);
  });
});
