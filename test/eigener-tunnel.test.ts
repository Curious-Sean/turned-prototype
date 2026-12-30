// Ticket 694: In der App startet Turned `cloudflared` mit dem ersten QR-Code selbst, bis die App endet. Das Programm ersetzt
// cloudflared-ersatz.js, die Prozesse sind echt.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, onTestFinished, test, vi } from "vitest";
import { eigenerTunnelErstellen } from "../src/server/eigener-tunnel";
import { handyfotosErstellen } from "../src/server/handyfoto";
import { handykanalSchema } from "../src/shared/schemas";
import { freieSession, personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";

const PROGRAMM = join(import.meta.dirname, "cloudflared-ersatz.js");
const ordner = mkdtempSync(join(tmpdir(), "tunnel-"));
const einstellungen = join(ordner, "einstellungen.yml");
const lebt = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
const lauf = () => JSON.parse(readFileSync(`${einstellungen}.lauf`, "utf8")) as { pid: number; argumente: string[]; umgebung: string[] };
const nach = (name: string) => lauf().argumente[lauf().argumente.indexOf(name) + 1] ?? "";
const beendet = async (pid: number) => { await vi.waitFor(() => { expect(lebt(pid)).toBe(false); }, 5000); };

let u: Umgebung;
let cookie: string;
let sessionId: string;
let veroeffentlicht = true;
const fotos = handyfotosErstellen();
const tunnel = eigenerTunnelErstellen({ programm: PROGRAMM, einstellungen, fotos, erreichbar: () => Promise.resolve(veroeffentlicht), antwortMs: 1500 });
beforeAll(async () => {
  u = await umgebungErstellen([], undefined, { handyfotos: fotos, handyweg: tunnel.weg });
  cookie = await personAnmelden(u, "lena");
  sessionId = await freieSession(u, cookie);
  writeFileSync(einstellungen, "");
});
afterAll(async () => {
  tunnel.beenden();
  await u.schliessen();
});
const oeffnen = () => u.anfrage(`/api/sessions/${sessionId}/handykanal`, { cookie, body: {} });

test("mit dem QR-Code entsteht der Tunnel, führt nur zur kleinen Seite auf diesem Computer und bleibt danach für den nächsten QR-Code offen", async () => {
  process.env.TUNNEL_TOKEN = "fremd";
  const [erster, zweiter] = await Promise.all([oeffnen(), oeffnen()]);
  delete process.env.TUNNEL_TOKEN;
  const kanaele = [handykanalSchema.parse(await erster.json()), handykanalSchema.parse(await zweiter.json())];
  expect(kanaele.map((k) => [k.adresse, k.ueberCloudflare])).toEqual([["https://a-b.trycloudflare.com", true], ["https://a-b.trycloudflare.com", true]]);

  const { pid, argumente, umgebung } = lauf();
  expect(argumente).toContain("--no-autoupdate");
  expect(umgebung).not.toContain("TUNNEL_TOKEN");
  expect(nach("--metrics")).toMatch(/^127\.0\.0\.1:\d+$/);
  const seite = new URL(nach("--url"));
  expect((await fetch(new URL("/api/handyfoto", seite), { method: "POST" })).status).toBe(404);
  expect((await fetch(new URL("/api/ich", seite), { headers: { cookie } })).status).toBe(404);
  const imNetz = Object.values(networkInterfaces()).flat().find((n) => n?.family === "IPv4" && !n.internal)?.address;
  if (imNetz) await expect(fetch(`http://${imNetz}:${seite.port}/foto`)).rejects.toThrow();

  for (const k of kanaele) await u.anfrage(`/api/handykanal/${k.id}`, { cookie, methode: "DELETE" });
  expect((await oeffnen()).status).toBe(201);
  expect(lauf().pid).toBe(pid);

  // Beim Beenden der App endet er.
  tunnel.beenden();
  await beendet(pid);
  await expect(fetch(seite)).rejects.toThrow();
});

test("solange Cloudflare die Adresse nicht kennt, wartet der Dialog weiter auf denselben Tunnel", async () => {
  veroeffentlicht = false;
  const erste = await oeffnen();
  expect(erste.status).toBe(503);
  expect(await erste.json()).toMatchObject({ code: "tunnel_verbindet" });
  const { pid } = lauf();
  veroeffentlicht = true;
  expect((await oeffnen()).status).toBe(201);
  expect(lauf().pid).toBe(pid);
});

test("ist die Adresse nach langer Ruhe erloschen, entsteht ein neuer Tunnel", async () => {
  const { pid } = lauf();
  veroeffentlicht = false;
  expect((await oeffnen()).status).toBe(503);
  veroeffentlicht = true;
  await beendet(pid);
  expect((await oeffnen()).status).toBe(201);
  expect(lauf().pid).not.toBe(pid);
});

test("endet cloudflared, gilt der QR-Code nicht mehr, und ein neuer geht wieder", async () => {
  const kanal = handykanalSchema.parse(await (await oeffnen()).json());
  process.kill(lauf().pid, "SIGKILL");
  await vi.waitFor(async () => { expect((await u.anfrage(`/api/handykanal/${kanal.id}/abholen`, { cookie, body: { erhalten: [] } })).status).toBe(404); }, 5000);

  writeFileSync(einstellungen, "# aus");
  expect((await oeffnen()).status).toBe(503);
  writeFileSync(einstellungen, "");
  expect((await oeffnen()).status).toBe(201);
});

test("stürzt der Server ab, endet auch cloudflared", async () => {
  const eigene = join(ordner, "absturz.yml");
  writeFileSync(eigene, "");
  const skript = `
    import { fork } from "node:child_process";
    fork(${JSON.stringify(join(import.meta.dirname, "../src/server/tunnel-prozess.ts"))}, [${JSON.stringify(PROGRAMM)}, "tunnel", "--config", ${JSON.stringify(eigene)}, "--metrics", "127.0.0.1:0"], { execArgv: [] });
    setInterval(() => {}, 1000);`;
  const server = spawn(process.execPath, ["--input-type=module", "-e", skript], { stdio: "ignore" });
  onTestFinished(() => { server.kill("SIGKILL"); });
  await vi.waitFor(() => { expect(existsSync(`${eigene}.lauf`)).toBe(true); }, 5000);
  const { pid } = JSON.parse(readFileSync(`${eigene}.lauf`, "utf8")) as { pid: number };
  expect(lebt(pid)).toBe(true);
  server.kill("SIGKILL");
  await beendet(pid);
});
