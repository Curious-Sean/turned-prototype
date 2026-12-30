import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { z } from "zod";
import { handyfotoRouten, type Handyadresse, type Handyfotos } from "./handyfoto";
import { mitSicherheitskopf } from "./sicherheitskopf";

// Ticket 508, entschieden am 25.12.2026 vom Gründer: "Foto vom Handy" über einen Cloudflare Quick Tunnel. Das Programm
// `cloudflared` (eigener-tunnel.ts) baut die Verbindung nach aussen auf. Es reicht Anfragen aus dem Internet nur an
// den Port dieser kleinen App weiter, nie an den Port von Turned.

/** Nur, was das Handy braucht: die Seite, ihre Bausteine und das Hochladen. Kein Login, keine Lerndaten. */
export function handyAppErstellen(fotos: Handyfotos) {
  const app = new Hono();
  app.use("*", mitSicherheitskopf);
  app.route("/", handyfotoRouten(fotos));
  app.use("*", async (c, next) => {
    await next();
    c.header("referrer-policy", "no-referrer");
    c.header("x-robots-tag", "noindex");
  });
  app.use("/handy/*", serveStatic({ root: "./dist/web" }));
  app.get("/foto", serveStatic({ path: "./dist/web/handy.html" }));
  return app;
}

const antwortSchema = z.object({ hostname: z.string().regex(/^([a-z0-9-]+\.)+trycloudflare\.com$/) });
const WARTEN_MS = 2000;

/**
 * Fragt `cloudflared` bei jedem QR-Code nach der Adresse, denn jeder Start des Tunnels ergibt eine neue. `anzeige`: der
 * Anzeige-Port von `cloudflared` (`--metrics`). null: Der Tunnel läuft nicht oder ist noch nicht verbunden.
 */
export function wegPerTunnel(anzeige: string, abruf: typeof fetch = fetch): () => Promise<Handyadresse | null> {
  const lesen = (pfad: string) => abruf(new URL(pfad, anzeige), { signal: AbortSignal.timeout(WARTEN_MS) });
  return async () => {
    try {
      const [bereit, name] = await Promise.all([lesen("/ready"), lesen("/quicktunnel")]);
      if (!bereit.ok || !name.ok) return null;
      return { adresse: `https://${antwortSchema.parse(await name.json()).hostname}`, ueberCloudflare: true };
    } catch {
      return null;
    }
  };
}
