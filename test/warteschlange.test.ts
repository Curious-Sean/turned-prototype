import { randomUUID } from "node:crypto";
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
    {
      text: (auftrag) => {
        versuche += 1;
        if (versuche === 1) return Promise.reject(new Error("vorübergehend"));
        erhalten.push(auftrag);
        fertig();
        return Promise.resolve(false);
      },
      bilder: () => Promise.resolve(),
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

test("mehrere Aufträge laufen ohne Pause nacheinander, Ticket 704", async () => {
  const { verbindungen } = await datenbankAusVorlage();
  let erledigt = 0;
  // Mit einer Pause von 5 s nach jedem Auftrag dauerten sechs mindestens 25 s.
  const w = await warteschlangeStarten(verbindungen.app, { text: () => { erledigt += 1; return Promise.resolve(false); }, bilder: () => Promise.resolve() }, { abfrageSekunden: 5 });
  try {
    for (let i = 0; i < 6; i++) await w.einreihen({ dokumentId: randomUUID(), personId: randomUUID() });
    await expect.poll(() => erledigt, { timeout: 12_000, interval: 100 }).toBe(6);
  } finally {
    await w.stoppen();
  }
}, 30_000);

test("der Text des nächsten Dokuments wartet nicht auf die Bildseiten des vorigen, Ticket 796", async () => {
  const { verbindungen } = await datenbankAusVorlage();
  const texte: string[] = [];
  const bilder: string[] = [];
  let weiter: () => void = () => undefined;
  const angehalten = new Promise<void>((r) => {
    weiter = r;
  });
  const w = await warteschlangeStarten(
    verbindungen.app,
    {
      text: (a) => { texte.push(a.dokumentId); return Promise.resolve(true); },
      bilder: async (a) => { bilder.push(a.dokumentId); await angehalten; },
    },
    { abfrageSekunden: 0.5 },
  );
  try {
    const erstes = { dokumentId: randomUUID(), personId: randomUUID() };
    const zweites = { dokumentId: randomUUID(), personId: randomUUID() };
    await w.einreihen(erstes);
    await expect.poll(() => bilder, { timeout: 12_000, interval: 100 }).toEqual([erstes.dokumentId]);
    await w.einreihen(zweites);
    await expect.poll(() => texte, { timeout: 12_000, interval: 100 }).toEqual([erstes.dokumentId, zweites.dokumentId]);
    expect(bilder).toEqual([erstes.dokumentId]);
    weiter();
    await expect.poll(() => bilder, { timeout: 12_000, interval: 100 }).toEqual([erstes.dokumentId, zweites.dokumentId]);
  } finally {
    weiter();
    await w.stoppen();
  }
}, 30_000);

test("Schliessen beim Lesen der Bilder verbraucht keinen Versuch, nach jedem Start geht es weiter", async () => {
  const { verbindungen } = await datenbankAusVorlage();
  const auftrag = { dokumentId: randomUUID(), personId: randomUUID() };
  // Öfter als die drei Versuche, die ein Auftrag hat.
  for (let start = 1; start <= 5; start++) {
    const bilder: EinleseAuftrag[] = [];
    const w = await warteschlangeStarten(
      verbindungen.app,
      { text: () => Promise.resolve(true), bilder: (a) => { bilder.push(a); return new Promise(() => undefined); } },
      { abfrageSekunden: 0.5 },
    );
    try {
      if (start === 1) await w.einreihen(auftrag);
      await expect.poll(() => bilder, { timeout: 12_000, interval: 100 }).toEqual([auftrag]);
    } finally {
      await w.stoppen();
    }
  }
}, 60_000);
