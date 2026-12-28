import pg from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { KalenderAbrufFehler } from "../src/server/kalender-abruf";
import { externeKalenderSchema, fehlerSchema } from "../src/shared/schemas";
import { personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";
import { zipLesen } from "./zip";

// Ticket 393: externe Kalender über einen iCal-Link. Der Abruf selbst (Schutz vor SSRF, Limits) ist in
// kalender-abruf.test.ts geprüft; hier antwortet an seiner Stelle eine Attrappe je Link.

/** Ein Link, wie Google ihn als "Privatadresse" ausgibt: Wer ihn kennt, sieht den Kalender. */
const GEHEIM = "https://calendar.google.com/calendar/ical/anna%40gmail.com/private-9f8e7d6c5b4a39281706f5e4d3c2b1a0/basic.ics";

const dateien = new Map<string, string | Error>();
let uhr = new Date("2027-01-10T09:00:00Z");
let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen([], undefined, {
    jetzt: () => uhr,
    kalenderAbruf: (link) => {
      const datei = dateien.get(link);
      if (datei === undefined) return Promise.reject(new KalenderAbrufFehler("nicht_erreichbar"));
      return datei instanceof Error ? Promise.reject(datei) : Promise.resolve(datei);
    },
  });
});
afterAll(async () => {
  await u.schliessen();
});
afterEach(() => {
  vi.restoreAllMocks();
});

const ics = (name: string | null, ...termine: [string, string][]) =>
  [
    "BEGIN:VCALENDAR",
    ...(name ? [`X-WR-CALNAME:${name}`] : []),
    ...termine.flatMap(([titel, datum]) => ["BEGIN:VEVENT", `UID:${titel}`, `SUMMARY:${titel}`, `DTSTART;VALUE=DATE:${datum}`, "END:VEVENT"]),
    "END:VCALENDAR",
  ].join("\r\n");

async function verbinden(cookie: string, link: string) {
  return u.anfrage("/api/kalender-extern", { cookie, body: { link } });
}
async function lesen(cookie: string) {
  return externeKalenderSchema.parse(await (await u.anfrage("/api/kalender-extern", { cookie })).json());
}

/** Der Inhalt jeder Tabelle als ein Text, gelesen als Superuser an Row-Level Security vorbei. */
async function alleTabellen(): Promise<string> {
  const c = new pg.Client({ connectionString: u.verwaltungUrl });
  await c.connect();
  try {
    const { rows: tabellen } = await c.query<{ name: string }>("SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public'");
    let alles = "";
    for (const t of tabellen) {
      const { rows } = await c.query<{ zeile: string }>(`SELECT row_to_json(x)::text AS zeile FROM "${t.name}" x`);
      alles += rows.map((z) => z.zeile).join("\n");
    }
    return alles;
  } finally {
    await c.end();
  }
}

describe("externen Kalender verbinden", () => {
  test("die Termine erscheinen mit dem Namen des Kalenders als Quelle, der Link in keiner Antwort", async () => {
    const cookie = await personAnmelden(u, "anna");
    dateien.set(GEHEIM, ics("Stundenplan", ["Anatomie", "20270111"], ["Physiologie", "20270112"]));

    const antwort = await verbinden(cookie, GEHEIM);
    const text = await antwort.text();

    expect(antwort.status).toBe(201);
    expect(text).not.toContain("private-9f8e7d6c5b4a39281706f5e4d3c2b1a0");
    const gelesen = await lesen(cookie);
    expect(gelesen.kalender.map((k) => k.name)).toEqual(["Stundenplan"]);
    expect(gelesen.termine.map(({ name, quelle, datum }) => ({ name, quelle, datum }))).toEqual([
      { name: "Anatomie", quelle: "Stundenplan", datum: "2027-01-11" },
      { name: "Physiologie", quelle: "Stundenplan", datum: "2027-01-12" },
    ]);
    expect(JSON.stringify(gelesen)).not.toContain("private-9f8e7d6c5b4a39281706f5e4d3c2b1a0");
  });

  test("ohne Namen heisst die Quelle iCal, ein zweiter ohne Namen iCal 2", async () => {
    const cookie = await personAnmelden(u, "bert");
    dateien.set("https://a.example/1.ics", ics(null, ["Eins", "20270111"]));
    dateien.set("https://a.example/2.ics", ics(null, ["Zwei", "20270111"]));

    await verbinden(cookie, "https://a.example/1.ics");
    await verbinden(cookie, "https://a.example/2.ics");

    expect((await lesen(cookie)).kalender.map((k) => k.name)).toEqual(["iCal", "iCal 2"]);
  });

  test("externe Termine stehen nicht in der ICS-Datei", async () => {
    const cookie = await personAnmelden(u, "carl");
    dateien.set("https://b.example/x.ics", ics("Privat", ["Zahnarzt", "20270111"]));
    await verbinden(cookie, "https://b.example/x.ics");

    const datei = await (await u.anfrage("/api/termine.ics", { cookie })).text();

    expect(datei).toContain("BEGIN:VCALENDAR");
    expect(datei).not.toContain("Zahnarzt");
  });

  test("eine andere Person sieht den Kalender nicht und kann ihn nicht trennen", async () => {
    const anna = await personAnmelden(u, "dora");
    const fremd = await personAnmelden(u, "emil");
    dateien.set("https://c.example/x.ics", ics("Doras Kalender", ["Geheimtermin", "20270111"]));
    await verbinden(anna, "https://c.example/x.ics");
    const [kalender] = (await lesen(anna)).kalender;

    const getrennt = await u.anfrage(`/api/kalender-extern/${kalender?.id ?? ""}`, { cookie: fremd, methode: "DELETE" });

    expect(getrennt.status).toBe(404);
    expect(await lesen(fremd)).toEqual({ kalender: [], termine: [] });
    expect((await lesen(anna)).termine.map((t) => t.name)).toEqual(["Geheimtermin"]);
  });

  test("Trennen löscht den Link und alle übernommenen Termine", async () => {
    const cookie = await personAnmelden(u, "fritz");
    const link = "https://d.example/private-trennen-1234567890abcdef.ics";
    dateien.set(link, ics("Weg damit", ["Termin A", "20270111"], ["Termin B", "20270113"]));
    await verbinden(cookie, link);
    const [kalender] = (await lesen(cookie)).kalender;

    const getrennt = await u.anfrage(`/api/kalender-extern/${kalender?.id ?? ""}`, { cookie, methode: "DELETE" });

    expect(getrennt.status).toBe(204);
    expect(await lesen(cookie)).toEqual({ kalender: [], termine: [] });
    const alles = await alleTabellen();
    expect(alles).not.toContain("private-trennen-1234567890abcdef");
    expect(alles).not.toContain("Termin A");
  });

  test("der Datenexport enthält den Kalender und seine Termine, aber nicht den Link", async () => {
    const cookie = await personAnmelden(u, "hugo");
    const link = "https://j.example/private-export-abcdef0123456789.ics";
    dateien.set(link, ics("Hugos Kalender", ["Exporttermin", "20270111"]));
    await verbinden(cookie, link);

    const zip = zipLesen(new Uint8Array(await (await u.anfrage("/api/export", { cookie })).arrayBuffer()));
    const alles = [...zip.values()].map((d) => new TextDecoder().decode(d)).join("\n");

    expect(alles).toContain("Hugos Kalender");
    expect(alles).toContain("Exporttermin");
    expect(alles).not.toContain("private-export-abcdef0123456789");
  });

  test("mehr als fünf Kalender lassen sich nicht verbinden", async () => {
    const cookie = await personAnmelden(u, "gina");
    for (let i = 1; i <= 6; i++) dateien.set(`https://e.example/${String(i)}.ics`, ics(`K${String(i)}`));
    for (let i = 1; i <= 5; i++) expect((await verbinden(cookie, `https://e.example/${String(i)}.ics`)).status).toBe(201);

    const sechster = await verbinden(cookie, "https://e.example/6.ics");

    expect(sechster.status).toBe(409);
    expect(fehlerSchema.parse(await sechster.json()).code).toBe("zu_viele_kalender");
  });
});

describe("ungültige und nicht erreichbare Links", () => {
  test.each([
    ["ungueltig", "kalender_link_ungueltig"],
    ["intern", "kalender_link_intern"],
    ["nicht_erreichbar", "kalender_nicht_erreichbar"],
    ["zeitlimit", "kalender_nicht_erreichbar"],
    ["zu_gross", "kalender_zu_gross"],
  ] as const)("Abruf scheitert mit %s: Code %s, der Link steht in keiner Antwort und keinem Protokoll", async (grund, code) => {
    const cookie = await personAnmelden(u, `h_${grund}`);
    const link = `https://f.example/private-${grund}-geheim-0123456789.ics`;
    dateien.set(link, new KalenderAbrufFehler(grund));
    const protokoll = protokollMitschreiben();

    const antwort = await verbinden(cookie, link);
    const text = await antwort.text();

    expect(antwort.status).toBeGreaterThanOrEqual(400);
    expect(antwort.status).toBeLessThan(500);
    expect(fehlerSchema.parse(JSON.parse(text)).code).toBe(code);
    expect(text).not.toContain("geheim-0123456789");
    expect(protokoll().join("\n")).not.toContain("geheim-0123456789");
    expect((await lesen(cookie)).kalender).toEqual([]);
  });

  test("eine Antwort, die kein Kalender ist, gibt kein_kalender", async () => {
    const cookie = await personAnmelden(u, "ilse");
    dateien.set("https://g.example/login", "<html>Bitte anmelden</html>");

    const antwort = await verbinden(cookie, "https://g.example/login");

    expect(antwort.status).toBe(422);
    expect(fehlerSchema.parse(await antwort.json()).code).toBe("kein_kalender");
  });

  test("ein unerwarteter Fehler mit dem Link im Wortlaut nennt ihn weder in der Antwort noch im Protokoll", async () => {
    const cookie = await personAnmelden(u, "jan");
    const link = "https://h.example/private-unerwartet-geheim-9876543210.ics";
    dateien.set(link, new Error(`getaddrinfo failed for ${link}`));
    const protokoll = protokollMitschreiben();

    const antwort = await verbinden(cookie, link);
    const text = await antwort.text();

    expect(antwort.status).toBe(500);
    expect(text).not.toContain("geheim-9876543210");
    expect(protokoll().join("\n")).not.toContain("geheim-9876543210");
  });
});

describe("erneut lesen", () => {
  test("liest erst nach einer Stunde neu, scheitert der Abruf, bleiben die alten Termine", async () => {
    const cookie = await personAnmelden(u, "kim");
    const link = "https://k.example/x.ics";
    dateien.set(link, ics("Kim", ["Alt", "20270111"]));
    await verbinden(cookie, link);
    dateien.set(link, ics("Kim", ["Neu", "20270112"]));
    const aktualisieren = async () =>
      externeKalenderSchema.parse(await (await u.anfrage("/api/kalender-extern/aktualisieren", { cookie, body: {} })).json());

    expect((await aktualisieren()).termine.map((t) => t.name)).toEqual(["Alt"]);
    uhr = new Date(uhr.getTime() + 61 * 60 * 1000);
    expect((await aktualisieren()).termine.map((t) => t.name)).toEqual(["Neu"]);
    uhr = new Date(uhr.getTime() + 61 * 60 * 1000);
    dateien.set(link, new KalenderAbrufFehler("nicht_erreichbar"));
    const alt = await aktualisieren();
    expect(alt.termine.map((t) => t.name)).toEqual(["Neu"]);
    // Ticket 594: Die Planung sagt, dass der Stand alt ist, bis ein Abruf wieder klappt.
    expect(alt.kalender.map((k) => k.veraltet)).toEqual([true]);
    uhr = new Date(uhr.getTime() + 61 * 60 * 1000);
    dateien.set(link, ics("Kim", ["Neu", "20270112"]));
    expect((await aktualisieren()).kalender.map((k) => k.veraltet)).toEqual([false]);
  });
});

/** Schreibt mit, was der Server auf die Konsole gibt. */
function protokollMitschreiben(): () => string[] {
  const zeilen: string[] = [];
  for (const art of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, art).mockImplementation((...teile: unknown[]) => {
      zeilen.push(teile.map((t) => (t instanceof Error ? `${t.message} ${t.stack ?? ""}` : String(t))).join(" "));
    });
  }
  return () => zeilen;
}
