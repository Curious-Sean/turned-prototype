import { fork } from "node:child_process";
import { once } from "node:events";
import { request } from "node:https";
import { createServer, type AddressInfo } from "node:net";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import type { Handyadresse, Handyfotos, Handyweg } from "./handyfoto";
import { handyAppErstellen, wegPerTunnel } from "./handytunnel";

// Ticket 694, ADR 0016, entschieden am 30.12.2026 vom Gründer: Die Desktop-App bringt `cloudflared` mit und startet es
// selbst. Der Tunnel entsteht mit dem ersten QR-Code und bleibt offen, bis die App endet: Cloudflare macht neue Adressen
// zurzeit erst nach Minuten bekannt, so wartet nur das erste Foto.

// In der Desktop-App liegt der Server als JavaScript, das Programm also auch.
const WAECHTER = fileURLToPath(new URL(`./tunnel-prozess${extname(import.meta.url)}`, import.meta.url));
/**
 * Was `cloudflared` von der Umgebung braucht. Es liest sonst jede Einstellung auch aus TUNNEL_*, und den Ordner der Person
 * braucht es nicht.
 */
const UMGEBUNG = ["PATH", "Path", "SystemRoot", "windir", "TEMP", "TMP", "TMPDIR"];
/** So lange wartet eine Anfrage höchstens auf den Tunnel, dann fragt der Dialog neu. Der Browser bräche nach 5 Minuten ab. */
const ANTWORT_MS = 60_000;
/** Ohne Verbindung zu Cloudflare nach dieser Zeit fehlt das Internet, oder das Netz sperrt den Weg. */
const VERBINDEN_MS = 30_000;
const TAKT_MS = 500;
const PROBE_MS = 5000;

/**
 * Ob die kleine Seite unter `adresse` antwortet. `cloudflared` meldet sich bereit, bevor Cloudflare die neue Adresse kennt,
 * am 30.12.2026 lagen Minuten dazwischen. Fragt Cloudflare darum direkt nach der Seite, ohne den neuen Namen im DNS
 * nachzuschlagen: Ein Nein merkte sich der Router, und das Handy im selben Netz fände die Adresse eine Weile nicht.
 */
function beiCloudflareBekannt(adresse: string): Promise<boolean> {
  const { hostname } = new URL(adresse);
  return new Promise((fertig) => {
    const anfrage = request({ host: "trycloudflare.com", servername: hostname, path: "/foto", method: "HEAD", headers: { host: hostname }, agent: false, timeout: PROBE_MS }, (antwort) => {
      antwort.resume();
      fertig(antwort.statusCode === 200);
    });
    anfrage.once("timeout", () => anfrage.destroy(new Error("Zeit abgelaufen")));
    anfrage.once("error", () => { fertig(false); });
    anfrage.end();
  });
}

async function freierPort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, "close");
  return port;
}

export function eigenerTunnelErstellen({
  programm,
  einstellungen,
  fotos,
  erreichbar = beiCloudflareBekannt,
  antwortMs = ANTWORT_MS,
}: {
  /** Pfad zu `cloudflared`. */
  programm: string;
  /** Leere Einstellungsdatei. Ohne sie nähme `cloudflared` eine aus dem Ordner der Person, die für einen eigenen Tunnel gilt. */
  einstellungen: string;
  fotos: Handyfotos;
  /** Ersetzt die Frage an Cloudflare. */
  erreichbar?: (adresse: string) => Promise<boolean>;
  antwortMs?: number;
}): { weg: Handyweg; beenden: () => void } {
  let lauf: { bereit: Promise<Handyadresse | null>; adresse: string | null; halt: AbortController } | null = null;

  function beenden(): void {
    lauf?.halt.abort();
    lauf = null;
  }

  async function verbinden(halt: AbortController): Promise<Handyadresse | null> {
    const { signal } = halt;
    const zuEnde = () => signal.aborted;
    const amEnde = (tun: () => void) => {
      if (signal.aborted) tun();
      else signal.addEventListener("abort", tun, { once: true });
    };
    const anzeige = `127.0.0.1:${String(await freierPort())}`;
    const port = await new Promise<number>((offen, scheitern) => {
      const server = serve({ fetch: handyAppErstellen(fotos).fetch, port: 0, hostname: "127.0.0.1" }, (info) => { offen(info.port); });
      server.once("error", scheitern);
      amEnde(() => {
        server.close();
        if ("closeAllConnections" in server) server.closeAllConnections();
      });
    });
    if (signal.aborted) return null;

    // http2 statt der Vorgabe quic: Viele Netze sperren UDP.
    const argumente = ["tunnel", "--config", einstellungen, "--no-autoupdate", "--protocol", "http2", "--url", `http://127.0.0.1:${String(port)}`, "--metrics", anzeige];
    const env = Object.fromEntries(UMGEBUNG.flatMap((name) => (process.env[name] === undefined ? [] : [[name, process.env[name]]])));
    if (process.versions.electron !== undefined) env.ELECTRON_RUN_AS_NODE = "1";
    const prozess = fork(WAECHTER, [programm, ...argumente], { env, execArgv: [], stdio: ["ignore", "ignore", "pipe", "ipc"], windowsHide: true });
    // Bricht die Verbindung ab, beendet der Wächter `cloudflared` und sich selbst.
    amEnde(() => { if (prozess.connected) prozess.disconnect(); });
    let meldungen: string[] = [];
    prozess.stderr?.setEncoding("utf8").on("data", (text: string) => { meldungen = [...meldungen, ...text.split("\n").filter((z) => z !== "" && !z.includes(" INF "))].slice(-10); });
    const ausgefallen = () => {
      if (signal.aborted) return;
      console.error(`Der Tunnel für "Foto vom Handy" ist ausgefallen: ${meldungen.join("\n")}`);
      halt.abort();
      if (lauf?.halt === halt) lauf = null;
      // Ihre QR-Codes führen nirgends mehr hin. Der Dialog bietet einen neuen an.
      fotos.tunnelVerwerfen();
    };
    prozess.once("error", ausgefallen);
    prozess.once("exit", ausgefallen);

    const weg = wegPerTunnel(`http://${anzeige}`);
    const start = Date.now();
    let verbunden = false;
    while (!zuEnde() && (verbunden || Date.now() - start < VERBINDEN_MS)) {
      const adresse = await weg();
      if (adresse?.adresse) {
        verbunden = true;
        if (await erreichbar(adresse.adresse)) return zuEnde() ? null : adresse;
      }
      await new Promise((weiter) => setTimeout(weiter, TAKT_MS));
    }
    if (!zuEnde()) console.error(`Der Tunnel für "Foto vom Handy" kam nicht zustande, keine Verbindung zu Cloudflare: ${meldungen.join("\n")}`);
    return null;
  }

  return {
    weg: async () => {
      // Nach langer Ruhe, etwa im Schlafzustand des Computers, kann die Adresse erloschen sein.
      const alter = lauf;
      if (alter?.adresse && !(await erreichbar(alter.adresse)) && lauf === alter) beenden();
      if (!lauf) {
        const halt = new AbortController();
        const bereit = verbinden(halt)
          .catch((fehler: unknown) => {
            console.error(fehler);
            return null;
          })
          .then((ergebnis) => {
            if (ergebnis === null) {
              halt.abort();
              if (lauf?.halt === halt) lauf = null;
            } else if (lauf?.halt === halt) lauf.adresse = ergebnis.adresse;
            return ergebnis;
          });
        lauf = { bereit, adresse: null, halt };
      }
      return Promise.race([lauf.bereit, new Promise<"verbindet">((weiter) => { setTimeout(weiter, antwortMs, "verbindet").unref(); })]);
    },
    beenden,
  };
}
