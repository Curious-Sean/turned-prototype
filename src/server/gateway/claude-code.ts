import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { APICallError, type LanguageModel } from "ai";
import { z } from "zod";
import { programmUmgebung } from "./claude-code-cli";
import type { Modellkatalog } from "./katalog";

// Claude Code als Sprachmodell hinter dem Gateway (Ticket 466, ADR 0012). Jeder Aufruf startet das unveränderte Programm
// `claude` einmal, mit eigenem Prompt, ohne dessen Werkzeuge, und liest seine Antwort als Stream. Der Verlauf kommt immer
// aus turned, die CLI speichert keine Session.
//
// Werkzeuge: Die CLI ruft Werkzeuge nur über MCP auf, ein Protokoll für Werkzeuge ausserhalb des Programms. turned
// bietet ihr darum die Werkzeuge der Anfrage auf einem Server an, der nur auf diesem Rechner und nur für diesen Aufruf
// läuft. Er führt nichts aus: Sobald das Modell seine Aufrufe geschrieben hat, beendet turned das Programm und gibt sie
// ans AI SDK. Ausführung, Rundenzahl und Prüfung bleiben so an derselben Stelle wie bei den anderen Anbietern. Die
// nächste Runde startet das Programm neu, mit den Ergebnissen im Verlauf.

type Modell = Extract<Exclude<LanguageModel, string>, { specificationVersion: "v4" }>;
type Anfrage = Parameters<Modell["doStream"]>[0];
type Teil = Awaited<ReturnType<Modell["doStream"]>>["stream"] extends ReadableStream<infer T> ? T : never;
type Funktion = Extract<NonNullable<Anfrage["tools"]>[number], { type: "function" }>;

/** Name des MCP-Servers. Die CLI nennt ein Werkzeug dem Modell als "mcp__turned__<name>". */
const MCP_NAME = "turned";
const VORSILBE = `mcp__${MCP_NAME}__`;

/**
 * Was das Gateway über die Modelle der CLI wissen muss. Die Kurznamen wie "opus" stehen in keinem Katalog, und die CLI
 * nennt keinen Preis. `kontext` und `ausgabe`: vorsichtige Werte, die CLI setzt ihre Grenzen selbst.
 */
export const CLAUDE_CODE_KATALOG: Pick<Modellkatalog, "preis" | "strukturiert" | "werkzeuge" | "grenzen" | "ton" | "bilder"> = {
  preis: () => undefined,
  strukturiert: () => false,
  werkzeuge: () => true,
  grenzen: () => ({ ausgabe: 32_000, kontext: 200_000 }),
  ton: () => false,
  bilder: () => true,
};

/** Ein Fehler der CLI, in der Art, an der das Gateway "Kontext zu lang" und abgelehnte Bilder erkennt. */
function cliFehler(meldung: string, status?: number): APICallError {
  return new APICallError({
    message: `Claude Code: ${meldung}`,
    url: "claude",
    requestBodyValues: {},
    isRetryable: false,
    ...(status === undefined ? {} : { statusCode: status }),
  });
}

type Block =
  | { type: "text"; text: string }
  | { type: "image"; source: { type: "base64"; media_type: string; data: string } };

/** Tags des Protokolls im Text einer Nachricht wirken nicht: Sonst könnte ein Dokument eine Nachricht vortäuschen. */
function ohneTags(text: string): string {
  return text.replace(/<(\/?(?:nachricht|werkzeugaufruf|werkzeugergebnis)\b)/gi, "‹$1");
}

const PROTOKOLL =
  "Das Gespräch steht in der Nachricht als Protokoll, ältester Eintrag zuerst: <nachricht von=\"person\"> ist von der Person, " +
  "<nachricht von=\"dir\"> hast du geschrieben, <werkzeugaufruf> hast du gemacht, <werkzeugergebnis> kam darauf zurück. " +
  "Antworte auf das Ende des Protokolls. Deine Antwort besteht nur aus dem Text, den die Person lesen soll.";

/**
 * Der Prompt des AI SDK in der Form der CLI: Systemprompt und eine einzige Nachricht der Person. Die CLI nimmt keinen
 * fremden Verlauf an, darum steht ein Gespräch mit mehr als einer Nachricht als Protokoll in dieser Nachricht.
 */
export function anfrageFuerCli(prompt: Anfrage["prompt"]): { system: string; inhalt: Block[] } {
  const system = prompt.flatMap((m) => (m.role === "system" ? [m.content] : []));
  const gespraech = prompt.filter((m) => m.role !== "system");
  const inhalt: Block[] = [];
  const text = (t: string) => {
    if (t !== "") inhalt.push({ type: "text", text: t });
  };
  const alsProtokoll = gespraech.length > 1;
  const wort = (t: string) => (alsProtokoll ? ohneTags(t) : t);
  for (const m of gespraech) {
    if (m.role === "tool") {
      for (const teil of m.content) {
        if (teil.type !== "tool-result") continue;
        const { output } = teil;
        const ergebnis = output.type === "text" || output.type === "error-text" ? output.value : JSON.stringify("value" in output ? output.value : output);
        text(`<werkzeugergebnis name="${teil.toolName}" id="${teil.toolCallId}">\n${wort(ergebnis)}\n</werkzeugergebnis>`);
      }
      continue;
    }
    if (alsProtokoll) text(`<nachricht von="${m.role === "user" ? "person" : "dir"}">`);
    for (const teil of m.content) {
      if (teil.type === "text") text(wort(teil.text));
      else if (teil.type === "tool-call") {
        text(`<werkzeugaufruf name="${teil.toolName}" id="${teil.toolCallId}">\n${wort(JSON.stringify(teil.input))}\n</werkzeugaufruf>`);
      } else if (teil.type === "file") {
        if (teil.data.type !== "data" || !teil.mediaType.startsWith("image/")) throw cliFehler(`Dateien der Art ${teil.mediaType} gehen nicht an Claude Code`);
        const daten = typeof teil.data.data === "string" ? teil.data.data : Buffer.from(teil.data.data).toString("base64");
        inhalt.push({ type: "image", source: { type: "base64", media_type: teil.mediaType, data: daten } });
      }
    }
    if (alsProtokoll) text("</nachricht>");
  }
  return { system: [...system, ...(alsProtokoll ? [PROTOKOLL] : [])].join("\n\n"), inhalt };
}

/**
 * Die Werkzeuge, die das Modell in dieser Runde sieht, und der Satz, der den Zwang ersetzt: Die CLI kennt kein
 * `tool_choice`. Ruft das Modell trotzdem nichts auf, behandelt das Gateway die Antwort wie bei jedem anderen Anbieter.
 */
export function werkzeugeFuerCli({ tools = [], toolChoice }: Pick<Anfrage, "tools" | "toolChoice">): { liste: Funktion[]; zwang: string } {
  const alle = tools.filter((t): t is Funktion => t.type === "function");
  if (toolChoice?.type === "none") return { liste: [], zwang: "" };
  if (toolChoice?.type === "tool") {
    const { toolName } = toolChoice;
    return { liste: alle.filter((t) => t.name === toolName), zwang: `Gib deine ganze Antwort als einen Aufruf des Werkzeugs ${toolName} ab.` };
  }
  return { liste: alle, zwang: toolChoice?.type === "required" ? "Beende jede deiner Nachrichten mit einem Werkzeugaufruf." : "" };
}

const mcpSchema = z.object({ id: z.union([z.string(), z.number()]).optional(), method: z.string(), params: z.unknown().optional() });
const MCP_VERSION = "2025-06-18";

/**
 * Der MCP-Server eines Aufrufs, nur auf 127.0.0.1 und nur mit `token`. Er nennt die Werkzeuge. Einen Aufruf lässt er
 * offen, bis turned das Programm beendet.
 */
async function werkzeugServer(liste: Funktion[], token: string): Promise<{ server: Server; url: string }> {
  const server = createServer((anfrage, antwort) => {
    if (anfrage.headers.authorization !== `Bearer ${token}`) {
      antwort.writeHead(401).end();
      return;
    }
    if (anfrage.method !== "POST") {
      antwort.writeHead(405).end();
      return;
    }
    const stuecke: Buffer[] = [];
    anfrage.on("data", (s: Buffer) => stuecke.push(s));
    anfrage.on("end", () => {
      let roh: unknown;
      try {
        roh = JSON.parse(Buffer.concat(stuecke).toString("utf8"));
      } catch {
        roh = undefined;
      }
      const geprueft = mcpSchema.safeParse(roh);
      if (!geprueft.success) {
        antwort.writeHead(400).end();
        return;
      }
      const { id, method, params } = geprueft.data;
      if (id === undefined) {
        antwort.writeHead(202).end();
        return;
      }
      const senden = (rest: object) => {
        antwort.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id, ...rest }));
      };
      if (method === "initialize") {
        const version = z.object({ protocolVersion: z.string() }).safeParse(params);
        senden({
          result: {
            protocolVersion: version.success ? version.data.protocolVersion : MCP_VERSION,
            capabilities: { tools: {} },
            serverInfo: { name: MCP_NAME, version: "1" },
          },
        });
      } else if (method === "tools/list") {
        senden({ result: { tools: liste.map((t) => ({ name: t.name, description: t.description ?? "", inputSchema: t.inputSchema })) } });
      } else if (method === "ping") senden({ result: {} });
      else if (method !== "tools/call") senden({ error: { code: -32601, message: "Unbekannte Methode" } });
    });
  });
  await new Promise<void>((fertig, scheitert) => {
    server.once("error", scheitert);
    server.listen(0, "127.0.0.1", fertig);
  });
  const adresse = server.address();
  if (adresse === null || typeof adresse === "string") throw new Error("Der Server für die Werkzeuge von Claude Code hat keinen Port");
  return { server, url: `http://127.0.0.1:${String(adresse.port)}/` };
}

/** Die eingebauten Werkzeuge der CLI fürs Web. Nur die Suche nach externer Evidenz bekommt sie (Ticket 708, ADR 0017). */
export const WEB_SUCHE = "WebSearch";
const WEB_WERKZEUGE = [WEB_SUCHE, "WebFetch"];

/**
 * Die Optionen der CLI. `ordner` enthält Systemprompt und MCP-Angaben. `wenigDenken`: Ticket 602, aus dem Auftrag.
 * `imWeb`: Der Auftrag sucht externe Evidenz.
 */
function argumente(modell: string, ordner: string, liste: Funktion[], wenigDenken: boolean, imWeb: boolean): string[] {
  const erlaubt = [...liste.map((t) => VORSILBE + t.name), ...(imWeb ? WEB_WERKZEUGE : [])];
  return [
    "-p",
    ...["--input-format", "stream-json"],
    ...["--output-format", "stream-json", "--verbose", "--include-partial-messages"],
    ...["--model", modell],
    ...["--effort", wenigDenken ? "low" : "medium"],
    ...["--system-prompt-file", path.join(ordner, "system.txt")],
    // Keine eingebauten Werkzeuge, also kein Zugriff auf Dateien, Kommandozeile oder Netz. Mit `imWeb` nur die fürs Web.
    ...["--tools", imWeb ? WEB_WERKZEUGE.join(",") : ""],
    ...["--strict-mcp-config", "--mcp-config", path.join(ordner, "mcp.json")],
    ...["--setting-sources", "user"],
    ...["--settings", JSON.stringify({ disableAllHooks: true, outputStyle: "default" })],
    "--disable-slash-commands",
    "--no-session-persistence",
    ...["--permission-mode", "default", "--permission-prompts", "none"],
    ...(erlaubt.length > 0 ? ["--allowedTools", erlaubt.join(",")] : []),
  ];
}

const verbrauchSchema = z.object({
  input_tokens: z.number().nullish(),
  cache_read_input_tokens: z.number().nullish(),
  cache_creation_input_tokens: z.number().nullish(),
  output_tokens: z.number().nullish(),
  output_tokens_details: z.object({ thinking_tokens: z.number().nullish() }).nullish(),
});
type CliVerbrauch = z.infer<typeof verbrauchSchema>;

/** Die Ereignisse der Messages-API, die turned liest. Andere übergeht es. */
const ereignisSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("message_start"), message: z.object({ id: z.string(), model: z.string(), usage: verbrauchSchema.optional() }) }),
  z.object({
    type: z.literal("content_block_start"),
    index: z.number(),
    content_block: z.looseObject({ type: z.string(), id: z.string().optional(), name: z.string().optional() }),
  }),
  z.object({
    type: z.literal("content_block_delta"),
    index: z.number(),
    delta: z.looseObject({ type: z.string(), text: z.string().optional(), thinking: z.string().optional(), partial_json: z.string().optional() }),
  }),
  z.object({ type: z.literal("content_block_stop"), index: z.number() }),
  z.object({ type: z.literal("message_delta"), delta: z.object({ stop_reason: z.string().nullish() }), usage: verbrauchSchema.optional() }),
  z.object({ type: z.literal("message_stop") }),
]);

const zeileSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("stream_event"), event: z.unknown() }),
  z.object({
    type: z.literal("result"),
    is_error: z.boolean(),
    result: z.string().optional(),
    errors: z.array(z.string()).optional(),
    api_error_status: z.number().nullish(),
  }),
]);

const GRUND = {
  end_turn: "stop",
  stop_sequence: "stop",
  tool_use: "tool-calls",
  max_tokens: "length",
  model_context_window_exceeded: "length",
  refusal: "content-filter",
} as const;

function grundAus(roh: string | undefined): (typeof GRUND)[keyof typeof GRUND] | "other" {
  return roh !== undefined && roh in GRUND ? GRUND[roh as keyof typeof GRUND] : "other";
}

/** Der Verbrauch zweier Nachrichten desselben Laufs. */
function summe(a: CliVerbrauch, b: CliVerbrauch): CliVerbrauch {
  const plus = (x: number | null | undefined, y: number | null | undefined) => (x == null && y == null ? undefined : (x ?? 0) + (y ?? 0));
  return {
    input_tokens: plus(a.input_tokens, b.input_tokens),
    cache_read_input_tokens: plus(a.cache_read_input_tokens, b.cache_read_input_tokens),
    cache_creation_input_tokens: plus(a.cache_creation_input_tokens, b.cache_creation_input_tokens),
    output_tokens: plus(a.output_tokens, b.output_tokens),
    output_tokens_details: { thinking_tokens: plus(a.output_tokens_details?.thinking_tokens, b.output_tokens_details?.thinking_tokens) },
  };
}

/** Tokens, wie das AI SDK sie zählt: Die Eingabe enthält die gelesenen und geschriebenen Cache-Tokens. */
function verbrauchAus(v: CliVerbrauch): Extract<Teil, { type: "finish" }>["usage"] {
  const zahl = (n: number | null | undefined) => n ?? undefined;
  const teile = [v.input_tokens, v.cache_read_input_tokens, v.cache_creation_input_tokens].map(zahl);
  const denken = zahl(v.output_tokens_details?.thinking_tokens);
  const ausgabe = zahl(v.output_tokens);
  return {
    inputTokens: {
      total: teile.every((n) => n === undefined) ? undefined : teile.reduce<number>((summe, n) => summe + (n ?? 0), 0),
      noCache: teile[0],
      cacheRead: teile[1],
      cacheWrite: teile[2],
    },
    outputTokens: { total: ausgabe, text: ausgabe === undefined ? undefined : ausgabe - (denken ?? 0), reasoning: denken },
  };
}

/**
 * Übersetzt die Zeilen der CLI in Teile für das AI SDK. `zeile` gibt `true` zurück, sobald die Nachricht des Modells
 * fertig ist oder ein Fehler feststeht; mehr braucht turned von diesem Lauf nicht. Ruft das Modell nur Werkzeuge fürs Web
 * auf, führt die CLI sie aus und das Modell schreibt danach eine weitere Nachricht (Ticket 708). Der Leser liest dann
 * weiter und zählt die Tokens aller Nachrichten zusammen.
 */
export function leserErstellen(senden: (teil: Teil) => void): { zeile: (text: string) => boolean } {
  const bloecke = new Map<number, { art: "text" } | { art: "denken" } | { art: "werkzeug"; id: string; name: string; json: string }>();
  let verbrauch: CliVerbrauch = {};
  let frueher: CliVerbrauch = {};
  let grund: string | undefined;
  let gezeigt = false;
  /** Die Nachricht ruft Werkzeuge fürs Web auf und keines von turned. */
  let nurWeb = false;
  let eigenes = false;

  function ereignis(roh: unknown): boolean {
    const geprueft = ereignisSchema.safeParse(roh);
    if (!geprueft.success) return false;
    const e = geprueft.data;
    switch (e.type) {
      case "message_start":
        // Die CLI beginnt nach einem Netzfehler von vorn. Hat die Person schon Text gesehen, sähe sie ihn doppelt.
        if (gezeigt) {
          senden({ type: "error", error: cliFehler("Die Verbindung brach mitten in der Antwort ab") });
          return true;
        }
        bloecke.clear();
        nurWeb = false;
        eigenes = false;
        verbrauch = e.message.usage ?? {};
        senden({ type: "response-metadata", id: e.message.id, modelId: e.message.model });
        return false;
      case "content_block_start": {
        const { type, id, name } = e.content_block;
        const nr = String(e.index);
        if (type === "text") {
          bloecke.set(e.index, { art: "text" });
          senden({ type: "text-start", id: nr });
        } else if (type === "thinking") {
          bloecke.set(e.index, { art: "denken" });
          senden({ type: "reasoning-start", id: nr });
        } else if (type === "tool_use" && id !== undefined && name !== undefined) {
          bloecke.set(e.index, { art: "werkzeug", id, name: name.startsWith(VORSILBE) ? name.slice(VORSILBE.length) : name, json: "" });
        }
        return false;
      }
      case "content_block_delta": {
        const block = bloecke.get(e.index);
        const id = String(e.index);
        if (block?.art === "text" && e.delta.text) {
          gezeigt = true;
          senden({ type: "text-delta", id, delta: e.delta.text });
        } else if (block?.art === "denken" && e.delta.thinking) {
          gezeigt = true;
          senden({ type: "reasoning-delta", id, delta: e.delta.thinking });
        } else if (block?.art === "werkzeug") block.json += e.delta.partial_json ?? "";
        return false;
      }
      case "content_block_stop": {
        const block = bloecke.get(e.index);
        const id = String(e.index);
        if (block?.art === "text") senden({ type: "text-end", id });
        else if (block?.art === "denken") senden({ type: "reasoning-end", id });
        else if (block?.art === "werkzeug") {
          gezeigt = true;
          const imWeb = WEB_WERKZEUGE.includes(block.name);
          eigenes ||= !imWeb;
          nurWeb = !eigenes;
          // Das Gateway zählt die Suchen. Ausgeführt hat sie die CLI.
          if (imWeb && block.name !== WEB_SUCHE) return false;
          senden({ type: "tool-call", toolCallId: block.id, toolName: block.name, input: block.json === "" ? "{}" : block.json, ...(imWeb ? { providerExecuted: true, dynamic: true } : {}) });
        }
        return false;
      }
      case "message_delta":
        grund = e.delta.stop_reason ?? undefined;
        verbrauch = { ...verbrauch, ...Object.fromEntries(Object.entries(e.usage ?? {}).filter(([, wert]) => wert !== null)) };
        return false;
      case "message_stop":
        verbrauch = summe(frueher, verbrauch);
        if (nurWeb) {
          frueher = verbrauch;
          gezeigt = false;
          return false;
        }
        senden({ type: "finish", finishReason: { unified: grundAus(grund), raw: grund }, usage: verbrauchAus(verbrauch) });
        return true;
    }
  }

  return {
    zeile: (text) => {
      let roh: unknown;
      try {
        roh = JSON.parse(text);
      } catch {
        return false;
      }
      const geprueft = zeileSchema.safeParse(roh);
      if (!geprueft.success) return false;
      const z = geprueft.data;
      if (z.type === "stream_event") return ereignis(z.event);
      // Ein Ergebnis vor dem Ende der Nachricht: Die CLI kam nicht bis zum Modell, etwa ohne Anmeldung.
      const meldung = [z.result, ...(z.errors ?? [])].filter((t) => t !== undefined && t !== "").join(" ");
      senden({ type: "error", error: cliFehler(meldung === "" ? "Keine Antwort erhalten" : meldung, z.api_error_status ?? undefined) });
      return true;
    },
  };
}

/** So viel der Fehlerausgabe steht höchstens in einer Meldung. */
const STDERR_HOECHSTENS = 500;

/** Ein Modell der CLI für das AI SDK. `modell`: ein Kurzname wie "opus", die CLI nimmt die neueste Fassung davon. */
export function claudeCodeModell(programm: string, modell: string): LanguageModel {
  const sprachmodell: Modell = {
    specificationVersion: "v4",
    provider: "claude-code",
    modelId: modell,
    supportedUrls: {},
    // Das Gateway und der Prüfaufruf lesen nur Streams.
    doGenerate: () => Promise.reject(new Error("Claude Code antwortet nur als Stream")),
    doStream: async ({ prompt, tools, toolChoice, abortSignal, providerOptions }) => {
      abortSignal?.throwIfAborted();
      const { system, inhalt } = anfrageFuerCli(prompt);
      const { liste, zwang } = werkzeugeFuerCli({ ...(tools ? { tools } : {}), ...(toolChoice ? { toolChoice } : {}) });
      const token = randomBytes(32).toString("hex");
      const mcp = liste.length > 0 ? await werkzeugServer(liste, token) : null;
      const ordner = await mkdtemp(path.join(tmpdir(), "turned-claude-"));
      let aufgeraeumt = false;
      const aufraeumen = async () => {
        if (aufgeraeumt) return;
        aufgeraeumt = true;
        mcp?.server.close();
        mcp?.server.closeAllConnections();
        await rm(ordner, { recursive: true, force: true, maxRetries: 5 }).catch(() => undefined);
      };
      try {
        // Leerer Arbeitsordner: Die CLI findet darin weder CLAUDE.md noch ein Projekt.
        const arbeitsordner = path.join(ordner, "leer");
        await mkdir(arbeitsordner);
        const nurFuerMich = { mode: 0o600 };
        await writeFile(path.join(ordner, "system.txt"), [system, zwang].filter((t) => t !== "").join("\n\n"), nurFuerMich);
        const server = mcp ? { [MCP_NAME]: { type: "http", url: mcp.url, headers: { Authorization: `Bearer ${token}` } } } : {};
        await writeFile(path.join(ordner, "mcp.json"), JSON.stringify({ mcpServers: server }), nurFuerMich);

        const prozess = spawn(programm, argumente(modell, ordner, liste, providerOptions?.["claude-code"]?.denktiefe === "niedrig", providerOptions?.["claude-code"]?.imWeb === true), {
          cwd: arbeitsordner,
          stdio: "pipe",
          windowsHide: true,
          // ENABLE_TOOL_SEARCH aus: Das Modell sieht die Werkzeuge sofort, statt sie erst zu suchen.
          env: { ...programmUmgebung(programm), CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1", ENABLE_TOOL_SEARCH: "false" },
        });
        const beenden = () => {
          prozess.kill();
        };
        const stream = new ReadableStream<Teil>({
          start(strom) {
            let fertig = false;
            const schliessen = () => {
              if (fertig) return;
              fertig = true;
              abortSignal?.removeEventListener("abort", abbrechen);
              strom.close();
              beenden();
            };
            const abbrechen = () => {
              if (fertig) return;
              fertig = true;
              strom.error(abortSignal?.reason);
              beenden();
            };
            abortSignal?.addEventListener("abort", abbrechen, { once: true });
            strom.enqueue({ type: "stream-start", warnings: [] });
            const leser = leserErstellen((teil) => {
              strom.enqueue(teil);
            });
            createInterface({ input: prozess.stdout }).on("line", (zeile) => {
              if (!fertig && leser.zeile(zeile)) schliessen();
            });
            let stderr = "";
            prozess.stderr.on("data", (s: Buffer) => {
              stderr = (stderr + s.toString("utf8")).slice(-STDERR_HOECHSTENS);
            });
            const scheitern = (meldung: string) => {
              if (fertig) return;
              strom.enqueue({ type: "error", error: cliFehler(meldung) });
              schliessen();
            };
            prozess.on("error", (fehler) => {
              scheitern(`Das Programm startet nicht: ${fehler.message}`);
              void aufraeumen();
            });
            prozess.on("close", (code) => {
              scheitern(`Das Programm endete ohne Antwort (Code ${String(code)}). ${stderr.trim()}`.trim());
              void aufraeumen();
            });
            // Endet das Programm vor dem Lesen, meldet "close" den Grund.
            prozess.stdin.on("error", () => undefined);
            prozess.stdin.end(`${JSON.stringify({ type: "user", message: { role: "user", content: inhalt } })}\n`);
            if (abortSignal?.aborted) abbrechen();
          },
          cancel: beenden,
        });
        return { stream };
      } catch (fehler) {
        await aufraeumen();
        throw fehler;
      }
    },
  };
  return sprachmodell;
}
