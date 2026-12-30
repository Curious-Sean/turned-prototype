#!/usr/bin/env node
// Ersetzt `cloudflared` in eigener-tunnel.test.ts: nennt eine Adresse am Anzeige-Port und schreibt neben die
// Einstellungsdatei, womit es lief. Steht darin "stumm", verbindet es sich nie. Steht darin "aus", endet es gleich.
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";

const nach = (name) => process.argv[process.argv.indexOf(name) + 1];
const einstellungen = readFileSync(nach("--config"), "utf8");
if (einstellungen.includes("aus")) process.exit(1);
const [host, port] = nach("--metrics").split(":");
createServer((anfrage, antwort) => {
  antwort.writeHead(einstellungen.includes("stumm") ? 503 : 200, { "content-type": "application/json" });
  antwort.end(anfrage.url === "/quicktunnel" ? '{"hostname":"a-b.trycloudflare.com"}' : "{}");
}).listen(Number(port), host, () => {
  writeFileSync(`${nach("--config")}.lauf`, JSON.stringify({ pid: process.pid, argumente: process.argv.slice(2), umgebung: Object.keys(process.env) }));
});
