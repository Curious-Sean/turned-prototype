import { expect, test } from "vitest";
import { warteschlangeStarten, type EinleseAuftrag } from "../src/server/dokumente/warteschlange";
import { datenbankAusVorlage } from "./umgebung";

// Die echte Warteschlange mit pg-boss, als Rolle turned_app im Schema pgboss aus Migration 0016.
// Die übrigen Tests lesen sofort ein, ohne pg-boss, siehe dokumente.test.ts.

test("ein eingereihter Auftrag kommt beim Worker an, auch nach einem gescheiterten Versuch", async () => {
  const { verbindungen } = await datenbankAusVorlage();
  const erhalten: EinleseAuftrag[] = [];
  let versuche = 0;
  let fertig: () => void = () => undefined;
  const angekommen = new Promise<void>((r) => {
    fertig = r;
  });
  const w = await warteschlangeStarten(
    verbindungen.app,
    (auftrag) => {
      versuche += 1;
      if (versuche === 1) return Promise.reject(new Error("vorübergehend"));
      erhalten.push(auftrag);
      fertig();
      return Promise.resolve();
    },
    { abfrageSekunden: 0.5, wiederholungSekunden: 1 },
  );
  try {
    const auftrag = { dokumentId: "00000000-0000-4000-8000-000000000001", personId: "person-a" };
    await w.einreihen(auftrag);
    await angekommen;
    expect(erhalten).toEqual([auftrag]);
    expect(versuche).toBe(2);
  } finally {
    await w.stoppen();
  }
}, 30_000);
