import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { handyfotosErstellen } from "../src/server/handyfoto";
import { handyAppErstellen } from "../src/server/handytunnel";
import { umgebungErstellen, type Umgebung } from "./umgebung";

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

function geschuetzt(antwort: Response): void {
  const skripte = /script-src ([^;]*)/.exec(antwort.headers.get("content-security-policy") ?? "")?.[1];
  expect(skripte).toBe("'self' 'wasm-unsafe-eval'");
  expect(antwort.headers.get("x-frame-options")).toBe("DENY");
  expect(antwort.headers.get("x-content-type-options")).toBe("nosniff");
}

describe("Sicherheitsköpfe (Ticket 518)", () => {
  test("auch Absagen und Antworten von Better Auth tragen sie", async () => {
    geschuetzt(await u.anfrage("/api/ich"));
    geschuetzt(await u.anfrage("/gibt-es-nicht"));
    geschuetzt(await u.anfrage("/api/auth/sign-in/username", { body: { username: "niemand", password: "falsch-falsch" } }));
  });

  test("der Server hinter dem Handy-Tunnel trägt sie und behält seine strengere Referrer-Policy", async () => {
    const antwort = await handyAppErstellen(handyfotosErstellen()).request("/foto");
    geschuetzt(antwort);
    expect(antwort.headers.get("referrer-policy")).toBe("no-referrer");
  });
});
