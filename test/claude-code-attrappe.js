#!/usr/bin/env node
// Nachgestellte Claude Code CLI für test/claude-code.test.ts (Ticket 466). Schreibt jeden Aufruf neben sich in
// aufrufe.jsonl und antwortet mit Zeilen, wie sie die echte Version 2.1.352 am 24.12.2026 schrieb.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";

const argv = process.argv.slice(2);
if (argv.includes("--version")) {
  console.log("2.1.352 (Claude Code)");
  process.exit(0);
}
// Ticket 684: In der Desktop-App fragt Turned "auth status". Die Attrappe ist immer angemeldet.
if (argv[0] === "auth") process.exit(0);
const nach = (name) => argv[argv.indexOf(name) + 1];
const eingabe = JSON.parse(readFileSync(0, "utf8"));
const text = eingabe.message.content.map((b) => b.text ?? `[${b.type}]`).join("\n");
const { turned } = JSON.parse(readFileSync(nach("--mcp-config"), "utf8")).mcpServers;
const mcp = async (method, headers = turned.headers) =>
  fetch(turned.url, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method }) });
const werkzeuge = turned ? (await (await mcp("tools/list")).json()).result.tools.map((t) => t.name) : [];
const ohneToken = turned ? (await mcp("tools/list", {})).status : null;
appendFileSync(
  path.join(import.meta.dirname, "aufrufe.jsonl"),
  `${JSON.stringify({ argv, text, werkzeuge, ohneToken, umgebung: Object.keys(process.env), ordner: process.cwd(), system: readFileSync(nach("--system-prompt-file"), "utf8") })}\n`,
);

const zeile = (z) => { process.stdout.write(`${JSON.stringify(z)}\n`); };
const ereignis = (event) => { zeile({ type: "stream_event", event }); };
const beginn = () => { ereignis({ type: "message_start", message: { id: "msg_1", model: "claude-opus-5-5", usage: { input_tokens: 2, cache_creation_input_tokens: 100, cache_read_input_tokens: 40 } } }); };
const ende = (stop_reason) => {
  ereignis({ type: "message_delta", delta: { stop_reason }, usage: { input_tokens: 2, cache_creation_input_tokens: 100, cache_read_input_tokens: 40, output_tokens: 7, output_tokens_details: { thinking_tokens: 0 } } });
  ereignis({ type: "message_stop" });
};
const rufen = (name, input) => {
  beginn();
  ereignis({ type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "toolu_1", name, input: {} } });
  ereignis({ type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify(input) } });
  ereignis({ type: "content_block_stop", index: 0 });
  ende("tool_use");
};

if (text.includes("OHNE ANMELDUNG")) zeile({ type: "result", subtype: "success", is_error: true, result: "Not logged in · Please run /login" });
// Ticket 708: Der Aufruf für externe Evidenz sucht mit den eingebauten Werkzeugen, so oft der Auftrag es nennt, und gibt dann ab.
else if (nach("--tools") !== "") {
  const mal = Number(/SUCHE (\d+)x/.exec(text)?.[1] ?? 1);
  for (let i = 0; i < mal; i++) rufen("WebSearch", { query: "digoxin" });
  rufen("WebFetch", { url: "https://example.org/dig", prompt: "x" });
  const antwort = path.join(import.meta.dirname, "evidenz.json");
  rufen("mcp__turned__antwort_abgeben", existsSync(antwort) ? JSON.parse(readFileSync(antwort, "utf8")) : { zahl: 42 });
}
else if (werkzeuge.includes("antwort_abgeben")) rufen("mcp__turned__antwort_abgeben", { zahl: 42 });
else if (werkzeuge.includes("suche") && !text.includes("<werkzeugergebnis")) rufen("mcp__turned__suche", { anfrage: "Digoxin" });
else {
  beginn();
  ereignis({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
  for (const stueck of ["Hallo ", "zusammen"]) ereignis({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: stueck } });
  // Hängt mitten in der Antwort, bis turned das Programm beendet.
  if (text.includes("HÄNGT")) setInterval(() => undefined, 1000);
  else {
    ereignis({ type: "content_block_stop", index: 0 });
    ende("end_turn");
  }
}
