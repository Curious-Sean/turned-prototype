import pg from "pg";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { administratorMachen } from "../src/server/konto";
import { personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 287, entschieden am 20.12.2026 vom Gründer: Ersetzt oder entfernt der Administrator einen Schlüssel, ist der
// alte endgültig weg. Er steht danach in keiner Tabelle, auch nicht im Papierkorb, und in keiner Zeile des Protokolls.

const ALT = "mistral-alter-schluessel-aaaa1111";
const NEU = "mistral-neuer-schluessel-bbbb2222";

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

/** Der Inhalt jeder Tabelle der Datenbank als ein Text, gelesen als Superuser an Row-Level Security vorbei. */
async function alleTabellen(): Promise<string> {
  const c = new pg.Client({ connectionString: u.verwaltungUrl });
  await c.connect();
  try {
    const { rows: tabellen } = await c.query<{ schema: string; name: string }>(
      "SELECT schemaname AS schema, tablename AS name FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema')",
    );
    let alles = "";
    for (const t of tabellen) {
      const { rows } = await c.query<{ zeile: string }>(`SELECT row_to_json(x)::text AS zeile FROM "${t.schema}"."${t.name}" x`);
      alles += rows.map((z) => z.zeile).join("\n");
    }
    return alles;
  } finally {
    await c.end();
  }
}

async function gespeicherterText(): Promise<string> {
  const c = new pg.Client({ connectionString: u.verwaltungUrl });
  await c.connect();
  try {
    const { rows } = await c.query<{ schluessel: string }>("SELECT schluessel FROM anbieterschluessel WHERE anbieter = 'mistral'");
    return rows[0]?.schluessel ?? "";
  } finally {
    await c.end();
  }
}

test("nach dem Ersetzen und nach dem Entfernen steht der alte Schlüssel in keiner Tabelle und in keinem Protokoll", async () => {
  const cookie = await personAnmelden(u, "ada");
  await administratorMachen(u.auth, "ada");
  const protokoll: string[] = [];
  for (const art of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, art).mockImplementation((...teile: unknown[]) => void protokoll.push(teile.map(String).join(" ")));
  }
  const speichern = (schluessel: string) => u.anfrage("/api/admin/schluessel/mistral", { cookie, methode: "PUT", body: { schluessel } });

  expect((await speichern(ALT)).status).toBe(200);
  const alterText = await gespeicherterText();
  expect(alterText).not.toBe("");
  expect((await speichern(NEU)).status).toBe(200);

  const nachErsetzen = await alleTabellen();
  expect(nachErsetzen).toContain(await gespeicherterText());
  expect(nachErsetzen).not.toContain(alterText);
  expect(nachErsetzen).not.toContain(ALT);

  const neuerText = await gespeicherterText();
  expect((await u.anfrage("/api/admin/schluessel/mistral", { cookie, methode: "DELETE" })).status).toBe(200);

  const nachEntfernen = await alleTabellen();
  expect(nachEntfernen).not.toContain(neuerText);
  expect(nachEntfernen).not.toContain(NEU);
  expect(protokoll.join("\n")).not.toContain(ALT);
  expect(protokoll.join("\n")).not.toContain(NEU);
  expect(protokoll.join("\n")).not.toContain(alterText);
  vi.restoreAllMocks();
});
