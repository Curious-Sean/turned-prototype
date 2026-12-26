import { readFileSync } from "node:fs";
import { afterEach, describe, expect, test } from "vitest";
import { z } from "zod";
import { FormFehler, verbrauchLesen, type Auftrag, type Werkzeuge } from "../src/server/gateway";
import { katalogAus, katalogPruefen } from "../src/server/gateway/katalog";
import { kontoAnlegen } from "../src/server/konto";
import { arbeitsschrittAnhaengen, type Arbeitsschritt } from "../src/shared/schemas";
import { umgebungErstellen, type Umgebung } from "./umgebung";

// Das Modell-Gateway an seiner Schnittstelle, siehe 01-architektur.md, "Modell-Gateway" und "Was der Code dem Modell mitgibt".
// Die Messages-API ist durch Aufnahmen aus test/aufnahmen/ ersetzt.

let u: Umgebung;
afterEach(async () => {
  await u.schliessen();
});

async function auftragFuer(name: string, teile: Partial<Auftrag> = {}): Promise<Auftrag> {
  const { personId } = await kontoAnlegen(u.auth, { benutzername: name, startpasswort: "start-passwort-g" });
  return {
    personId,
    zweck: "gespraech",
    regeln: "Regeln für alle",
    rahmen: "",
    verlauf: [{ rolle: "person", text: "Hallo" }],
    ...teile,
  };
}

const nichts = () => Promise.resolve();

describe("Prompt-Caching", () => {
  test("Marken nach Regeln, nach Rahmen und am Ende des Verlaufs, Wechselndes dahinter an der Nachricht der Person", async () => {
    u = await umgebungErstellen(["hallo.sse"]);
    const auftrag = await auftragFuer("ines", {
      regeln: "Regeln für alle",
      rahmen: "Rahmen der Person",
      verlauf: [
        { rolle: "person", text: "Hallo" },
        { rolle: "turny", text: "Was möchtest du lernen?" },
        { rolle: "person", text: "Herzinsuffizienz" },
      ],
      wechselnd: { sitzung: "Schritt 1", messwerte: "Antwortzeit 12 s", mitschriften: "Vorlast: Füllung" },
    });

    await u.gateway.antworten(auftrag, nichts);

    const marke = { type: "ephemeral" };
    expect(u.api.anfragen[0]).toMatchObject({
      system: [
        { type: "text", text: "Regeln für alle", cache_control: marke },
        { type: "text", text: "Rahmen der Person", cache_control: marke },
      ],
      messages: [
        { role: "user", content: [{ type: "text", text: "Hallo" }] },
        { role: "assistant", content: [{ type: "text", text: "Was möchtest du lernen?" }] },
        {
          role: "user",
          content: [
            { type: "text", text: "Herzinsuffizienz", cache_control: marke },
            { type: "text", text: "<sitzung>\nSchritt 1\n</sitzung>" },
            { type: "text", text: "<messwerte>\nAntwortzeit 12 s\n</messwerte>" },
            { type: "text", text: "<mitschriften>\nVorlast: Füllung\n</mitschriften>" },
          ],
        },
      ],
    });
    expect(markenIn(u.api.anfragen[0])).toBe(3);
  });

  test("zwei Turns hintereinander schicken denselben Anfang bis zur Marke am Ende des früheren Verlaufs", async () => {
    u = await umgebungErstellen(["hallo.sse", "weiter.sse"]);
    const erster = await auftragFuer("ilse", {
      rahmen: "Rahmen der Person",
      verlauf: [{ rolle: "person", text: "Hallo" }],
      wechselnd: { sitzung: "Schritt 1, bisher 0 Fragen" },
    });
    const zweiter: Auftrag = {
      ...erster,
      verlauf: [
        { rolle: "person", text: "Hallo" },
        { rolle: "turny", text: "Hallo, ich bin Turny. Was möchtest du lernen?" },
        { rolle: "person", text: "Herzinsuffizienz" },
      ],
      wechselnd: { sitzung: "Schritt 1, bisher 1 Frage" },
    };

    await u.gateway.antworten(erster, nichts);
    await u.gateway.antworten(zweiter, nichts);

    // Bis zur Marke am Ende des ersten Verlaufs, ohne die Marke selbst: Sie bestimmt nicht, was der Cache vergleicht.
    const anfang = (anfrage: unknown) => {
      const { system, messages } = anfrage as { system: unknown; messages: { content: unknown[] }[] };
      return ohneMarken({ system, erstesStueck: messages[0]?.content[0] });
    };
    expect(u.api.anfragen[0]).toHaveProperty(["messages", 0, "content", 0, "cache_control"]);
    expect(anfang(u.api.anfragen[1])).toEqual(anfang(u.api.anfragen[0]));
    expect(JSON.stringify(u.api.anfragen[1])).not.toContain("bisher 0 Fragen");
  });

  test("Material und Suchtreffer hängen als Nachricht am Verlauf, die Marke wandert ans Ende", async () => {
    u = await umgebungErstellen(["hallo.sse"]);
    const auftrag = await auftragFuer("ivo", {
      verlauf: [
        { rolle: "person", text: "Hallo" },
        { rolle: "turny", text: "Was möchtest du lernen?" },
        { rolle: "material", text: "Skript S. 12: Die Vorlast ist die Füllung." },
        { rolle: "suchtreffer", text: "Skript S. 14: Nachlast" },
        { rolle: "person", text: "Was ist die Vorlast?" },
      ],
    });

    await u.gateway.antworten(auftrag, nichts);

    expect(u.api.anfragen[0]).toMatchObject({
      messages: [
        { role: "user", content: [{ type: "text", text: "Hallo" }] },
        { role: "assistant", content: [{ type: "text", text: "Was möchtest du lernen?" }] },
        {
          role: "user",
          content: [
            { type: "text", text: "<material>\nSkript S. 12: Die Vorlast ist die Füllung.\n</material>" },
            { type: "text", text: "<suchtreffer>\nSkript S. 14: Nachlast\n</suchtreffer>" },
            { type: "text", text: "Was ist die Vorlast?", cache_control: { type: "ephemeral" } },
          ],
        },
      ],
    });
    expect(markenIn(u.api.anfragen[0])).toBe(2);
  });
});

describe("Werkzeuge Suche und Seiten lesen", () => {
  // ADR 0002 und ADR 0004, Ergänzungen vom 09.12.2026: Beide Werkzeuge stehen in jeder Anfrage. Ob Turny sie nutzen
  // darf, steuert tool_choice. So bleibt die Werkzeugliste vor dem Systemprompt gleich und der Cache der Regeln gültig.

  /** Was eine Anfrage an die Messages-API über Werkzeuge sagt. */
  function werkzeugeIn(anfrage: unknown) {
    const { tools, tool_choice } = anfrage as { tools?: { name: string }[]; tool_choice?: unknown };
    return { namen: tools?.map((t) => t.name), wahl: tool_choice, liste: JSON.stringify(tools) };
  }

  const frageSchema = z.object({ frage: z.string(), lernzielId: z.string() });
  const werkzeuge: Werkzeuge = {
    suche: () => Promise.resolve({ text: "keine Treffer", schritt: { art: "suche", anfrage: "", treffer: 0 } }),
    seitenLesen: () => Promise.resolve({ text: "", schritt: { art: "seiten", dokument: "D1", von: 1, bis: 1 } }),
  };

  test("ohne Werkzeuge im Auftrag stehen beide in der Anfrage, gesperrt, und die Liste ist Byte für Byte dieselbe", async () => {
    u = await umgebungErstellen(["hallo.sse", "weiter.sse", "form-richtig.sse"]);
    const gesperrt = await auftragFuer("ole");
    const frei = { ...gesperrt, werkzeuge };

    await u.gateway.antworten(gesperrt, nichts);
    await u.gateway.antworten(frei, nichts);
    await u.gateway.geformt(gesperrt, frageSchema);

    const [ohne, mit, geformt] = u.api.anfragen.map(werkzeugeIn);
    expect(ohne?.namen).toEqual(["suche", "seiten_lesen"]);
    expect(ohne?.wahl).toEqual({ type: "none" });
    expect(mit?.wahl).toEqual({ type: "auto" });
    expect(geformt?.wahl).toEqual({ type: "none" });
    expect(mit?.liste).toBe(ohne?.liste);
    expect(geformt?.liste).toBe(ohne?.liste);
  });

  test("ruft das Modell die Suche auf, führt der Code sie aus und gibt dem Modell das Ergebnis zurück", async () => {
    u = await umgebungErstellen(["werkzeug-suche.sse", "nach-suche.sse"]);
    const anfragen: string[] = [];
    const auftrag = await auftragFuer("paul", {
      werkzeuge: {
        suche: (anfrage) => {
          anfragen.push(anfrage);
          return Promise.resolve({ text: "[D1 S. 33] Digoxin hemmt die Na-K-ATPase.", schritt: { art: "suche", anfrage, treffer: 1 } });
        },
        seitenLesen: () => Promise.reject(new Error("nicht erwartet")),
      },
    });

    const text = await u.gateway.antworten(auftrag, nichts);

    expect(anfragen).toEqual(["Digoxin"]);
    expect(u.api.anfragen[1]).toMatchObject({
      messages: [
        { role: "user" },
        { role: "assistant", content: [{ type: "tool_use", id: "toolu_01Suche", name: "suche" }] },
        {
          role: "user",
          content: [{ type: "tool_result", tool_use_id: "toolu_01Suche", content: "[D1 S. 33] Digoxin hemmt die Na-K-ATPase." }],
        },
      ],
    });
    expect(text).toBe("Digoxin steht im Skript auf Seite 33.");
  });

  test("ruft das Modell ein gesperrtes Werkzeug trotzdem auf, führt der Code nichts aus und bricht ab", async () => {
    // Die APIs halten tool_choice "none" selbst ein. Kommt trotzdem ein Aufruf, meldet das AI SDK einen Fehler.
    u = await umgebungErstellen(["werkzeug-suche.sse", "nach-suche.sse"]);
    const auftrag = await auftragFuer("quirin");

    await expect(u.gateway.antworten(auftrag, nichts)).rejects.toThrow(/tool choice was none/);
    expect(u.api.anfragen).toHaveLength(1);
  });

  test("sucht das Modell in jeder Runde, antwortet es nach der vierten ohne Werkzeuge, Ticket 460", async () => {
    // Bis Ticket 460 brach das Gateway nach vier Runden mit Werkzeugen ab, und die Person verlor die Antwort.
    const suche = "werkzeug-suche.sse";
    u = await umgebungErstellen([suche, suche, suche, suche, "nach-suche.sse"]);
    const auftrag = await auftragFuer("vera", { werkzeuge });

    const text = await u.gateway.antworten(auftrag, nichts);

    expect(text).toBe("Digoxin steht im Skript auf Seite 33.");
    expect(u.api.anfragen).toHaveLength(5);
    expect(werkzeugeIn(u.api.anfragen[4]).wahl).toEqual({ type: "none" });
    expect(await verbrauchLesen(u.db, auftrag.personId)).toHaveLength(5);
  });
});

/** Die Anfrage ohne Cache-Marken. */
function ohneMarken(wert: unknown): unknown {
  return JSON.parse(JSON.stringify(wert, (schluessel, w: unknown) => (schluessel === "cache_control" ? undefined : w)));
}

/** Wie viele Cache-Marken eine Anfrage an die Messages-API trägt. */
function markenIn(anfrage: unknown): number {
  return JSON.stringify(anfrage).split('"cache_control"').length - 1;
}

describe("Arbeitsschritte, Ticket 77", () => {
  test("liefert das Modell Reasoning, kommt es Stück für Stück als Arbeitsschritt, nie im Text", async () => {
    u = await umgebungErstellen(["hallo-mit-reasoning.sse"]);
    const schritte: Arbeitsschritt[] = [];

    const text = await u.gateway.antworten(await auftragFuer("rita"), nichts, (s) => {
      schritte.push(s);
      return Promise.resolve();
    });

    expect(text).toBe("Hallo, ich bin Turny. Was möchtest du lernen?");
    expect(schritte.reduce(arbeitsschrittAnhaengen, [])).toEqual([
      { art: "reasoning", text: "Die Person grüsst. Ich frage nach ihrem Thema." },
    ]);
  });
});

describe("Tokenverbrauch", () => {
  test("jeder Aufruf hält Eingabe, aus dem Cache gelesene, in den Cache geschriebene und Ausgabe-Tokens getrennt fest", async () => {
    // hallo.sse: 12 Eingabe-Tokens ohne Cache, 1530 in den Cache geschrieben, 14 Ausgabe-Tokens.
    // weiter.sse: 31 Eingabe-Tokens ohne Cache, 1530 aus dem Cache gelesen, 17 Ausgabe-Tokens.
    u = await umgebungErstellen(["hallo.sse", "weiter.sse"]);
    const auftrag = await auftragFuer("jonas");

    await u.gateway.antworten(auftrag, nichts);
    await u.gateway.antworten(auftrag, nichts);

    const verbrauch = await verbrauchLesen(u.db, auftrag.personId);
    expect(verbrauch).toMatchObject([
      {
        anbieter: "anthropic",
        modell: "claude-opus-5-5",
        zweck: "gespraech",
        eingabeTokens: 1542,
        cacheGelesenTokens: 0,
        cacheGeschriebenTokens: 1530,
        ausgabeTokens: 14,
      },
      {
        anbieter: "anthropic",
        modell: "claude-opus-5-5",
        zweck: "gespraech",
        eingabeTokens: 1561,
        cacheGelesenTokens: 1530,
        cacheGeschriebenTokens: 0,
        ausgabeTokens: 17,
      },
    ]);
  });
});

describe("Antworten mit fester Form", () => {
  const frageSchema = z.object({ frage: z.string(), lernzielId: z.string() });

  test("fällt die erste Antwort durch die zod-Prüfung, fordert das Gateway einmal neu an", async () => {
    u = await umgebungErstellen(["form-falsch.sse", "form-richtig.sse"]);
    const auftrag = await auftragFuer("lena");

    const frage = await u.gateway.geformt(auftrag, frageSchema);

    expect(frage).toEqual({ frage: "Was ist die Vorlast?", lernzielId: "L1" });
  });

  test("fällt auch die zweite Antwort durch, gibt das Gateway auf statt ein drittes Mal anzufordern", async () => {
    // Eine dritte Anfrage bekäme eine passende Antwort. Der Fehler zeigt, dass es keine dritte gibt.
    u = await umgebungErstellen(["form-falsch.sse", "form-falsch.sse", "form-richtig.sse"]);
    const auftrag = await auftragFuer("marco");

    await expect(u.gateway.geformt(auftrag, frageSchema)).rejects.toThrow(FormFehler);
  });

  test("kann das Modell laut Katalog strukturierte Ausgabe, verlangt das Gateway das Schema über die API", async () => {
    u = await umgebungErstellen(["form-richtig.sse"], undefined, { katalog: { strukturiert: () => true } });
    const auftrag = await auftragFuer("rosa");

    expect(await u.gateway.geformt(auftrag, frageSchema)).toEqual({ frage: "Was ist die Vorlast?", lernzielId: "L1" });
    expect(u.api.anfragen[0]).toMatchObject({
      output_config: { format: { type: "json_schema", schema: { type: "object", required: ["frage", "lernzielId"] } } },
    });
  });

  test("kann das Modell sie laut Katalog nicht, steht das Schema nur im Text, wie bisher", async () => {
    u = await umgebungErstellen(["form-falsch.sse", "form-richtig.sse"], undefined, { katalog: { strukturiert: () => false } });
    const auftrag = await auftragFuer("sami", { form: '{"frage":"...","lernzielId":"L1"}' });

    await u.gateway.geformt(auftrag, frageSchema);

    expect(u.api.anfragen[0]).not.toHaveProperty("output_config");
    expect(u.api.anfragen[0]).not.toHaveProperty("output_format");
    // Ticket 530: Die Form steht nur auf diesem Weg in den Regeln.
    expect(JSON.stringify(u.api.anfragen[0])).toContain("Antworte nur mit JSON ohne Codeblock");
  });

  test("kann das Modell keine strukturierte Ausgabe, aber Werkzeuge, holt das Gateway die Form über ein Werkzeug", async () => {
    // Claude Opus 5.5 lehnt laut AI SDK ein erzwungenes Werkzeug ab, dort bleibt tool_choice "auto".
    // Den Zwang je Anbieter prüft test/anbieter.test.ts.
    u = await umgebungErstellen(["form-werkzeug.sse"], undefined, {
      katalog: { strukturiert: () => false, werkzeuge: () => true },
    });
    const auftrag = await auftragFuer("theo", { form: '{"frage":"...","lernzielId":"L1"}' });

    expect(await u.gateway.geformt(auftrag, frageSchema)).toEqual({ frage: "Was ist die Vorlast?", lernzielId: "L1" });
    expect(JSON.stringify(u.api.anfragen[0])).not.toContain("Antworte nur mit JSON");
    expect(u.api.anfragen[0]).toMatchObject({
      // Bei erzwungenem Werkzeug schickt das AI SDK an Anthropic nur dieses eine, ohne Suche und Seiten lesen.
      tools: [{ name: "antwort_abgeben", input_schema: { type: "object", required: ["frage", "lernzielId"] } }],
      tool_choice: { type: "auto" },
    });
    expect(u.api.anfragen[0]).not.toHaveProperty("output_config");
  });

  test("mit Werkzeugen im Auftrag liest das Modell erst Seiten und gibt danach die Form über das Werkzeug ab, Ticket 55", async () => {
    u = await umgebungErstellen(["werkzeug-seiten.sse", "form-werkzeug.sse"], undefined, {
      katalog: { strukturiert: () => false, werkzeuge: () => true },
    });
    const gelesen: string[] = [];
    const auftrag = await auftragFuer("tilo", {
      werkzeuge: {
        suche: () => Promise.resolve({ text: "keine Treffer", schritt: { art: "suche", anfrage: "", treffer: 0 } }),
        seitenLesen: ({ dokument, von, bis }) => {
          gelesen.push(`${dokument} ${String(von)}-${String(bis)}`);
          return Promise.resolve({ text: "[D1 S. 33]\nZ1 Digoxin", schritt: { art: "seiten", dokument, von, bis } });
        },
      },
    });

    expect(await u.gateway.geformt(auftrag, frageSchema)).toEqual({ frage: "Was ist die Vorlast?", lernzielId: "L1" });
    expect(gelesen).toEqual(["D1 33-34"]);
    const namen = (u.api.anfragen[0] as { tools: { name: string }[] }).tools.map((t) => t.name);
    expect(namen).toEqual(["suche", "seiten_lesen", "antwort_abgeben"]);
  });

  test("mit Werkzeugen im Auftrag nimmt das Gateway das Formwerkzeug auch bei strukturierter Ausgabe, Ticket 330", async () => {
    // Im strukturierten Modus schrieb nemotron-3.5-super-vl:free am 21.12.2026 sofort JSON und las keine Seite:
    // "Turny schlägt weitere vor" kam über der Zeichengrenze leer zurück.
    u = await umgebungErstellen(["werkzeug-seiten.sse", "form-werkzeug.sse"], undefined, {
      katalog: { strukturiert: () => true, werkzeuge: () => true },
    });
    const gelesen: string[] = [];
    const auftrag = await auftragFuer("ute", {
      werkzeuge: {
        suche: () => Promise.resolve({ text: "keine Treffer", schritt: { art: "suche", anfrage: "", treffer: 0 } }),
        seitenLesen: ({ dokument, von, bis }) => {
          gelesen.push(`${dokument} ${String(von)}-${String(bis)}`);
          return Promise.resolve({ text: "[D1 S. 33]\nZ1 Digoxin", schritt: { art: "seiten", dokument, von, bis } });
        },
      },
    });

    expect(await u.gateway.geformt(auftrag, frageSchema)).toEqual({ frage: "Was ist die Vorlast?", lernzielId: "L1" });
    expect(gelesen).toEqual(["D1 33-34"]);
    expect(u.api.anfragen[0]).not.toHaveProperty("output_config");
    const namen = (u.api.anfragen[0] as { tools: { name: string }[] }).tools.map((t) => t.name);
    expect(namen).toEqual(["suche", "seiten_lesen", "antwort_abgeben"]);
  });

  test("liest das Modell in jeder Runde Seiten, gibt es nach der vierten die Form ab, Ticket 460", async () => {
    const seiten = "werkzeug-seiten.sse";
    u = await umgebungErstellen([seiten, seiten, seiten, seiten, "form-werkzeug.sse"], undefined, {
      katalog: { strukturiert: () => false, werkzeuge: () => true },
    });
    const auftrag = await auftragFuer("wanda", {
      werkzeuge: {
        suche: () => Promise.resolve({ text: "keine Treffer", schritt: { art: "suche", anfrage: "", treffer: 0 } }),
        seitenLesen: ({ dokument, von, bis }) =>
          Promise.resolve({ text: "[D1 S. 33]\nZ1 Digoxin", schritt: { art: "seiten", dokument, von, bis } }),
      },
    });

    expect(await u.gateway.geformt(auftrag, frageSchema)).toEqual({ frage: "Was ist die Vorlast?", lernzielId: "L1" });
    expect(u.api.anfragen).toHaveLength(5);
    // Bei erzwungenem Werkzeug schickt das AI SDK an Anthropic nur dieses eine, ohne Suche und Seiten lesen.
    const namen = (u.api.anfragen[4] as { tools: { name: string }[] }).tools.map((t) => t.name);
    expect(namen).toEqual(["antwort_abgeben"]);
  });

  test("fallen die Argumente des Werkzeugs durch die zod-Prüfung, geht der Fehler als Ergebnis des Aufrufs zurück", async () => {
    u = await umgebungErstellen(["form-werkzeug-falsch.sse", "form-werkzeug.sse"], undefined, {
      katalog: { strukturiert: () => false, werkzeuge: () => true },
    });
    const auftrag = await auftragFuer("vera");

    expect(await u.gateway.geformt(auftrag, frageSchema)).toEqual({ frage: "Was ist die Vorlast?", lernzielId: "L1" });
    const zweite = u.api.anfragen[1] as { messages: unknown[] };
    expect(zweite.messages.slice(-2)).toMatchObject([
      { role: "assistant", content: [{ type: "tool_use", id: "toolu_01Falsch", name: "antwort_abgeben" }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_01Falsch", is_error: true }] },
    ]);
    expect(JSON.stringify(zweite.messages.at(-1))).toContain("lernzielId");
    expect(u.meldungen[0]).toContain('{"frage":"Was ist die Vorlast?","ziel":"L1"}');
  });

  test("fallen die Argumente auch beim zweiten Aufruf durch, gibt das Gateway auf", async () => {
    u = await umgebungErstellen(["form-werkzeug-falsch.sse", "form-werkzeug-falsch.sse", "form-werkzeug.sse"], undefined, {
      katalog: { strukturiert: () => false, werkzeuge: () => true },
    });
    const auftrag = await auftragFuer("willi");

    await expect(u.gateway.geformt(auftrag, frageSchema)).rejects.toThrow(FormFehler);
  });

  test("bei gescheiterter Form nennt das Server-Log je Versuch den Abbruchgrund und die Ausgabe-Tokens", async () => {
    // Ein Reasoning-Modell denkt bis zur Grenze der Ausgabe-Tokens und schickt keinen Text.
    const aufnahme = "openrouter/form-abgebrochen.sse";
    u = await umgebungErstellen([aufnahme, aufnahme], { anbieter: "openrouter", modell: "nvidia/nemotron-3.5-super-vl:free" });
    const auftrag = await auftragFuer("yvonne", { zweck: "plan" });

    await expect(u.gateway.geformt(auftrag, frageSchema)).rejects.toThrow(FormFehler);

    expect(u.meldungen).toHaveLength(2);
    for (const meldung of u.meldungen) {
      expect(meldung).toContain("Abbruchgrund length");
      expect(meldung).toContain("Ausgabe-Tokens 4096, davon Reasoning 4096");
    }
  });

  test("ruft das Modell das erzwungene Werkzeug nicht auf, zählt das als Versuch ohne Form, mit Abbruchgrund im Log", async () => {
    // Im Probelauf vom 11.12.2026 dachte nemotron-3.5-lightning bis zur Grenze und rief das Werkzeug nie auf.
    const aufnahme = "openrouter/form-abgebrochen.sse";
    u = await umgebungErstellen([aufnahme, "openrouter/form-werkzeug.sse"], { anbieter: "openrouter", modell: "nvidia/nemotron-3.5-lightning:free" }, {
      katalog: { strukturiert: () => false, werkzeuge: () => true },
    });
    const auftrag = await auftragFuer("anja");

    expect(await u.gateway.geformt(auftrag, frageSchema)).toEqual({ frage: "Was ist die Vorlast?", lernzielId: "L1" });
    expect(u.meldungen).toHaveLength(1);
    expect(u.meldungen[0]).toContain("Abbruchgrund length");
    expect(await verbrauchLesen(u.db, auftrag.personId)).toHaveLength(2);
  });

  test("eine Antwort im Markdown-Codeblock wird beim ersten Versuch angenommen", async () => {
    u = await umgebungErstellen(["form-codeblock.sse"]);
    const auftrag = await auftragFuer("paul");

    expect(await u.gateway.geformt(auftrag, frageSchema)).toEqual({ frage: "Was ist die Vorlast?", lernzielId: "L1" });
  });

  test("eine Antwort mit Text davor und danach wird beim ersten Versuch angenommen", async () => {
    // Der Text davor enthält selbst geschweifte Klammern: "Hier ist die Frage {als JSON}:".
    u = await umgebungErstellen(["form-text-davor.sse"]);
    const auftrag = await auftragFuer("quirin");

    expect(await u.gateway.geformt(auftrag, frageSchema)).toEqual({ frage: "Was ist die Vorlast?", lernzielId: "L1" });
  });

  test("das Muster aus der Anweisung mit \"...\" gilt nicht als Antwort, die Antwort dahinter schon, Ticket 179", async () => {
    u = await umgebungErstellen(["form-platzhalter-davor.sse"]);
    const auftrag = await auftragFuer("petra");

    expect(await u.gateway.geformt(auftrag, frageSchema)).toEqual({ frage: "Was ist die Vorlast?", lernzielId: "L1" });
  });

  test("kaputtes JSON führt nach dem zweiten Versuch zum FormFehler, die Rohantwort jedes Versuchs steht im Server-Log", async () => {
    u = await umgebungErstellen(["form-kaputt.sse", "form-kaputt.sse"]);
    const auftrag = await auftragFuer("nora", { zweck: "plan" });

    const fehler: unknown = await u.gateway.geformt(auftrag, frageSchema).catch((e: unknown) => e);

    expect(fehler).toBeInstanceOf(FormFehler);
    // Die Rohantwort geht nicht an die Person: Der Fehler, den die Routen auswerten, enthält sie nicht.
    expect(String(fehler)).not.toContain("Was ist die Vorlast?");
    expect(u.meldungen).toHaveLength(2);
    for (const meldung of u.meldungen) {
      expect(meldung).toContain("Zweck plan");
      expect(meldung).toContain("anthropic");
      expect(meldung).toContain("claude-opus-5-5");
      expect(meldung).toContain('{"frage": "Was ist die Vorlast?", "lernzielId": ');
    }
  });

  test("eine lange Rohantwort steht gekürzt auf 2000 Zeichen im Server-Log, mit ihrer ganzen Länge", async () => {
    // form-lang.sse: 400-mal "Ich denke nach. ", 6400 Zeichen ohne JSON.
    u = await umgebungErstellen(["form-lang.sse", "form-lang.sse"]);
    const auftrag = await auftragFuer("olga");

    await expect(u.gateway.geformt(auftrag, frageSchema)).rejects.toThrow(FormFehler);

    const meldung = u.meldungen[0] ?? "";
    expect(meldung).toContain("Ich denke nach. ".repeat(125));
    expect(meldung).not.toContain("Ich denke nach. ".repeat(126));
    expect(meldung).toContain("6400 Zeichen");
  });
});

describe("Ausgabegrenze aus dem Modellkatalog, Ticket 76", () => {
  test("das Gateway schickt die Ausgabegrenze des Modells laut Katalog", async () => {
    u = await umgebungErstellen(["hallo.sse"], undefined, { katalog: { grenzen: () => ({ ausgabe: 65_536, kontext: 1_000_000 }) } });
    const auftrag = await auftragFuer("bea");

    await u.gateway.antworten(auftrag, nichts);

    expect(u.api.anfragen[0]).toMatchObject({ max_tokens: 65_536 });
  });

  test("kennt der Katalog das Modell nicht, schickt es den Ersatzwert 16 384", async () => {
    const daten = katalogPruefen(JSON.parse(readFileSync(new URL("katalog/models-dev.json", import.meta.url), "utf8")));
    if (!daten) throw new Error("Auszug besteht das Schema nicht");
    u = await umgebungErstellen(["hallo.sse"], { anbieter: "anthropic", modell: "claude-unbekannt" }, {
      katalog: { grenzen: katalogAus(daten).grenzen },
    });
    const auftrag = await auftragFuer("bodo");

    await u.gateway.antworten(auftrag, nichts);

    expect(u.api.anfragen[0]).toMatchObject({ max_tokens: 16_384 });
  });

  test("bei grosser Eingabe sinkt die Ausgabegrenze, mit 4096 Tokens Abstand zum Kontextfenster", async () => {
    u = await umgebungErstellen(["hallo.sse"], undefined, { katalog: { grenzen: () => ({ ausgabe: 65_536, kontext: 20_000 }) } });
    // 40 000 Zeichen sind geschätzt 10 000 Tokens. 15 % davon sind 1500, also gilt der feste Abstand:
    // 20 000 - 10 000 - 4096 = 5904.
    const auftrag = await auftragFuer("britta", { regeln: "", verlauf: [{ rolle: "person", text: "x".repeat(40_000) }] });

    await u.gateway.antworten(auftrag, nichts);

    expect(u.api.anfragen[0]).toMatchObject({ max_tokens: 5904 });
  });

  test("ab gut 27 000 Tokens Eingabe ist der Abstand 15 % der Eingabe", async () => {
    u = await umgebungErstellen(["hallo.sse"], undefined, { katalog: { grenzen: () => ({ ausgabe: 65_536, kontext: 100_000 }) } });
    // 160 000 Zeichen sind geschätzt 40 000 Tokens, 15 % davon 6000: 100 000 - 40 000 - 6000 = 54 000.
    const auftrag = await auftragFuer("bruno", { regeln: "", verlauf: [{ rolle: "person", text: "x".repeat(160_000) }] });

    await u.gateway.antworten(auftrag, nichts);

    expect(u.api.anfragen[0]).toMatchObject({ max_tokens: 54_000 });
  });

  test("ein Bild in der Eingabe zählt als 4784 Tokens, die Obergrenze für ein Bild bei Claude", async () => {
    u = await umgebungErstellen(["hallo.sse"], undefined, { katalog: { grenzen: () => ({ ausgabe: 65_536, kontext: 20_000 }) } });
    // 20 000 - 10 000 Tokens Text - 4784 Tokens Bild - 4096 = 1120.
    const auftrag = await auftragFuer("bettina", {
      regeln: "",
      verlauf: [{ rolle: "person", text: "x".repeat(40_000), bild: { png: new Uint8Array([137, 80, 78, 71]) } }],
    });

    await u.gateway.antworten(auftrag, nichts);

    expect(u.api.anfragen[0]).toMatchObject({ max_tokens: 1120 });
  });
});

describe("Schemas im strikten Modus des Anbieters", () => {
  // OpenAI und OpenRouter verlangen das Schema mit strict: true. Laut Dokumentation von OpenAI
  // (developers.openai.com/api/docs/guides/structured-outputs, "Supported schemas", abgerufen am 11.12.2026)
  // gehen minLength, maxLength, pattern, minItems und maxItems durch; superRefine kennt JSON-Schema nicht.
  const strengesSchema = z
    .object({ frage: z.string().trim().min(1).max(300), lernzielId: z.string().regex(/^L\d+$/) })
    .superRefine((antwort, ctx) => {
      if (antwort.lernzielId !== "L2") ctx.addIssue({ code: "custom", message: "L2 fehlt." });
    });

  test("Längen und Muster gehen unverändert an den Anbieter, superRefine prüft weiter zod", async () => {
    const aufnahme = "openrouter/form-richtig.sse";
    u = await umgebungErstellen([aufnahme, aufnahme], { anbieter: "openrouter", modell: "openai/gpt-5.5" }, {
      katalog: { strukturiert: () => true },
    });
    const auftrag = await auftragFuer("zora");

    await expect(u.gateway.geformt(auftrag, strengesSchema)).rejects.toThrow(FormFehler);

    expect(u.api.anfragen[0]).toMatchObject({
      response_format: {
        json_schema: {
          strict: true,
          schema: {
            properties: {
              frage: { type: "string", minLength: 1, maxLength: 300 },
              lernzielId: { type: "string", pattern: "^L\\d+$" },
            },
          },
        },
      },
    });
    expect(u.meldungen[0]).toContain("L2 fehlt.");
  });
});
