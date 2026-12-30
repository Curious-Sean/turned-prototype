import { afterAll, beforeAll, expect, test } from "vitest";
import { meldungAnhaengeAufraeumen } from "../src/server/meldungen";
import type { MeldungEntwicklung } from "../src/shared/schemas";
import { personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";

let u: Umgebung;
/** Ticket 663: was an turned.ch ginge. Die erste Meldung kommt an, die zweite nicht. */
const entwicklung: MeldungEntwicklung[] = [];
beforeAll(async () => {
  u = await umgebungErstellen([], undefined, { anEntwicklung: (m) => Promise.resolve(entwicklung.push(m) === 1) });
});
afterAll(async () => {
  await u.schliessen();
});

// Ticket 367, entschieden am 22.12.2026 vom Gründer: Der Server löscht Anhänge 90 Tage nach der Meldung. Seit Ticket 693
// entstehen keine neuen, gespeicherte löscht er weiter.
test("der Server löscht den Anhang nach 90 Tagen, die Meldung bleibt", async () => {
  await u.alsVerwaltung(`
    WITH m AS (INSERT INTO meldung (ort, haekchen_fassung, freitext, tag) SELECT 'feedback', 'alt', t::text, current_date - t FROM unnest(ARRAY[91, 90, 89]) t RETURNING id)
    INSERT INTO meldung_anhang (meldung_id, art, groesse, daten) SELECT id, 'image/png', 1, '\\x00' FROM m`);

  await meldungAnhaengeAufraeumen({ db: u.db });

  // `turned_app` darf Meldungen nicht lesen, darum liest der Test eine Abschrift.
  await u.alsVerwaltung(`CREATE TABLE probe AS SELECT m.freitext, a.meldung_id IS NOT NULL AS anhang FROM meldung m LEFT JOIN meldung_anhang a ON a.meldung_id = m.id;
    GRANT SELECT ON probe TO turned_app`);
  const { rows } = await u.db.pool.query("SELECT * FROM probe ORDER BY freitext");
  expect(rows).toEqual([{ freitext: "89", anhang: true }, { freitext: "90", anhang: false }, { freitext: "91", anhang: false }]);
});

test("an die Entwicklung geht genau der gesendete Text, nichts zur Person; kommt er nicht an, sagt es der Server (Ticket 663)", async () => {
  const cookie = await personAnmelden(u, "entwicklungsmelder");
  const meldung = { text: "Die Suche ist langsam.\nFassung: 0.5.0", fassung: "0.5.0", code: "" };
  const senden = (body: object) => u.anfrage("/api/meldungen/entwicklung", { cookie, body });
  expect((await senden(meldung)).status).toBe(204);
  expect(entwicklung).toEqual([meldung]);
  const zweite = await senden(meldung);
  expect(zweite.status).toBe(502);
  expect(await zweite.json()).toMatchObject({ code: "entwicklung_nicht_erreicht" });
  expect((await senden({ ...meldung, text: " " })).status).toBe(400);
  expect((await u.anfrage("/api/meldungen/entwicklung", { body: meldung })).status).toBe(401);
});
