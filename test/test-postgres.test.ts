import { rmSync } from "node:fs";
import pg from "pg";
import { afterEach, describe, expect, it } from "vitest";
import { postgresStarten, type LaufendePostgres } from "../scripts/db/embedded";
import { testordnerAnlegen } from "../scripts/testablage";

let laufend: LaufendePostgres | undefined;
let verzeichnis: string | undefined;
afterEach(async () => {
  await laufend?.stoppen();
  laufend = undefined;
  if (verzeichnis !== undefined) rmSync(verzeichnis, { recursive: true, force: true });
  verzeichnis = undefined;
});

/** Startet einen Postgres in einem eigenen Ordner und liest eine Einstellung des laufenden Servers. */
async function einstellung(name: string, persistent: boolean): Promise<string> {
  verzeichnis = testordnerAnlegen("turned-einstellungstest-pg-");
  laufend = await postgresStarten({ verzeichnis, persistent });
  const verbindung = new pg.Client({ connectionString: laufend.url });
  await verbindung.connect();
  try {
    const { rows } = await verbindung.query<{ wert: string }>("SELECT current_setting($1) AS wert", [name]);
    return rows[0]?.wert ?? "";
  } finally {
    await verbindung.end();
  }
}

describe("Sicherung auf die Platte", { timeout: 120_000 }, () => {
  it("ist beim Postgres für Tests aus: Seine Daten werden nach dem Lauf gelöscht (Ticket 128)", async () => {
    expect(await einstellung("fsync", false)).toBe("off");
  });

  it("bleibt beim Postgres für die Entwicklung an: Seine Daten sollen einen Absturz überstehen", async () => {
    expect(await einstellung("fsync", true)).toBe("on");
  });
});
