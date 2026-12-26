import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { einladungSchema, freundSchema, offeneEinladungSchema } from "../src/shared/schemas";
import { personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 39: Freunde per Einladungslink, siehe 04-oberflaeche.md, "Freunde", und 05-transparenz-datenschutz.md,
// "Sichtbarkeit". Freunde sehen nur Benutzername, Streak und XP, nie Inhalte.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

async function einladen(cookie: string) {
  const antwort = await u.anfrage("/api/freunde/einladungen", { cookie, methode: "POST" });
  expect(antwort.status).toBe(201);
  return einladungSchema.parse(await antwort.json());
}

async function vorschau(cookie: string, token: string) {
  return u.anfrage(`/api/einladung/${token}`, { cookie });
}

async function annehmen(cookie: string, token: string) {
  return u.anfrage(`/api/einladung/${token}`, { cookie, methode: "POST" });
}

async function freunde(cookie: string) {
  const antwort = await u.anfrage("/api/freunde", { cookie });
  expect(antwort.status).toBe(200);
  return freundSchema.array().parse(await antwort.json());
}

/** Beginn des heutigen Tages in Zürich minus `tage` Tage, plus `minute` Minuten, als SQL-Ausdruck. */
function zeitpunkt(tage: number, minute = 1): string {
  return `(date_trunc('day', now() AT TIME ZONE 'Europe/Zurich') - interval '${String(tage)} days' + interval '${String(minute)} minutes') AT TIME ZONE 'Europe/Zurich'`;
}

/** Eine Lernminute vor `tage` Tagen. */
async function gelernt(benutzername: string, tage: number[]) {
  for (const t of tage) {
    await u.alsVerwaltung(`INSERT INTO aktivitaet (person_id, minute, lernen) SELECT id, ${zeitpunkt(t)}, true FROM person WHERE username = '${benutzername}'`);
  }
}

/** Ein beantworteter Versuch mit `xp` vor `tage` Tagen, mit Frage und Antwort als Inhalt der Person. */
async function versuchAnlegen(benutzername: string, tage: number, xp: number, inhalt = "Geheimer Inhalt") {
  const person = `(SELECT id FROM person WHERE username = '${benutzername}')`;
  await u.alsVerwaltung(`
    WITH s AS (
      INSERT INTO session (person_id, name, vorwissen, fokus, tiefe, abfrage_abstand, materialtreue, regler)
      VALUES (${person}, '${inhalt}', 'erstes_lernen', 'verstehen', 'standard', 'schritt', 'normal', '{}') RETURNING id, person_id
    ), sch AS (
      INSERT INTO schritt (person_id, session_id, nr, name) SELECT person_id, id, 1, '${inhalt}' FROM s RETURNING id, person_id, session_id
    )
    INSERT INTO versuch (person_id, session_id, schritt_id, art, frage, antwort, gestellt_am, beantwortet_am, xp)
    SELECT person_id, session_id, id, 'einschaetzung', '${inhalt}', '${inhalt}', ${zeitpunkt(tage)}, ${zeitpunkt(tage, 2)}, ${String(xp)} FROM sch`);
}

/** Zwei bestätigte Freunde. */
async function befreunden(a: string, b: string) {
  const { token } = await einladen(a);
  expect((await annehmen(b, token)).status).toBe(204);
}

describe("Einladung per Link", () => {
  test("vor dem Bestätigen zeigt der Link nur den Benutzernamen, danach sind beide Freunde", async () => {
    const ina = await personAnmelden(u, "ina");
    const jon = await personAnmelden(u, "jon");
    const { token } = await einladen(ina);

    const v = await vorschau(jon, token);
    expect(v.status).toBe(200);
    expect(await v.json()).toEqual({ benutzername: "ina" });
    expect(await freunde(jon)).toEqual([]);

    expect((await annehmen(jon, token)).status).toBe(204);

    expect((await freunde(ina)).map((f) => f.benutzername)).toEqual(["jon"]);
    expect((await freunde(jon)).map((f) => f.benutzername)).toEqual(["ina"]);
  });
});

describe("Regeln des Links", () => {
  test("gilt nur einmal", async () => {
    const a = await personAnmelden(u, "kai");
    const b = await personAnmelden(u, "lou");
    const c = await personAnmelden(u, "mia");
    const { token } = await einladen(a);
    expect((await annehmen(b, token)).status).toBe(204);

    expect((await vorschau(c, token)).status).toBe(404);
    expect((await annehmen(c, token)).status).toBe(404);
    expect((await freunde(c)).map((f) => f.benutzername)).toEqual([]);
  });

  test("gilt 7 Tage", async () => {
    const a = await personAnmelden(u, "nic");
    const b = await personAnmelden(u, "ole");
    const { token, gueltigBis } = await einladen(a);
    const tage = (new Date(gueltigBis).getTime() - Date.now()) / 86_400_000;
    expect(tage).toBeGreaterThan(6.99);
    expect(tage).toBeLessThanOrEqual(7);

    await u.alsVerwaltung(`UPDATE freundschaft SET gueltig_bis = now() - interval '1 second' WHERE status = 'eingeladen'
      AND person_id = (SELECT id FROM person WHERE username = 'nic')`);

    expect((await vorschau(b, token)).status).toBe(404);
    expect((await annehmen(b, token)).status).toBe(404);
  });

  test("lässt sich widerrufen, danach gilt er nicht mehr", async () => {
    const a = await personAnmelden(u, "pia");
    const b = await personAnmelden(u, "quin");
    const { id, token } = await einladen(a);
    const offen = await u.anfrage("/api/freunde/einladungen", { cookie: a });
    expect(offeneEinladungSchema.array().parse(await offen.json()).map((e) => e.id)).toEqual([id]);

    // Nur die einladende Person widerruft.
    expect((await u.anfrage(`/api/freunde/einladungen/${id}`, { cookie: b, methode: "DELETE" })).status).toBe(404);
    expect((await u.anfrage(`/api/freunde/einladungen/${id}`, { cookie: a, methode: "DELETE" })).status).toBe(204);

    expect((await annehmen(b, token)).status).toBe(404);
    expect(await (await u.anfrage("/api/freunde/einladungen", { cookie: a })).json()).toEqual([]);
  });

  test("den eigenen Link kann man nicht annehmen, einen zweiten zwischen Freunden auch nicht", async () => {
    const a = await personAnmelden(u, "rex");
    const b = await personAnmelden(u, "sam");
    const { token } = await einladen(a);
    expect((await annehmen(a, token)).status).toBe(409);
    await befreunden(b, a);

    expect((await annehmen(b, token)).status).toBe(409);
    expect((await freunde(a)).map((f) => f.benutzername)).toEqual(["sam"]);
  });
});

describe("Was Freunde sehen", () => {
  test("Benutzername, Streak, Wochen-XP, XP je Tag und ob das Lernzeitziel erreicht ist, nicht das Ziel selbst und keine Inhalte", async () => {
    const a = await personAnmelden(u, "tom");
    const b = await personAnmelden(u, "uma");
    await befreunden(a, b);
    await u.anfrage("/api/ich", { cookie: b, methode: "PATCH", body: { lernzeitziel: { art: "woche", minuten: 150 } } });
    await u.anfrage("/api/themen", { cookie: b, methode: "POST", body: { name: "Geheimer Inhalt" } });
    await gelernt("uma", [0, 1, 2, 5]);
    await versuchAnlegen("uma", 1, 30);
    await versuchAnlegen("uma", 6, 5);
    await versuchAnlegen("uma", 7, 100);
    await versuchAnlegen("uma", 13, 2);
    await versuchAnlegen("uma", 14, 1000);

    const antwort = await u.anfrage("/api/freunde", { cookie: a });
    const text = await antwort.text();

    expect(text).not.toContain("Geheimer Inhalt");
    expect(text).not.toContain("150");
    expect(JSON.parse(text)).toEqual([
      { benutzername: "uma", streak: 3, xpWoche: 35, xpTage: [2, 0, 0, 0, 0, 0, 100, 5, 0, 0, 0, 0, 30, 0], zielErreicht: false },
    ]);
  });

  test("die XP von heute zählen mit, auch in den Wochen-XP", async () => {
    const a = await personAnmelden(u, "vic");
    const b = await personAnmelden(u, "wim");
    await befreunden(a, b);
    await versuchAnlegen("wim", 0, 40);
    await versuchAnlegen("wim", 6, 2);

    const [w] = await freunde(a);

    expect(w?.xpWoche).toBe(42);
    expect(w?.xpTage[13]).toBe(40);
  });

  test("XP ausblenden wirkt nur auf die eigene Anzeige, Freunde sehen die XP weiter", async () => {
    const a = await personAnmelden(u, "xan");
    const b = await personAnmelden(u, "yul");
    await befreunden(a, b);
    await versuchAnlegen("yul", 1, 40);
    expect((await u.anfrage("/api/ich", { cookie: b, methode: "PATCH", body: { xpAnzeigen: false } })).status).toBe(200);

    const [y] = await freunde(a);

    expect(y?.xpWoche).toBe(40);
    expect(y?.xpTage[12]).toBe(40);
  });

  test("schaltet ein Freund seinen Streak aus, sehen Freunde ihn weiter (Ticket 277)", async () => {
    const a = await personAnmelden(u, "lio");
    const b = await personAnmelden(u, "noa");
    await befreunden(a, b);
    await gelernt("noa", [1, 2]);
    const schalten = (an: boolean) => u.anfrage("/api/ich", { cookie: b, methode: "PATCH", body: { streakAnzeigen: an } });
    expect((await schalten(false)).status).toBe(200);
    await gelernt("noa", [0]);
    await versuchAnlegen("noa", 1, 40);

    expect((await freunde(a)).map((f) => [f.benutzername, f.streak, f.xpWoche])).toEqual([["noa", 3, 40]]);
  });

  test("ob das Lernzeitziel erreicht ist, zählt wie bei der Person selbst: heute oder seit Montag", async () => {
    const a = await personAnmelden(u, "ada");
    const b = await personAnmelden(u, "ben");
    const c = await personAnmelden(u, "cid");
    await befreunden(a, b);
    await befreunden(a, c);
    await u.anfrage("/api/ich", { cookie: b, methode: "PATCH", body: { lernzeitziel: { art: "tag", minuten: 5 } } });
    await u.anfrage("/api/ich", { cookie: c, methode: "PATCH", body: { lernzeitziel: { art: "woche", minuten: 30 } } });
    // ben: 5 aktive Minuten heute. cid: 5 heute, 30 vor 8 Tagen, also vor dem Montag dieser Woche.
    for (const minute of [1, 2, 3, 4, 5]) {
      await u.alsVerwaltung(`INSERT INTO aktivitaet (person_id, minute, lernen) SELECT id, ${zeitpunkt(0, minute)}, true FROM person WHERE username IN ('ben', 'cid')`);
    }
    await u.alsVerwaltung(`INSERT INTO aktivitaet (person_id, minute, lernen) SELECT id, ${zeitpunkt(8)} + m * interval '1 minute', true
      FROM person, generate_series(0, 29) AS m WHERE username = 'cid'`);

    const liste = await freunde(a);

    expect(liste.map((f) => [f.benutzername, f.zielErreicht])).toEqual([["ben", true], ["cid", false]]);
  });

  test("wer nicht befreundet ist, sieht nichts, auch nicht mit offener Einladung", async () => {
    const a = await personAnmelden(u, "zoe");
    const b = await personAnmelden(u, "abe");
    const fremd = await personAnmelden(u, "bob");
    await einladen(a);
    await befreunden(a, b);

    expect(await freunde(fremd)).toEqual([]);
    expect((await freunde(b)).map((f) => f.benutzername)).toEqual(["zoe"]);
  });
});


describe("Blockieren", () => {
  async function blockieren(cookie: string, benutzername: string) {
    return u.anfrage("/api/blockieren", { cookie, methode: "POST", body: { benutzername } });
  }

  test("beendet die Freundschaft, danach sehen beide einander nicht mehr", async () => {
    const a = await personAnmelden(u, "cas");
    const b = await personAnmelden(u, "dex");
    const c = await personAnmelden(u, "eli");
    await befreunden(a, b);
    await befreunden(a, c);

    expect((await blockieren(b, "cas")).status).toBe(204);

    expect((await freunde(a)).map((f) => f.benutzername)).toEqual(["eli"]);
    expect(await freunde(b)).toEqual([]);
  });

  test("danach führt kein neuer Link mehr zusammen, und der Link zeigt keinen Namen", async () => {
    const a = await personAnmelden(u, "fay");
    const b = await personAnmelden(u, "gus");
    await befreunden(a, b);
    expect((await blockieren(a, "gus")).status).toBe(204);

    const vonA = await einladen(a);
    expect((await vorschau(b, vonA.token)).status).toBe(404);
    expect((await annehmen(b, vonA.token)).status).toBe(404);
    const vonB = await einladen(b);
    expect((await vorschau(a, vonB.token)).status).toBe(404);
    expect((await annehmen(a, vonB.token)).status).toBe(404);
    expect(await freunde(a)).toEqual([]);
    expect(await freunde(b)).toEqual([]);
  });

  test("geht jederzeit, auch zweimal, aber nicht gegen Fremde, damit niemand Benutzernamen ausprobiert", async () => {
    const a = await personAnmelden(u, "hep");
    const b = await personAnmelden(u, "ivo");
    await personAnmelden(u, "jul");
    await befreunden(a, b);

    expect((await blockieren(a, "ivo")).status).toBe(204);
    expect((await blockieren(b, "hep")).status).toBe(204);
    expect((await blockieren(a, "jul")).status).toBe(404);
    expect((await blockieren(a, "gibt-es-nicht")).status).toBe(404);
    expect((await blockieren(a, "hep")).status).toBe(404);
  });
});

describe("Blockieren zurücknehmen", () => {
  async function blockierte(cookie: string): Promise<unknown> {
    const antwort = await u.anfrage("/api/blockiert", { cookie });
    expect(antwort.status).toBe(200);
    return antwort.json();
  }

  async function zuruecknehmen(cookie: string, benutzername: string) {
    return u.anfrage(`/api/blockiert/${benutzername}`, { cookie, methode: "DELETE" });
  }

  test("die blockierende Person sieht, wen sie blockiert hat, und nimmt es zurück; Freunde werden beide erst mit neuer Einladung", async () => {
    const a = await personAnmelden(u, "kim");
    const b = await personAnmelden(u, "lia");
    await befreunden(a, b);
    expect((await u.anfrage("/api/blockieren", { cookie: a, methode: "POST", body: { benutzername: "lia" } })).status).toBe(204);
    expect(await blockierte(a)).toEqual(["lia"]);

    expect((await zuruecknehmen(a, "lia")).status).toBe(204);

    expect(await blockierte(a)).toEqual([]);
    expect(await freunde(a)).toEqual([]);
    expect(await freunde(b)).toEqual([]);
    await befreunden(b, a);
    expect((await freunde(a)).map((f) => f.benutzername)).toEqual(["lia"]);
  });

  test("nur die blockierende Person kann es, die blockierte sieht keinen Eintrag", async () => {
    const a = await personAnmelden(u, "max");
    const b = await personAnmelden(u, "ned");
    await befreunden(a, b);
    expect((await u.anfrage("/api/blockieren", { cookie: a, methode: "POST", body: { benutzername: "ned" } })).status).toBe(204);

    expect(await blockierte(b)).toEqual([]);
    expect((await zuruecknehmen(b, "max")).status).toBe(404);
    expect((await zuruecknehmen(a, "gibt-es-nicht")).status).toBe(404);

    const { token } = await einladen(b);
    expect((await annehmen(a, token)).status).toBe(404);
    expect(await blockierte(a)).toEqual(["ned"]);
  });
});

describe("Zugriff der App-Rolle", () => {
  // Die Funktionen der Migration 0074 gehen an der Row-Level Security vorbei. Darum liest turned_app die Tabellen nie
  // direkt, und ohne Person in der Sitzung liefern die Funktionen nichts.
  async function alsApp(sql: string) {
    const client = await u.db.pool.connect();
    try {
      return await client.query(sql);
    } finally {
      client.release();
    }
  }

  test("liest und schreibt freundschaft, challenge und challenge_teilnahme nicht direkt", async () => {
    for (const tabelle of ["freundschaft", "challenge", "challenge_teilnahme"]) {
      await expect(alsApp(`SELECT count(*) FROM ${tabelle}`)).rejects.toThrow(/permission denied/);
      await expect(alsApp(`DELETE FROM ${tabelle}`)).rejects.toThrow(/permission denied/);
    }
  });

  test("ruft die inneren Hilfsfunktionen nicht auf, und ohne Person bricht jede Funktion ab", async () => {
    await expect(alsApp("SELECT freunde_ids()")).rejects.toThrow(/permission denied/);
    await expect(alsApp("SELECT freunde_blockiert('a', 'b')")).rejects.toThrow(/permission denied/);
    await expect(alsApp("SELECT * FROM freunde_zahlen('Europe/Zurich')")).rejects.toThrow(/Keine Person/);
    await expect(alsApp("SELECT * FROM challenge_liste('Europe/Zurich')")).rejects.toThrow(/Keine Person/);
  });
});
