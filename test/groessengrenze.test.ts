import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { GROESSTE_ANFRAGE_BYTES, GROESSTE_ANMELDUNG_BYTES } from "../src/server/groessengrenze";
import { umgebungErstellen, URSPRUNG, type Umgebung } from "./umgebung";

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

/** Schickt `bytes` Bytes in Stücken und ohne Angabe der Grösse. Meldet, wie viele der Server abgeholt hat. */
async function strom(pfad: string, bytes: number): Promise<{ status: number; gelesen: number }> {
  const stueck = new Uint8Array(1024).fill(32);
  let gelesen = 0;
  const body = new ReadableStream<Uint8Array>({
    pull: (s) => {
      if (gelesen >= bytes) {
        s.close();
        return;
      }
      gelesen += stueck.length;
      s.enqueue(stueck);
    },
  });
  const init = { method: "POST", headers: { origin: URSPRUNG, "content-type": "application/json" }, body, duplex: "half" };
  const { status } = await u.app.request(`${URSPRUNG}${pfad}`, init);
  return { status, gelesen };
}

describe("Grössengrenze für Anfragen (Ticket 524)", () => {
  test("der Login liest eine riesige Anfrage ohne Angabe der Grösse nicht zu Ende", async () => {
    const { status, gelesen } = await strom("/api/auth/sign-in/username", 5 * 1024 * 1024);
    expect(status).toBe(413);
    expect(gelesen).toBeLessThan(GROESSTE_ANMELDUNG_BYTES * 3);
  });

  test("über der Grenze kommt 413, ein Upload hat seine eigene höhere Grenze", async () => {
    const senden = (pfad: string) =>
      u.app.request(`${URSPRUNG}${pfad}`, {
        method: "POST",
        headers: { origin: URSPRUNG, "content-length": String(GROESSTE_ANFRAGE_BYTES + 1) },
        body: "x",
      });
    expect((await senden("/api/notizen")).status).toBe(413);
    // Ohne Anmeldung endet der Upload mit 401: Die allgemeine Grenze hat ihn also durchgelassen.
    expect((await senden("/api/dokumente")).status).toBe(401);
  });
});
