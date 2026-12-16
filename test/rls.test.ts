import { randomUUID } from "node:crypto";
import { describe, expect, test } from "vitest";
import { rlsPruefen } from "../scripts/rls/pruefung";
import { ROLLE } from "../src/server/db/rollen";
import { datenbankAusVorlage, sqlAusfuehren } from "./umgebung";

describe("RLS-Prüfung", () => {
  test("die migrierte Datenbank besteht", async () => {
    const d = await datenbankAusVorlage();
    expect(await rlsPruefen(d.adminUrl, d.verbindungen)).toEqual([]);
  });

  test("meldet eine Tabelle mit abgeschalteter Row-Level Security", async () => {
    const d = await datenbankAusVorlage();
    await sqlAusfuehren(d.adminUrl, "ALTER TABLE einwilligung DISABLE ROW LEVEL SECURITY");

    const probleme = await rlsPruefen(d.adminUrl, d.verbindungen);

    expect(probleme.some((p) => p.includes("einwilligung"))).toBe(true);
  });

  test("meldet eine neue Tabelle mit person_id ohne Regel", async () => {
    const d = await datenbankAusVorlage();
    await sqlAusfuehren(
      d.adminUrl,
      `CREATE TABLE probe_tabelle (id serial primary key, person_id text not null references person(id), text text); GRANT SELECT ON probe_tabelle TO ${ROLLE.app};`,
    );

    const probleme = await rlsPruefen(d.adminUrl, d.verbindungen);

    expect(probleme.some((p) => p.includes("probe_tabelle"))).toBe(true);
  });

  test("meldet eine Regel, die fremde Zeilen zeigt", async () => {
    const d = await datenbankAusVorlage();
    await sqlAusfuehren(d.adminUrl, `CREATE POLICY alles_sehen ON einwilligung FOR SELECT TO ${ROLLE.app} USING (true)`);

    const probleme = await rlsPruefen(d.adminUrl, d.verbindungen);

    expect(probleme.some((p) => p.includes("einwilligung"))).toBe(true);
  });

  // Ticket 189: Markierungen blendet seitdem zusätzlich die Regel markierung_papierkorb über dokument aus, darum hier dokument.
  test("meldet eine Regel, die fremde Dokumente zeigt", async () => {
    const d = await datenbankAusVorlage();
    await sqlAusfuehren(d.adminUrl, `CREATE POLICY alles_sehen ON dokument FOR SELECT TO ${ROLLE.app} USING (true)`);

    const probleme = await rlsPruefen(d.adminUrl, d.verbindungen);

    expect(probleme).toContain("dokument: Person A sieht Zeilen einer anderen Person");
  });

  test("meldet einen Login-Benutzer der App mit Superuser-Recht", async () => {
    const d = await datenbankAusVorlage();

    const probleme = await rlsPruefen(d.adminUrl, { ...d.verbindungen, app: d.adminUrl });

    expect(probleme.some((p) => p.includes("Superuser"))).toBe(true);
  });

  test("meldet einen Login-Benutzer der App mit BYPASSRLS", async () => {
    const d = await datenbankAusVorlage();
    const name = `umgeher_${randomUUID().replaceAll("-", "")}`;
    await sqlAusfuehren(d.adminUrl, `CREATE ROLE ${name} LOGIN BYPASSRLS PASSWORD 'umgeher' IN ROLE ${ROLLE.app}`);
    const url = new URL(d.verbindungen.app);
    url.username = name;
    url.password = "umgeher";

    const probleme = await rlsPruefen(d.adminUrl, { ...d.verbindungen, app: url.toString() });

    expect(probleme.some((p) => p.includes("BYPASSRLS"))).toBe(true);
  });
});
