import { afterEach, describe, expect, test, vi } from "vitest";
import type { Auftrag } from "../src/server/gateway";
import { kontoAnlegen } from "../src/server/konto";
import { umgebungErstellen, type ModellWahl, type Umgebung } from "./umgebung";

// Gleiche Eingabe, Byte für Byte gleicher Anfang, Ticket 45. Regel in 01-architektur.md,
// "Was der Code dem Modell mitgibt": kein Zeitstempel, keine Zufallswerte in den Blöcken 1 bis 3,
// jedes Feld steht bei jedem Turn an derselben Stelle. Das gilt für jeden Anbieter aus Ticket 43.

interface Fall {
  wahl: ModellWahl;
  /** Ordner der Aufnahmen in test/aufnahmen/. Anthropic liegt direkt darin. */
  ordner: string;
}

const FAELLE: Fall[] = [
  { wahl: { anbieter: "anthropic", modell: "claude-opus-5-5" }, ordner: "" },
  { wahl: { anbieter: "openrouter", modell: "anthropic/claude-haiku-5.5" }, ordner: "openrouter/" },
  { wahl: { anbieter: "openai", modell: "gpt-5.5" }, ordner: "openai/" },
  { wahl: { anbieter: "mistral", modell: "mistral-medium-latest" }, ordner: "mistral/" },
  { wahl: { anbieter: "google", modell: "gemini-flash-latest" }, ordner: "google/" },
];

let u: Umgebung;
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await u.schliessen();
});

async function personFuer(name: string): Promise<string> {
  const { personId } = await kontoAnlegen(u.auth, { benutzername: name, startpasswort: "start-passwort-s" });
  return personId;
}

describe.each(FAELLE)("$wahl.anbieter", ({ wahl, ordner }) => {
  const aufnahmen = [`${ordner}hallo.sse`, `${ordner}weiter.sse`];

  test("gleicher Auftrag zu verschiedenen Zeitpunkten schickt gleiche Bytes, auch bis zur letzten Cache-Marke", async () => {
    u = await umgebungErstellen(aufnahmen, wahl);
    const auftrag: Auftrag = {
      personId: await personFuer("selma"),
      zweck: "gespraech",
      regeln: "Regeln für alle",
      rahmen: "Rahmen der Person",
      verlauf: [
        { rolle: "person", text: "Hallo" },
        { rolle: "turny", text: "Was möchtest du lernen?" },
        { rolle: "material", text: "Skript S. 12: Die Vorlast ist die Füllung." },
        { rolle: "person", text: "Was ist die Vorlast?" },
      ],
      wechselnd: { sitzung: "Schritt 1", messwerte: "Antwortzeit 12 s" },
    };
    vi.useFakeTimers({ toFake: ["Date"] });

    vi.setSystemTime(new Date("2026-12-09T08:15:30.123Z"));
    vi.spyOn(Math, "random").mockReturnValue(0.111);
    vi.spyOn(crypto, "randomUUID").mockReturnValue("11111111-1111-4111-8111-111111111111");
    await u.gateway.antworten(auftrag, () => Promise.resolve());

    vi.setSystemTime(new Date("2031-03-17T21:42:07.999Z"));
    vi.spyOn(Math, "random").mockReturnValue(0.999);
    vi.spyOn(crypto, "randomUUID").mockReturnValue("99999999-9999-4999-8999-999999999999");
    await u.gateway.antworten(auftrag, () => Promise.resolve());

    // Der ganze Body, nicht nur ein Präfix der Bytes: Google schreibt systemInstruction hinter contents,
    // der Anfang für das Modell ist dort kein Anfang des JSON. Gleicher ganzer Body schliesst den Anfang ein.
    const [erster, zweiter] = u.api.roh;
    expect(erster).toContain("Regeln für alle");
    expect(erster).toContain("Rahmen der Person");
    expect(zweiter).toBe(erster);
  });

  test("die Reihenfolge der Felder im Auftrag ändert die Bytes nicht", async () => {
    u = await umgebungErstellen(aufnahmen, wahl);
    const personId = await personFuer("sven");
    const verlauf: Auftrag["verlauf"] = [
      { rolle: "person", text: "Hallo" },
      { rolle: "turny", text: "Was möchtest du lernen?" },
      { text: "Was ist die Vorlast?", rolle: "person" },
    ];
    const vorwaerts: Auftrag = {
      personId,
      zweck: "gespraech",
      regeln: "Regeln für alle",
      rahmen: "Rahmen der Person",
      verlauf,
      wechselnd: { sitzung: "Schritt 1", messwerte: "Antwortzeit 12 s", mitschriften: "Vorlast: Füllung" },
    };
    const rueckwaerts: Auftrag = {
      wechselnd: { mitschriften: "Vorlast: Füllung", messwerte: "Antwortzeit 12 s", sitzung: "Schritt 1" },
      verlauf: verlauf.map(({ text, rolle }) => ({ text, rolle })),
      rahmen: "Rahmen der Person",
      regeln: "Regeln für alle",
      zweck: "gespraech",
      personId,
    };

    await u.gateway.antworten(vorwaerts, () => Promise.resolve());
    await u.gateway.antworten(rueckwaerts, () => Promise.resolve());

    const [erster, zweiter] = u.api.roh;
    expect(erster).toContain("<mitschriften>");
    expect(zweiter).toBe(erster);
  });
});
