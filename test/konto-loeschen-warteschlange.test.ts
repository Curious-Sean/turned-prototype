import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import pg from "pg";
import { afterEach, beforeEach, expect, test } from "vitest";
import { testordnerAnlegen } from "../scripts/testablage";
import { authErstellen, type Anmeldung } from "../src/server/auth";
import { alsPerson, datenbankVerbinden, type Datenbank } from "../src/server/db/client";
import { ordner } from "../src/server/db/schema";
import { ablageImOrdner, type Ablage } from "../src/server/dokumente/ablage";
import { warteschlangeStarten, type Arbeit, type EinleseAuftrag } from "../src/server/dokumente/warteschlange";
import { kontoAnlegen, kontoLoeschen } from "../src/server/konto";
import { datenbankAusVorlage, datenbankLoeschen, URSPRUNG } from "./umgebung";

// Ticket 166: "Konto löschen" entfernt auch die Aufträge der Person in der Warteschlange pg-boss
// (05-transparenz-datenschutz.md, "Löschung"). Hier mit der echten Warteschlange, nicht der sofortigen der übrigen Tests.

let adminUrl: string;
let db: Datenbank;
let anmeldung: Anmeldung;
let ablage: Ablage;
let ablageOrdner: string;
let appUrl: string;
const stoppen: (() => Promise<void>)[] = [];

beforeEach(async () => {
  const neu = await datenbankAusVorlage();
  adminUrl = neu.adminUrl;
  appUrl = neu.verbindungen.app;
  db = datenbankVerbinden(neu.verbindungen.app);
  anmeldung = authErstellen(neu.verbindungen.auth, {
    secret: "test-geheimnis-mindestens-32-zeichen-lang",
    baseURL: URSPRUNG,
    vertrauteUrspruenge: [],
  });
  ablageOrdner = testordnerAnlegen("turned-test-ablage-");
  ablage = ablageImOrdner(ablageOrdner);
});

afterEach(async () => {
  for (const s of stoppen.splice(0)) await s();
  await Promise.all([db.schliessen(), anmeldung.schliessen()]);
  await datenbankLoeschen(adminUrl);
  rmSync(ablageOrdner, { recursive: true, force: true });
});

async function starten(arbeit: Arbeit, wiederholungSekunden = 1) {
  const w = await warteschlangeStarten(appUrl, arbeit, { abfrageSekunden: 0.5, wiederholungSekunden });
  stoppen.push(w.stoppen);
  return w;
}

async function konto(benutzername: string): Promise<{ personId: string; passwort: string }> {
  const passwort = `start-${randomUUID()}`;
  const { personId } = await kontoAnlegen(anmeldung.auth, { benutzername, startpasswort: passwort });
  return { personId, passwort };
}

function auftrag(personId: string): EinleseAuftrag {
  return { dokumentId: randomUUID(), personId };
}

/** Zeilen in irgendeiner Tabelle von pg-boss, deren Text die ID enthält: Auftrag, Ergebnis, Fehlermeldung, alles. */
async function zeilenInPgboss(id: string): Promise<Record<string, number>> {
  const c = new pg.Client({ connectionString: adminUrl });
  await c.connect();
  try {
    const { rows: tabellen } = await c.query<{ name: string }>(
      `SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'pgboss' AND c.relkind IN ('r', 'p') ORDER BY 1`,
    );
    const zaehlung: Record<string, number> = {};
    for (const { name } of tabellen) {
      const { rows } = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM ONLY pgboss."${name}" t WHERE strpos(t::text, $1) > 0`,
        [id],
      );
      const n = rows[0]?.n ?? 0;
      if (n > 0) zaehlung[name] = n;
    }
    return zaehlung;
  } finally {
    await c.end();
  }
}

/** Ein Versprechen, das sich von aussen erfüllen lässt. */
function signal<T = void>() {
  let erfuellen: (wert: T) => void = () => undefined;
  const versprechen = new Promise<T>((r) => {
    erfuellen = r;
  });
  return { versprechen, erfuellen };
}

test("nach Konto löschen findet keine Abfrage in den Tabellen von pg-boss die ID der Person, die einer anderen Person bleiben", async () => {
  const mara = await konto("mara");
  const ben = await konto("ben");
  const erledigt = auftrag(mara.personId);
  const gescheitert = auftrag(mara.personId);
  const fremd = auftrag(ben.personId);
  const angekommen = new Set<string>();
  const alleDa = signal();
  const w = await starten(async (a) => {
    angekommen.add(a.dokumentId);
    if (angekommen.size === 3) alleDa.erfuellen();
    // Die Fehlermeldung nennt die Person, wie es ein Pfad der Ablage täte. Der Auftrag wartet eine Stunde auf den nächsten Versuch.
    if (a.dokumentId === gescheitert.dokumentId) throw new Error(`Datei ${a.personId}/${a.dokumentId} fehlt`);
    return Promise.resolve();
  }, 3600);
  await w.einreihen(erledigt);
  await w.einreihen(gescheitert);
  await w.einreihen(fremd);
  await alleDa.versprechen;
  // Erst wenn pg-boss die Ergebnisse geschrieben hat, stehen Erledigt und Fehlermeldung in seinen Tabellen.
  await expect.poll(async () => Object.values(await zeilenInPgboss(mara.personId)).reduce((s, n) => s + n, 0)).toBeGreaterThanOrEqual(2);

  expect(await kontoLoeschen(anmeldung.auth, { ablage, warteschlange: w }, mara.personId, mara.passwort)).toBe("geloescht");

  expect(await zeilenInPgboss(mara.personId)).toEqual({});
  expect(Object.keys(await zeilenInPgboss(ben.personId)).length).toBeGreaterThan(0);
}, 30_000);

/** Zahl der Ordner der Person, gezählt als Superuser, ohne Row-Level Security. */
async function ordnerDerPerson(id: string): Promise<number> {
  const c = new pg.Client({ connectionString: adminUrl });
  await c.connect();
  try {
    const { rows } = await c.query<{ n: number }>("SELECT count(*)::int AS n FROM ordner WHERE person_id = $1", [id]);
    return rows[0]?.n ?? 0;
  } finally {
    await c.end();
  }
}

/** Was ein Auftrag für seine Person schreibt, stellvertretend für Seiten, Bildbeschreibungen und Verbrauch beim Einlesen. */
function ordnerSchreiben(tx: Parameters<Parameters<typeof alsPerson>[2]>[0], personId: string) {
  return tx.insert(ordner).values({ personId, name: "vom Worker", reihenfolge: 0 });
}

test("ein laufender Auftrag schreibt nach Konto löschen keine Zeile mehr für die Person, ein wartender startet nicht", async () => {
  const mara = await konto("mara");
  const ben = await konto("ben");
  const laufend = auftrag(mara.personId);
  const wartend = auftrag(mara.personId);
  const spaeter = auftrag(ben.personId);
  const gestartet = signal();
  const weiter = signal();
  const geschrieben = signal<unknown>();
  const benDa = signal();
  const angekommen: string[] = [];
  const w = await starten(async (a) => {
    angekommen.push(a.dokumentId);
    if (a.dokumentId === spaeter.dokumentId) benDa.erfuellen();
    if (a.dokumentId !== laufend.dokumentId) return;
    gestartet.erfuellen();
    await weiter.versprechen;
    try {
      await alsPerson(db, a.personId, (tx) => ordnerSchreiben(tx, a.personId));
      geschrieben.erfuellen(null);
    } catch (fehler) {
      geschrieben.erfuellen(fehler);
      throw fehler;
    }
  });
  await w.einreihen(laufend);
  await w.einreihen(wartend);
  await gestartet.versprechen;

  expect(await kontoLoeschen(anmeldung.auth, { ablage, warteschlange: w }, mara.personId, mara.passwort)).toBe("geloescht");
  weiter.erfuellen();

  // Der Fremdschlüssel auf person lässt keine Zeile ohne Konto zu.
  expect(await geschrieben.versprechen).toMatchObject({ cause: { code: "23503" } });
  // Der Worker arbeitet in der Reihenfolge des Einreihens. Kommt ein späterer Auftrag an, wäre der wartende vorher dran gewesen.
  await w.einreihen(spaeter);
  await benDa.versprechen;
  expect(angekommen).toEqual([laufend.dokumentId, spaeter.dokumentId]);
  expect(await ordnerDerPerson(mara.personId)).toBe(0);
  expect(await zeilenInPgboss(mara.personId)).toEqual({});
}, 30_000);

test("schreibt ein laufender Auftrag während Konto löschen, löscht das Konto seine Zeile mit", async () => {
  const mara = await konto("mara");
  const offen = signal();
  const weiter = signal();
  const fertig = signal();
  const w = await starten(async (a) => {
    // Die Transaktion steht offen, mit der neuen Zeile darin, während das Konto fällt.
    await alsPerson(db, a.personId, async (tx) => {
      await ordnerSchreiben(tx, a.personId);
      offen.erfuellen();
      await weiter.versprechen;
    });
    fertig.erfuellen();
  });
  await w.einreihen(auftrag(mara.personId));
  await offen.versprechen;

  const loeschen = kontoLoeschen(anmeldung.auth, { ablage, warteschlange: w }, mara.personId, mara.passwort);
  // Das Löschen der Person wartet auf die Transaktion, denn ihr Fremdschlüssel sperrt die Zeile in person.
  await new Promise((r) => setTimeout(r, 500));
  weiter.erfuellen();
  await fertig.versprechen;

  expect(await loeschen).toBe("geloescht");
  expect(await ordnerDerPerson(mara.personId)).toBe(0);
  expect(await zeilenInPgboss(mara.personId)).toEqual({});
}, 30_000);

test("ein Auftrag, den ein Upload während Konto löschen noch einreiht, bleibt nicht in pg-boss", async () => {
  const mara = await konto("mara");
  const w = await starten(() => Promise.resolve());
  let erstesMal = true;
  // Wie ein Upload in einem zweiten Tab: Er reiht ein, nachdem die Aufträge der Person entfernt sind, aber bevor die Person fällt.
  const mitUpload = {
    einreihen: (a: EinleseAuftrag) => w.einreihen(a),
    async personEntfernen(personId: string) {
      await w.personEntfernen(personId);
      if (erstesMal) await w.einreihen(auftrag(personId));
      erstesMal = false;
    },
  };

  expect(await kontoLoeschen(anmeldung.auth, { ablage, warteschlange: mitUpload }, mara.personId, mara.passwort)).toBe("geloescht");

  expect(await zeilenInPgboss(mara.personId)).toEqual({});
}, 30_000);
