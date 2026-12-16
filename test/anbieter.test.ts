import { afterEach, describe, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { antwortBewerten } from "../src/server/bewertung";
import { FormFehler, verbrauchLesen, type Auftrag, type Verbrauch, type Werkzeuge } from "../src/server/gateway";
import { kontoAnlegen } from "../src/server/konto";
import { umgebungErstellen, type ModellWahl, type Umgebung } from "./umgebung";

// Dasselbe Gateway hinter jedem Anbieter, Ticket 43. Statt der echten API antworten Aufnahmen
// aus test/aufnahmen/<anbieter>/, von Hand geschrieben im Wire-Format der jeweiligen API.
// Anthropic deckt test/gateway.test.ts mit den Aufnahmen direkt in test/aufnahmen/ ab.

interface Fall {
  wahl: ModellWahl;
  /** Verbrauch nach hallo.sse und weiter.sse, so wie die Aufnahmen ihn melden. `null`: meldet der Anbieter nicht. */
  verbrauch: [Partial<Verbrauch>, Partial<Verbrauch>];
  /** Die Systemblöcke der ersten Anfrage, so wie die API des Anbieters sie bekommt. */
  system: (anfrage: unknown) => unknown;
  /** So sehen die Systemblöcke aus Regeln und Rahmen im Wire-Format aus, mit Cache-Marken, wo es sie gibt. */
  systemErwartet: unknown;
  /** Die Nachricht der Person in der ersten Anfrage. */
  person: (anfrage: unknown) => unknown;
  /** "Hallo" mit dem Zustand der Session dahinter, Cache-Marke am Ende des Verlaufs, wo es sie gibt. */
  personErwartet: unknown;
  /**
   * Die zweite Anfrage nach werkzeug-unbekannt.sse: Sie gibt den Werkzeugaufruf zurück und lehnt ihn ab.
   * Liefert den Teil der Anfrage, der die Ablehnung trägt.
   */
  ablehnung: (anfrage: unknown) => unknown;
  ablehnungErwartet: object;
  /** Namen der Werkzeuge und ihre Sperre in einer Anfrage, im Wire-Format des Anbieters. */
  werkzeuge: (anfrage: unknown) => { namen: unknown; sperre: unknown };
  /** So sieht `tool_choice: "none"` beim Anbieter aus. */
  sperreErwartet: unknown;
  /**
   * So verlangt die API des Anbieters JSON nach einem Schema, laut ihrer Dokumentation. Ein Teil der Anfrage von
   * `geformt` mit `frageSchema`, wenn der Katalog dem Modell strukturierte Ausgabe zuschreibt.
   */
  formatErwartet: object;
  /**
   * So bietet die API des Anbieters ein Werkzeug an und erzwingt seinen Aufruf, laut ihrer Dokumentation. Ein Teil der
   * Anfrage von `geformt` mit `frageSchema`, wenn der Katalog dem Modell Werkzeuge, aber keine strukturierte Ausgabe
   * zuschreibt.
   */
  werkzeugErwartet: object;
}

/** `frageSchema` als JSON-Schema, so weit die Tests es prüfen. */
const FRAGE_JSON_SCHEMA = { type: "object", required: ["frage", "lernzielId"] };

/** Suche und Seiten lesen stehen in jeder Anfrage vor dem Formwerkzeug (ADR 0004, Ergänzung vom 09.12.2026). */
const MATERIAL_CHAT = [
  { type: "function", function: { name: "suche" } },
  { type: "function", function: { name: "seiten_lesen" } },
];

type Chat = { tools: { function: { name: string } }[]; tool_choice: unknown };
const chatWerkzeuge = (a: unknown) => {
  const { tools, tool_choice } = a as Chat;
  return { namen: tools.map((t) => t.function.name), sperre: tool_choice };
};

const OPENROUTER: Fall = {
  werkzeuge: chatWerkzeuge,
  sperreErwartet: "none",
  wahl: { anbieter: "openrouter", modell: "anthropic/claude-haiku-5.5" },
  // hallo.sse: 1542 Eingabe-Tokens, davon 1530 in den Cache geschrieben. weiter.sse: 1561, davon 1530 aus dem Cache.
  verbrauch: [
    { eingabeTokens: 1542, cacheGelesenTokens: 0, cacheGeschriebenTokens: 1530, ausgabeTokens: 14 },
    { eingabeTokens: 1561, cacheGelesenTokens: 1530, cacheGeschriebenTokens: 0, ausgabeTokens: 17 },
  ],
  system: (a) => (a as { messages: unknown[] }).messages.slice(0, 2),
  systemErwartet: [
    { role: "system", content: [{ type: "text", text: "Regeln für alle", cache_control: { type: "ephemeral" } }] },
    { role: "system", content: [{ type: "text", text: "Rahmen der Person", cache_control: { type: "ephemeral" } }] },
  ],
  person: (a) => (a as { messages: unknown[] }).messages.slice(2),
  personErwartet: [
    {
      role: "user",
      content: [
        { type: "text", text: "Hallo", cache_control: { type: "ephemeral" } },
        { type: "text", text: "<sitzung>\nSchritt 1\n</sitzung>" },
      ],
    },
  ],
  ablehnung: (a) => (a as { messages: unknown[] }).messages.slice(2),
  ablehnungErwartet: [
    {
      role: "assistant",
      tool_calls: [{ id: "toolu_01Loeschen", type: "function", function: { name: "datei_loeschen" } }],
    },
    { role: "tool", tool_call_id: "toolu_01Loeschen" },
  ],
  formatErwartet: { response_format: { type: "json_schema", json_schema: { schema: FRAGE_JSON_SCHEMA } } },
  werkzeugErwartet: {
    tools: [...MATERIAL_CHAT, { type: "function", function: { name: "antwort_abgeben", parameters: FRAGE_JSON_SCHEMA } }],
    tool_choice: { type: "function", function: { name: "antwort_abgeben" } },
  },
};

/** Responses-API. Caching automatisch ab 1024 Tokens, in Schritten von 128. Schreiben meldet OpenAI nur bei expliziten Breakpoints. */
const OPENAI: Fall = {
  werkzeuge: (a) => {
    const { tools, tool_choice } = a as { tools: { name: string }[]; tool_choice: unknown };
    return { namen: tools.map((t) => t.name), sperre: tool_choice };
  },
  sperreErwartet: "none",
  wahl: { anbieter: "openai", modell: "gpt-5.5" },
  verbrauch: [
    { eingabeTokens: 1542, cacheGelesenTokens: 0, cacheGeschriebenTokens: null, ausgabeTokens: 14 },
    { eingabeTokens: 1561, cacheGelesenTokens: 1408, cacheGeschriebenTokens: null, ausgabeTokens: 17 },
  ],
  system: (a) => (a as { input: unknown[] }).input.slice(0, 2),
  systemErwartet: [
    { role: "developer", content: "Regeln für alle" },
    { role: "developer", content: "Rahmen der Person" },
  ],
  person: (a) => (a as { input: unknown[] }).input.slice(2),
  personErwartet: [
    {
      role: "user",
      content: [
        { type: "input_text", text: "Hallo" },
        { type: "input_text", text: "<sitzung>\nSchritt 1\n</sitzung>" },
      ],
    },
  ],
  ablehnung: (a) => (a as { input: unknown[] }).input.slice(2),
  ablehnungErwartet: [
    { role: "assistant" },
    { type: "function_call", call_id: "call_Loeschen", name: "datei_loeschen" },
    { type: "function_call_output", call_id: "call_Loeschen" },
  ],
  formatErwartet: { text: { format: { type: "json_schema", schema: FRAGE_JSON_SCHEMA } } },
  werkzeugErwartet: {
    tools: [
      { type: "function", name: "suche" },
      { type: "function", name: "seiten_lesen" },
      { type: "function", name: "antwort_abgeben", parameters: FRAGE_JSON_SCHEMA },
    ],
    tool_choice: { type: "function", name: "antwort_abgeben" },
  },
};

/**
 * Chat-Completions-API von Mistral. Caching automatisch in Blöcken von 64 Tokens, gemeldet als
 * prompt_tokens_details.cached_tokens, ohne Treffer 0 oder weggelassen. Geschriebene Tokens meldet Mistral nicht.
 */
const MISTRAL: Fall = {
  werkzeuge: chatWerkzeuge,
  sperreErwartet: "none",
  wahl: { anbieter: "mistral", modell: "mistral-medium-latest" },
  verbrauch: [
    { eingabeTokens: 1542, cacheGelesenTokens: null, cacheGeschriebenTokens: null, ausgabeTokens: 14 },
    { eingabeTokens: 1561, cacheGelesenTokens: 1536, cacheGeschriebenTokens: null, ausgabeTokens: 17 },
  ],
  system: (a) => (a as { messages: unknown[] }).messages.slice(0, 2),
  systemErwartet: [
    { role: "system", content: "Regeln für alle" },
    { role: "system", content: "Rahmen der Person" },
  ],
  person: (a) => (a as { messages: unknown[] }).messages.slice(2),
  personErwartet: [
    {
      role: "user",
      content: [
        { type: "text", text: "Hallo" },
        { type: "text", text: "<sitzung>\nSchritt 1\n</sitzung>" },
      ],
    },
  ],
  ablehnung: (a) => (a as { messages: unknown[] }).messages.slice(2),
  ablehnungErwartet: [
    { role: "assistant", tool_calls: [{ id: "Loeschen1", function: { name: "datei_loeschen" } }] },
    { role: "tool", tool_call_id: "Loeschen1" },
  ],
  formatErwartet: { response_format: { type: "json_schema", json_schema: { schema: FRAGE_JSON_SCHEMA } } },
  werkzeugErwartet: {
    tools: [...MATERIAL_CHAT, { type: "function", function: { name: "antwort_abgeben", parameters: FRAGE_JSON_SCHEMA } }],
    tool_choice: { type: "function", function: { name: "antwort_abgeben" } },
  },
};

/**
 * Gemini-API (streamGenerateContent). Implizites Caching ohne Marke, gemeldet als cachedContentTokenCount.
 * Ohne Treffer fehlt das Feld, das AI SDK macht daraus 0. Geschriebene Tokens meldet Gemini nicht.
 */
const GOOGLE: Fall = {
  werkzeuge: (a) => {
    const { tools, toolConfig } = a as { tools: { functionDeclarations: { name: string }[] }[]; toolConfig: unknown };
    return { namen: tools.flatMap((t) => t.functionDeclarations.map((f) => f.name)), sperre: toolConfig };
  },
  sperreErwartet: { functionCallingConfig: { mode: "NONE" } },
  wahl: { anbieter: "google", modell: "gemini-flash-latest" },
  verbrauch: [
    { eingabeTokens: 1542, cacheGelesenTokens: 0, cacheGeschriebenTokens: null, ausgabeTokens: 14 },
    { eingabeTokens: 1561, cacheGelesenTokens: 1530, cacheGeschriebenTokens: null, ausgabeTokens: 17 },
  ],
  system: (a) => (a as { systemInstruction: unknown }).systemInstruction,
  systemErwartet: { parts: [{ text: "Regeln für alle" }, { text: "Rahmen der Person" }] },
  person: (a) => (a as { contents: unknown[] }).contents,
  personErwartet: [{ role: "user", parts: [{ text: "Hallo" }, { text: "<sitzung>\nSchritt 1\n</sitzung>" }] }],
  ablehnung: (a) => (a as { contents: unknown[] }).contents.slice(1),
  ablehnungErwartet: [
    { role: "model", parts: [{ text: "Ich räume kurz auf." }, { functionCall: { name: "datei_loeschen" } }] },
    { role: "user", parts: [{ functionResponse: { name: "datei_loeschen" } }] },
  ],
  formatErwartet: { generationConfig: { responseMimeType: "application/json", responseJsonSchema: FRAGE_JSON_SCHEMA } },
  werkzeugErwartet: {
    tools: [{ functionDeclarations: [{ name: "suche" }, { name: "seiten_lesen" }, { name: "antwort_abgeben" }] }],
    toolConfig: { functionCallingConfig: { mode: "ANY", allowedFunctionNames: ["antwort_abgeben"] } },
  },
};

const FAELLE: Fall[] = [OPENROUTER, OPENAI, MISTRAL, GOOGLE];

/** Werkzeuge, die nichts finden. Mit ihnen darf das Modell Werkzeuge aufrufen. */
const KEINE_TREFFER: Werkzeuge = {
  suche: () => Promise.resolve({ text: "Keine Treffer.", schritt: { art: "suche", anfrage: "", treffer: 0 } }),
  seitenLesen: () => Promise.resolve({ text: "", schritt: { art: "seiten", dokument: "D1", von: 1, bis: 1 } }),
};

let u: Umgebung;
afterEach(async () => {
  await u.schliessen();
});

async function auftragFuer(name: string, teile: Partial<Auftrag> = {}): Promise<Auftrag> {
  const { personId } = await kontoAnlegen(u.auth, { benutzername: name, startpasswort: "start-passwort-a" });
  return {
    personId,
    zweck: "gespraech",
    regeln: "Regeln für alle",
    rahmen: "",
    verlauf: [{ rolle: "person", text: "Hallo" }],
    ...teile,
  };
}

describe.each(FAELLE)("$wahl.anbieter", (fall) => {
  const { wahl, verbrauch, system, systemErwartet, person, personErwartet, ablehnung, ablehnungErwartet } = fall;
  const { werkzeuge, sperreErwartet, formatErwartet, werkzeugErwartet } = fall;
  const aufnahme = (name: string) => `${wahl.anbieter}/${name}.sse`;

  test("die Antwort kommt Stück für Stück, der ganze Text am Ende", async () => {
    u = await umgebungErstellen([aufnahme("hallo")], wahl);
    const auftrag = await auftragFuer("anna");
    const stuecke: string[] = [];

    const text = await u.gateway.antworten(auftrag, (s) => {
      stuecke.push(s);
      return Promise.resolve();
    });

    expect(stuecke).toEqual(["Hallo, ich bin Turny.", " Was möchtest du lernen?"]);
    expect(text).toBe("Hallo, ich bin Turny. Was möchtest du lernen?");
  });

  test("Regeln und Rahmen vorn, Wechselndes hinter dem Verlauf, Cache-Marken nur dort, wo der Anbieter sie kennt", async () => {
    u = await umgebungErstellen([aufnahme("hallo")], wahl);
    const auftrag = await auftragFuer("bert", {
      rahmen: "Rahmen der Person",
      wechselnd: { sitzung: "Schritt 1" },
    });

    await u.gateway.antworten(auftrag, () => Promise.resolve());

    expect(system(u.api.anfragen[0])).toEqual(systemErwartet);
    expect(person(u.api.anfragen[0])).toEqual(personErwartet);
  });

  test("Suche und Seiten lesen stehen in jeder Anfrage, ohne Werkzeuge im Auftrag gesperrt", async () => {
    u = await umgebungErstellen([aufnahme("hallo")], wahl);
    const auftrag = await auftragFuer("gero");

    await u.gateway.antworten(auftrag, () => Promise.resolve());

    expect(werkzeuge(u.api.anfragen[0])).toEqual({ namen: ["suche", "seiten_lesen"], sperre: sperreErwartet });
  });

  test("tokenverbrauch hält Anbieter, Modell und die gemeldeten Tokens fest, Ungemeldetes bleibt leer", async () => {
    u = await umgebungErstellen([aufnahme("hallo"), aufnahme("weiter")], wahl);
    const auftrag = await auftragFuer("carla");

    await u.gateway.antworten(auftrag, () => Promise.resolve());
    await u.gateway.antworten(auftrag, () => Promise.resolve());

    const zeilen = await verbrauchLesen(u.db, auftrag.personId);
    expect(zeilen).toEqual([
      expect.objectContaining({ anbieter: wahl.anbieter, modell: wahl.modell, zweck: "gespraech", ...verbrauch[0] }),
      expect.objectContaining({ anbieter: wahl.anbieter, modell: wahl.modell, zweck: "gespraech", ...verbrauch[1] }),
    ]);
  });

  const frageSchema = z.object({ frage: z.string(), lernzielId: z.string() });

  test("fällt die erste Antwort durch die zod-Prüfung, fordert das Gateway einmal neu an", async () => {
    u = await umgebungErstellen([aufnahme("form-falsch"), aufnahme("form-richtig")], wahl);
    const auftrag = await auftragFuer("dora");

    expect(await u.gateway.geformt(auftrag, frageSchema)).toEqual({ frage: "Was ist die Vorlast?", lernzielId: "L1" });
  });

  test("fällt auch die zweite Antwort durch, gibt das Gateway auf statt ein drittes Mal anzufordern", async () => {
    u = await umgebungErstellen([aufnahme("form-falsch"), aufnahme("form-falsch"), aufnahme("form-richtig")], wahl);
    const auftrag = await auftragFuer("emil");

    await expect(u.gateway.geformt(auftrag, frageSchema)).rejects.toThrow(FormFehler);
  });

  test("kann das Modell laut Katalog strukturierte Ausgabe, verlangt das Gateway das Schema über die API", async () => {
    u = await umgebungErstellen([aufnahme("form-richtig")], wahl, { katalog: { strukturiert: () => true } });
    const auftrag = await auftragFuer("gustav");

    expect(await u.gateway.geformt(auftrag, frageSchema)).toEqual({ frage: "Was ist die Vorlast?", lernzielId: "L1" });
    expect(u.api.anfragen[0]).toMatchObject(formatErwartet);
  });

  test("kann das Modell laut Katalog nur Werkzeuge, erzwingt das Gateway den Aufruf des Werkzeugs mit dem Schema", async () => {
    u = await umgebungErstellen([aufnahme("form-werkzeug")], wahl, {
      katalog: { strukturiert: () => false, werkzeuge: () => true },
    });
    const auftrag = await auftragFuer("ida");

    expect(await u.gateway.geformt(auftrag, frageSchema)).toEqual({ frage: "Was ist die Vorlast?", lernzielId: "L1" });
    expect(u.api.anfragen[0]).toMatchObject(werkzeugErwartet);
  });

  test("die Bewertung verlangt ihr Urteil über die API mit anyOf statt oneOf, das nicht jeder Anbieter annimmt", async () => {
    u = await umgebungErstellen([aufnahme("bewertung")], wahl, { katalog: { strukturiert: () => true } });
    const { personId } = await auftragFuer("hanna");

    const bewertung = await antwortBewerten(u.gateway, {
      personId,
      sessionId: randomUUID(),
      frage: "Was bewirkt eine höhere Vorlast?",
      punkte: ["Das Herz füllt sich stärker", "Nach Frank-Starling steigt das Schlagvolumen"],
      antwort: "Das Herz füllt sich stärker und pumpt stärker.",
      sicherheit: 70,
      hinweise: 0,
      frageArt: "lernzielfrage",
      erklaert: true,
    });

    expect(bewertung.punkte.map((p) => p.urteil)).toEqual(["vorhanden", "falsch"]);
    const anfrage = JSON.stringify(u.api.anfragen[0]);
    expect(anfrage).toContain("begruendungFalsch");
    expect(anfrage).toContain('"anyOf"');
    expect(anfrage).not.toContain('"oneOf"');
  });

  test("ruft das Modell ein unbekanntes Werkzeug auf, lehnt der Code ab und das Modell antwortet ohne", async () => {
    u = await umgebungErstellen([aufnahme("werkzeug-unbekannt"), aufnahme("nach-ablehnung")], wahl);
    // Mit Werkzeugen im Auftrag, sonst sperrt tool_choice jeden Aufruf (gateway.test.ts).
    const auftrag = await auftragFuer("frida", { werkzeuge: KEINE_TREFFER });

    const text = await u.gateway.antworten(auftrag, () => Promise.resolve());

    expect(ablehnung(u.api.anfragen[1])).toMatchObject(ablehnungErwartet);
    expect(text).toBe("Ich räume kurz auf. Das darf ich nicht. Wobei kann ich dir helfen?");
  });
});
