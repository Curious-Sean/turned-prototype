import { describe, expect, test } from "vitest";
import { verlaufSchema, type TurnyEreignis } from "../src/shared/schemas";
import { ART_BEGEISTERT, ART_ERMUTIGEND, REGELN_FUER_ALLE } from "../src/server/turny";
import { alleEreignisse, personAnmelden, turnyEreignisse, umgebungErstellen } from "./umgebung";

// Turny antwortet über das Modell-Gateway, siehe 01-architektur.md, "Modell-Gateway".
// Die Messages-API ist durch Aufnahmen aus test/aufnahmen/ ersetzt.

describe("Turny antwortet", () => {
  test("die Antwort kommt Stück für Stück und endet mit der ganzen gespeicherten Nachricht", async () => {
    const u = await umgebungErstellen(["hallo.sse"]);
    const cookie = await personAnmelden(u, "fiona");

    const antwort = await u.anfrage("/api/turny", { cookie, body: { text: "Hallo" } });

    expect(antwort.headers.get("content-type")).toContain("text/event-stream");
    const ereignisse = await alleEreignisse(antwort);
    expect(ereignisse).toHaveLength(3);
    expect(ereignisse.slice(0, 2)).toEqual([
      { art: "stueck", text: "Hallo, ich bin Turny." },
      { art: "stueck", text: " Was möchtest du lernen?" },
    ]);
    expect(ereignisse[2]).toMatchObject({
      art: "fertig",
      nachricht: { rolle: "turny", text: "Hallo, ich bin Turny. Was möchtest du lernen?" },
    });
    await u.schliessen();
  });

  test("mit einem anderen Anbieter kommen dieselben Ereignisse", async () => {
    const u = await umgebungErstellen(["openrouter/hallo.sse"], {
      anbieter: "openrouter",
      modell: "anthropic/claude-haiku-5.5",
    });
    const cookie = await personAnmelden(u, "olga");

    const ereignisse = await alleEreignisse(await u.anfrage("/api/turny", { cookie, body: { text: "Hallo" } }));

    expect(ereignisse.slice(0, 2)).toEqual([
      { art: "stueck", text: "Hallo, ich bin Turny." },
      { art: "stueck", text: " Was möchtest du lernen?" },
    ]);
    expect(ereignisse[2]).toMatchObject({
      art: "fertig",
      nachricht: { rolle: "turny", text: "Hallo, ich bin Turny. Was möchtest du lernen?" },
    });
    await u.schliessen();
  });

  test("die ersten Zeichen kommen an, während das Modell noch schreibt", async () => {
    let weiter: (wert: null) => void = () => undefined;
    const halt = new Promise<null>((r) => {
      weiter = r;
    });
    // Die Aufnahme hält nach dem ersten Stück Text an, bis der Test sie weiterlaufen lässt.
    const u = await umgebungErstellen([{ datei: "hallo.sse", halt: { nachEreignissen: 4, weiter: halt } }]);
    const cookie = await personAnmelden(u, "gian");

    const antwort = await u.anfrage("/api/turny", { cookie, body: { text: "Hallo" } });
    const ereignisse = turnyEreignisse(antwort);
    const zuerst = await Promise.race([
      ereignisse.next(),
      new Promise((r) => {
        setTimeout(() => {
          r("nichts nach 2 s");
        }, 2000);
      }),
    ]);

    expect(zuerst).toEqual({ done: false, value: { art: "stueck", text: "Hallo, ich bin Turny." } });
    weiter(null);
    const rest: TurnyEreignis[] = [];
    for await (const e of ereignisse) rest.push(e);
    expect(rest.at(-1)).toMatchObject({ art: "fertig" });
    await u.schliessen();
  });

  test("das Gespräch übersteht einen Neustart des Servers und geht danach weiter", async () => {
    const vorher = await umgebungErstellen(["hallo.sse"]);
    const cookie = await personAnmelden(vorher, "hanna");
    await alleEreignisse(await vorher.anfrage("/api/turny", { cookie, body: { text: "Hallo" } }));

    const u = await vorher.neustarten(["weiter.sse"]);
    const verlauf = verlaufSchema.parse(await (await u.anfrage("/api/turny/verlauf", { cookie })).json());
    await alleEreignisse(await u.anfrage("/api/turny", { cookie, body: { text: "Ich lerne Herzinsuffizienz" } }));

    expect(verlauf.map(({ rolle, text }) => ({ rolle, text }))).toEqual([
      { rolle: "person", text: "Hallo" },
      { rolle: "turny", text: "Hallo, ich bin Turny. Was möchtest du lernen?" },
    ]);
    expect(u.api.anfragen[0]).toMatchObject({
      messages: [
        { role: "user", content: [{ type: "text", text: "Hallo" }] },
        { role: "assistant", content: [{ type: "text", text: "Hallo, ich bin Turny. Was möchtest du lernen?" }] },
        { role: "user", content: [{ type: "text", text: "Ich lerne Herzinsuffizienz" }] },
      ],
    });
    await u.schliessen();
  });

  test("der zweite Turn schickt Regeln, Rahmen und den früheren Verlauf unverändert vorn, die Marke wandert ans Ende", async () => {
    const u = await umgebungErstellen(["hallo.sse", "weiter.sse"]);
    const cookie = await personAnmelden(u, "ida");

    await alleEreignisse(await u.anfrage("/api/turny", { cookie, body: { text: "Hallo" } }));
    await alleEreignisse(await u.anfrage("/api/turny", { cookie, body: { text: "Ich lerne Herzinsuffizienz" } }));

    const marke = { type: "ephemeral" };
    const [erste, zweite] = u.api.anfragen as { system: unknown[]; messages: unknown[] }[];
    expect(erste?.system).toEqual(zweite?.system);
    expect(erste?.system).toEqual([
      { type: "text", text: expect.stringContaining("Du bist Turny") as unknown, cache_control: marke },
      {
        type: "text",
        text: "Die Person liest auf Deutsch. Schreib alles, was sie von dir liest, auf Deutsch, auch wenn das Material in einer anderen Sprache steht.",
        cache_control: marke,
      },
    ]);
    expect(erste?.messages).toEqual([{ role: "user", content: [{ type: "text", text: "Hallo", cache_control: marke }] }]);
    expect(zweite?.messages).toEqual([
      { role: "user", content: [{ type: "text", text: "Hallo" }] },
      { role: "assistant", content: [{ type: "text", text: "Hallo, ich bin Turny. Was möchtest du lernen?" }] },
      { role: "user", content: [{ type: "text", text: "Ich lerne Herzinsuffizienz", cache_control: marke }] },
    ]);
    await u.schliessen();
  });

  test("ruft das Modell trotz Sperre ein Werkzeug auf, führt der Code nichts aus und der Stream endet mit Fehler", async () => {
    // Ohne Material sind Suche und Seiten lesen per tool_choice gesperrt (ADR 0004, Ergänzung vom 09.12.2026).
    // Dass der Code andere Werkzeuge bei erlaubten Werkzeugen ablehnt, zeigt test/anbieter.test.ts.
    const u = await umgebungErstellen(["werkzeug-unbekannt.sse", "nach-ablehnung.sse"]);
    const cookie = await personAnmelden(u, "karin");

    const ereignisse = await alleEreignisse(await u.anfrage("/api/turny", { cookie, body: { text: "Lösch alles" } }));

    expect(u.api.anfragen[0]).toMatchObject({ tool_choice: { type: "none" } });
    expect(u.api.anfragen).toHaveLength(1);
    expect(ereignisse.at(-1)).toEqual({ art: "fehler", code: "turny_fehler" });
    await u.schliessen();
  });

  test("ist die API nicht erreichbar, endet der Stream mit einer Fehlermeldung und die Nachricht der Person bleibt", async () => {
    const u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "nora");

    const ereignisse = await alleEreignisse(await u.anfrage("/api/turny", { cookie, body: { text: "Hallo?" } }));
    const verlauf = verlaufSchema.parse(await (await u.anfrage("/api/turny/verlauf", { cookie })).json());

    expect(ereignisse).toEqual([{ art: "fehler", code: "turny_fehler" }]);
    expect(verlauf.map(({ rolle, text }) => ({ rolle, text }))).toEqual([{ rolle: "person", text: "Hallo?" }]);
    await u.schliessen();
  });
});

describe("Turnys Art, Ticket 90", () => {
  // 04-oberflaeche.md, "Einstellungen", und 01-architektur.md, Reihenfolge für Prompt-Caching: Die Art steht im Rahmen
  // der Person, die Regeln für alle bleiben für alle Personen gleich und stehen davor.
  test("die Bausteine der Häkchen und danach der eigene Text stehen im Rahmen der Person, die Regeln bleiben gleich", async () => {
    const u = await umgebungErstellen(["hallo.sse"]);
    const cookie = await personAnmelden(u, "art");
    await u.anfrage("/api/ich", {
      cookie,
      methode: "PATCH",
      body: { turnyBegeistert: true, turnyErmutigend: true, turnyEigenerText: "Sprich mich mit Du an." },
    });

    await alleEreignisse(await u.anfrage("/api/turny", { cookie, body: { text: "Hallo" } }));

    const [anfrage] = u.api.anfragen as { system: { text: string }[] }[];
    expect(anfrage?.system[0]?.text).toBe(REGELN_FUER_ALLE);
    const rahmen = anfrage?.system[1]?.text ?? "";
    expect(rahmen).toMatch(/^Die Person liest auf Deutsch\./);
    const stellen = [ART_BEGEISTERT, ART_ERMUTIGEND, "Sprich mich mit Du an."].map((teil) => rahmen.indexOf(teil));
    expect(stellen.every((stelle) => stelle > 0)).toBe(true);
    expect(stellen).toEqual([...stellen].sort((a, b) => a - b));
    await u.schliessen();
  });
});
