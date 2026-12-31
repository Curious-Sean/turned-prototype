import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { profilSchema } from "../src/shared/schemas";
import { personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 38: Profil und Motivation, siehe 04-oberflaeche.md, "Motivation", und 02-datenmodell.md. Tage zählen in der
// Zeitzone Europe/Zurich, wie die Woche des Kostenlimits.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

async function profil(cookie: string) {
  const antwort = await u.anfrage("/api/profil", { cookie });
  expect(antwort.status).toBe(200);
  return profilSchema.parse(await antwort.json());
}

/** Beginn des heutigen Tages in Zürich minus `tage` Tage, plus `minute` Minuten, als SQL-Ausdruck. */
function zeitpunkt(tage: number, minute = 1): string {
  return `(date_trunc('day', now() AT TIME ZONE 'Europe/Zurich') - interval '${String(tage)} days' + interval '${String(minute)} minutes') AT TIME ZONE 'Europe/Zurich'`;
}

/** Legt für die Person aktive Minuten an. `lernen`: in einer Session oder beim Wiederholen. */
async function minutenAnlegen(benutzername: string, tage: number[], lernen: boolean, anzahl = 1) {
  const zeilen = tage.flatMap((t) => Array.from({ length: anzahl }, (_, i) => zeitpunkt(t, i + 1)));
  for (const z of zeilen) {
    await u.alsVerwaltung(
      `INSERT INTO aktivitaet (person_id, minute, lernen) SELECT id, ${z}, ${String(lernen)} FROM person WHERE username = '${benutzername}'`,
    );
  }
}

/** Legt für die Person einen beantworteten Versuch mit `xp` an, vor `tage` Tagen. Session und Schritt nur als Halt. */
async function versuchAnlegen(benutzername: string, tage: number, xp: number | null) {
  const person = `(SELECT id FROM person WHERE username = '${benutzername}')`;
  await u.alsVerwaltung(`
    WITH s AS (
      INSERT INTO session (person_id, name, vorwissen, fokus, tiefe, abfrage_abstand, materialtreue, regler)
      VALUES (${person}, 'Probe', 'erstes_lernen', 'verstehen', 'standard', 'schritt', 'normal', '{}') RETURNING id, person_id
    ), sch AS (
      INSERT INTO schritt (person_id, session_id, nr, name) SELECT person_id, id, 1, 'Schritt' FROM s RETURNING id, person_id, session_id
    )
    INSERT INTO versuch (person_id, session_id, schritt_id, art, frage, gestellt_am, beantwortet_am, xp)
    SELECT person_id, session_id, id, 'einschaetzung', 'Frage', ${zeitpunkt(tage)}, ${zeitpunkt(tage, 2)}, ${xp === null ? "NULL" : String(xp)} FROM sch`);
}

describe("Streak", () => {
  test("zählt die Tage in Folge bis heute mit einer aktiven Minute in einer Session oder beim Wiederholen", async () => {
    const cookie = await personAnmelden(u, "ada");
    expect((await profil(cookie)).streak).toBe(0);

    // Heute, gestern, vorgestern gelernt, vor drei Tagen nur anderswo aktiv, vor vier Tagen gelernt.
    await minutenAnlegen("ada", [0, 1, 2, 4], true);
    await minutenAnlegen("ada", [3], false);

    expect((await profil(cookie)).streak).toBe(3);
  });

  test("hält bis zum Ende des Tages: Ohne Lernen heute zählt die Folge bis gestern", async () => {
    const cookie = await personAnmelden(u, "bea");
    await minutenAnlegen("bea", [1, 2], true);
    expect((await profil(cookie)).streak).toBe(2);
  });

  test("eine gemeldete Minute in einer Session zählt für die Streak, eine anderswo nicht", async () => {
    const anderswo = await personAnmelden(u, "cem");
    await u.anfrage("/api/aktivitaet", { cookie: anderswo, methode: "POST" });
    expect((await profil(anderswo)).streak).toBe(0);

    await u.anfrage("/api/aktivitaet", { cookie: anderswo, methode: "POST", body: { lernen: true } });
    expect((await profil(anderswo)).streak).toBe(1);
  });
});

describe("Heatmap", () => {
  test("zeigt 12 Wochen ab Montag mit allen aktiven Minuten pro Tag, Tage nach heute leer", async () => {
    const cookie = await personAnmelden(u, "dan");
    await minutenAnlegen("dan", [0], true, 3);
    await minutenAnlegen("dan", [1], false, 2);

    const { heatmap } = await profil(cookie);

    expect(heatmap).toHaveLength(84);
    const erster = heatmap[0];
    expect(new Date(`${erster?.tag ?? ""}T12:00:00Z`).getUTCDay()).toBe(1);
    const heute = heatmap.findLastIndex((t) => t.minuten !== null);
    expect(heatmap[heute]?.minuten).toBe(3);
    expect(heatmap[heute - 1]?.minuten).toBe(2);
    expect(heatmap[heute - 2]?.minuten).toBe(0);
    expect(heatmap.length - 1 - heute).toBeLessThan(7);
  });

  test("Ticket 307: zählt fertige Socken pro Tag, eine gemeldete Socke zählt heute", async () => {
    const cookie = await personAnmelden(u, "sofia");
    await u.alsVerwaltung(`INSERT INTO socke (person_id, fertig_am) SELECT id, ${zeitpunkt(1)} FROM person WHERE username = 'sofia'`);
    expect((await u.anfrage("/api/strickstueck", { cookie, methode: "POST", body: {} })).status).toBe(204);

    const { heatmap, sockenTage, strickstuecke } = await profil(cookie);

    const heute = heatmap.findLastIndex((t) => t.minuten !== null);
    expect(sockenTage[heute]).toBe(1);
    expect(sockenTage[heute - 1]).toBe(1);
    expect(sockenTage[heute - 2]).toBe(0);
    expect(sockenTage[heute + 1] ?? null).toBeNull();
    expect(strickstuecke).toBe(1);
  });
});

describe("XP", () => {
  test("zählt alle XP und die XP pro Tag der letzten 14 Tage, heute zuletzt", async () => {
    const cookie = await personAnmelden(u, "eva");
    await versuchAnlegen("eva", 0, 10);
    await versuchAnlegen("eva", 0, 6);
    await versuchAnlegen("eva", 2, 1);
    await versuchAnlegen("eva", 13, 4);
    await versuchAnlegen("eva", 14, 100);
    await versuchAnlegen("eva", 1, null);

    const p = await profil(cookie);

    expect(p.xpGesamt).toBe(121);
    expect(p.xpTage).toEqual([4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 16]);
  });
});

describe("Lernzeitziel", () => {
  test("startet bei 15 Minuten pro Tag und zeigt die aktiven Minuten von heute", async () => {
    const cookie = await personAnmelden(u, "fia");
    await minutenAnlegen("fia", [0], false, 3);
    await minutenAnlegen("fia", [1], true, 2);

    const p = await profil(cookie);

    expect(p.ziel).toEqual({ art: "tag", minuten: 15 });
    expect(p.zielStand).toBe(3);
  });

  test("pro Woche zählt die aktiven Minuten seit Montag", async () => {
    const cookie = await personAnmelden(u, "gil");
    await minutenAnlegen("gil", [0], false, 3);
    await minutenAnlegen("gil", [8], true, 5);

    const geaendert = await u.anfrage("/api/ich", { cookie, methode: "PATCH", body: { lernzeitziel: { art: "woche", minuten: 120 } } });
    expect(geaendert.status).toBe(200);

    const p = await profil(cookie);
    expect(p.ziel).toEqual({ art: "woche", minuten: 120 });
    // Vor 8 Tagen liegt immer vor dem Montag dieser Woche, heute immer darin.
    expect(p.zielStand).toBe(3);
  });

  test("weist ein Ziel ausserhalb der Grenzen ab", async () => {
    const cookie = await personAnmelden(u, "hal");
    const zuKlein = await u.anfrage("/api/ich", { cookie, methode: "PATCH", body: { lernzeitziel: { art: "tag", minuten: 0 } } });
    expect(zuKlein.status).toBe(400);
    expect((await profil(cookie)).ziel).toEqual({ art: "tag", minuten: 15 });
  });
});

describe("Verbrauch", () => {
  test("zeigt Dollar und geschätzte Kilowattstunden dieses Monats und den Rest des Kostenlimits dieser Woche", async () => {
    const cookie = await personAnmelden(u, "ida");
    await u.alsVerwaltung(`UPDATE person SET kostenlimit_dollar = 5 WHERE username = 'ida'`);
    const person = `(SELECT id FROM person WHERE username = 'ida')`;
    await u.alsVerwaltung(`
      INSERT INTO tokenverbrauch (person_id, anbieter, modell, zweck, eingabe_tokens, ausgabe_tokens, kosten_dollar, zeitpunkt)
      VALUES (${person}, 'anthropic', 'claude', 'gespraech', 1000000, 500000, 1.25, ${zeitpunkt(0)}),
             (${person}, 'anthropic', 'claude', 'gespraech', 9000000, 0, 3, ${zeitpunkt(40)})`);

    const { verbrauch } = await profil(cookie);

    expect(verbrauch.dollarMonat).toBeCloseTo(1.25);
    // Schätzung ohne Quelle: 0,4 kWh pro Million Tokens, die Steigung aus dem Mockup.
    expect(verbrauch.kwhMonat).toBeCloseTo(0.6);
    expect(verbrauch.limitWoche).toBe(5);
    expect(verbrauch.restWoche).toBeCloseTo(3.75);
  });

  test("der Rest fällt nicht unter null", async () => {
    const cookie = await personAnmelden(u, "jon");
    await u.alsVerwaltung(`UPDATE person SET kostenlimit_dollar = 1 WHERE username = 'jon'`);
    await u.alsVerwaltung(`
      INSERT INTO tokenverbrauch (person_id, anbieter, modell, zweck, kosten_dollar, zeitpunkt)
      SELECT id, 'anthropic', 'claude', 'gespraech', 2, ${zeitpunkt(0)} FROM person WHERE username = 'jon'`);
    expect((await profil(cookie)).verbrauch.restWoche).toBe(0);
  });
});

describe("Turny strickt, Ticket 227", () => {
  test("ein fertiges Strickstück zählt im Profil, beim Stricken an", async () => {
    const cookie = await personAnmelden(u, "strick");
    expect(await profil(cookie)).toMatchObject({ strickstuecke: 0 });

    expect((await u.anfrage("/api/strickstueck", { cookie, methode: "POST" })).status).toBe(204);
    expect((await u.anfrage("/api/strickstueck", { cookie, methode: "POST" })).status).toBe(204);

    expect(await profil(cookie)).toMatchObject({ strickstuecke: 2 });
  });
});

describe("Turnys Laden, Ticket 748", () => {
  test("ein Kauf kostet seinen Preis, schaltet das Theme ein, und nur Gekauftes lässt sich einschalten", async () => {
    const cookie = await personAnmelden(u, "laden");
    const kaufen = (theme: string) => u.anfrage("/api/laden/kauf", { cookie, body: { theme } });
    const einschalten = (theme: string) => u.anfrage("/api/laden/theme", { cookie, body: { theme } });
    const theme = async () => ((await (await u.anfrage("/api/ich", { cookie })).json()) as { theme: string }).theme;
    for (let i = 0; i < 7; i++) await u.anfrage("/api/strickstueck", { cookie, methode: "POST" });

    expect((await kaufen("salbei")).status).toBe(409);
    expect((await einschalten("nacht")).status).toBe(409);
    expect(await theme()).toBe("turned");

    // Zwei Käufe zugleich zahlen nicht mit denselben Socken.
    const zugleich = await Promise.all([kaufen("nacht"), kaufen("nacht")]);
    expect(zugleich.map((a) => a.status).sort()).toEqual([200, 409]);
    expect(await theme()).toBe("nacht");
    expect(await profil(cookie)).toMatchObject({ strickstuecke: 7, sockenImBesitz: 2, themes: ["nacht"] });

    expect((await einschalten("turned")).status).toBe(200);
    expect(await theme()).toBe("turned");
    expect((await einschalten("nacht")).status).toBe(200);
    expect(await profil(cookie)).toMatchObject({ sockenImBesitz: 2 });
  });
});

describe("Glücksrad, Ticket 385", () => {
  test("ein Dreh kostet eine Socke im Besitz, die Heatmap zählt weiter alle gestrickten", async () => {
    const cookie = await personAnmelden(u, "rad");
    const dreh = () => u.anfrage("/api/gluecksrad", { cookie, body: { ansicht: "heute", felder: ["Otitis", "Larynx", "Tinnitus"] } });

    expect((await dreh()).status).toBe(409);
    await u.anfrage("/api/strickstueck", { cookie, methode: "POST" });
    await u.anfrage("/api/strickstueck", { cookie, methode: "POST" });

    const antwort = await dreh();

    expect(antwort.status).toBe(200);
    const { ergebnis, sockenImBesitz } = (await antwort.json()) as { ergebnis: number; sockenImBesitz: number };
    expect([0, 1, 2]).toContain(ergebnis);
    expect(sockenImBesitz).toBe(1);
    const p = await profil(cookie);
    expect(p).toMatchObject({ strickstuecke: 2, sockenImBesitz: 1 });
    expect(p.sockenTage.reduce<number>((a, n) => a + (n ?? 0), 0)).toBe(2);
    expect((await dreh()).status).toBe(200);
    expect((await dreh()).status).toBe(409);
  });

  // Ticket 386: das Rad steht auch auf Wiederholen, auf Seiten unter Inhalte und auf der Themenseite.
  test("der Dreh kennt die Ansichten Wiederholen, Inhalte und Thema, aber keine erfundene", async () => {
    const cookie = await personAnmelden(u, "radansichten");
    for (let i = 0; i < 3; i++) await u.anfrage("/api/strickstueck", { cookie, methode: "POST" });
    const dreh = (ansicht: string) => u.anfrage("/api/gluecksrad", { cookie, body: { ansicht, felder: ["Otitis", "Larynx"] } });

    expect((await dreh("session")).status).toBe(400);
    for (const ansicht of ["wiederholen", "inhalte", "thema"]) expect((await dreh(ansicht)).status, ansicht).toBe(200);
  });
});
