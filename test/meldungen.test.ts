import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { administratorMachen } from "../src/server/konto";
import { meldungAnhaengeAufraeumen } from "../src/server/meldungen";
import { meldungLeserSchema, meldungenSchema, type MeldungEntwicklung } from "../src/shared/schemas";
import { pdfBauen } from "./pdf";
import { pngBauen } from "./png";
import { alleEreignisse, personAnmelden, umgebungErstellen, type Umgebung, turnyFragen } from "./umgebung";

// Ticket 72: Meldungen aus dem Feedback-Fenster gehen anonym an den Gründer. Nur der Administrator liest sie.

let u: Umgebung;
/** Ticket 663: was an turned.ch ginge. Die erste Meldung kommt an, die zweite nicht. */
const entwicklung: MeldungEntwicklung[] = [];
beforeAll(async () => {
  u = await umgebungErstellen(["hallo.sse"], undefined, { anEntwicklung: (m) => Promise.resolve(entwicklung.push(m) === 1) });
});
afterAll(async () => {
  await u.schliessen();
});

async function meldungenDesAdministrators(): Promise<ReturnType<typeof meldungenSchema.parse>> {
  const cookie = await personAnmelden(u, `admin${String(Math.random()).slice(2, 8)}`);
  const ich = await u.anfrage("/api/ich", { cookie });
  const { benutzername } = (await ich.json()) as { benutzername: string };
  await administratorMachen(u.auth, benutzername);
  const antwort = await u.anfrage("/api/admin/meldungen", { cookie });
  expect(antwort.status).toBe(200);
  return meldungenSchema.parse(await antwort.json());
}

describe("Eine Meldung führt nicht zur Person", () => {
  test("die Tabelle hat nur Ort, Kategorien, Freitext, Kontext, Fassung des Häkchens und Tag, ohne Fremdschlüssel", async () => {
    const db = new pg.Client({ connectionString: u.verwaltungUrl });
    await db.connect();
    try {
      const spalten = await db.query<{ name: string; typ: string }>(
        "SELECT column_name AS name, data_type AS typ FROM information_schema.columns WHERE table_name = 'meldung' ORDER BY column_name",
      );
      const fremd = await db.query("SELECT 1 FROM pg_constraint WHERE conrelid = 'meldung'::regclass AND contype = 'f'");

      expect(spalten.rows.map((s) => s.name)).toEqual(["freitext", "haekchen_fassung", "id", "kategorien", "kontext", "ort", "tag"]);
      // Nur der Tag, keine Uhrzeit: Sie liesse sich mit Protokollen der Person abgleichen.
      expect(spalten.rows.find((s) => s.name === "tag")?.typ).toBe("date");
      expect(fremd.rowCount).toBe(0);
    } finally {
      await db.end();
    }
  });

  test("ohne Häkchen geht nur Ort, Kategorien und Freitext, der Kontext bleibt leer", async () => {
    const cookie = await personAnmelden(u, "paula");
    const turny = await alleEreignisse(await turnyFragen(u, cookie, "Hallo"));
    const fertig = turny.at(-1);
    if (fertig?.art !== "fertig") throw new Error("Turny antwortete nicht");

    const antwort = await u.anfrage("/api/meldungen", {
      cookie,
      body: {
        ort: "turny",
        kategorien: ["frage_unklar"],
        freitext: "Ohne Kontext",
        kontextMitschicken: false,
        nachrichtId: fertig.nachricht.id,
      },
    });

    expect(antwort.status).toBe(204);
    const meldung = (await meldungenDesAdministrators()).find((m) => m.freitext === "Ohne Kontext");
    expect(meldung).toMatchObject({ ort: "turny", kategorien: ["frage_unklar"], kontext: null });
  });

  test("mit Häkchen geht eine Kopie der Turny-Nachricht mit Modell und Fassung des Prompts mit", async () => {
    const u2 = await umgebungErstellen(["hallo.sse"]);
    try {
      const cookie = await personAnmelden(u2, "rosa");
      const fertig = (await alleEreignisse(await turnyFragen(u2, cookie, "Hallo"))).at(-1);
      if (fertig?.art !== "fertig") throw new Error("Turny antwortete nicht");

      await u2.anfrage("/api/meldungen", {
        cookie,
        body: { ort: "turny", kategorien: ["inhalt_falsch"], kontextMitschicken: true, nachrichtId: fertig.nachricht.id },
      });

      const admin = await personAnmelden(u2, "sven");
      await administratorMachen(u2.auth, "sven");
      const [meldung] = meldungenSchema.parse(await (await u2.anfrage("/api/admin/meldungen", { cookie: admin })).json());
      expect(meldung?.kontext).toEqual({
        wortlaut: "Hallo, ich bin Turny. Was möchtest du lernen?",
        modell: expect.stringMatching(/^anthropic\//) as string,
        promptFassung: expect.stringMatching(/^[0-9a-f]{12}$/) as string,
        vorherPerson: "Hallo",
      });
    } finally {
      await u2.schliessen();
    }
  });

  test("Ticket 316: jede Person sieht die Benutzernamen der Administratoren, sonst niemanden", async () => {
    await personAnmelden(u, "tilda");
    await administratorMachen(u.auth, "tilda");
    const cookie = await personAnmelden(u, "ulla");

    const leser = meldungLeserSchema.parse(await (await u.anfrage("/api/meldungen/leser", { cookie })).json());

    expect(leser.administratoren).toContain("tilda");
    expect(leser.administratoren).not.toContain("ulla");
  });

  test("andere als der Administrator bekommen 403", async () => {
    const cookie = await personAnmelden(u, "quirin");

    const antwort = await u.anfrage("/api/admin/meldungen", { cookie });

    expect(antwort.status).toBe(403);
  });
});

// Ticket 357, entschieden am 22.12.2026 vom Gründer: ein Dokument oder Bild zur Meldung, gelöscht mit der Meldung.
function mitAnhang(freitext: string, datei: File): FormData {
  const formular = new FormData();
  formular.set("eingabe", JSON.stringify({ ort: "feedback", kategorien: [], freitext, kontextMitschicken: false }));
  formular.set("datei", datei);
  return formular;
}

describe("Ticket 357: Datei anhängen", () => {
  test("die Verwaltung bekommt die Datei, und sie verschwindet mit ihrer Meldung", async () => {
    const cookie = await personAnmelden(u, "vera");
    const bild = pngBauen(3, 2);
    const gesendet = await u.anfrage("/api/meldungen", { cookie, body: mitAnhang("Mit Screenshot", new File([bild], "bildschirm.png")) });
    expect(gesendet.status).toBe(204);

    const meldung = (await meldungenDesAdministrators()).find((m) => m.freitext === "Mit Screenshot");
    expect(meldung?.anhang).toEqual({ art: "image/png", groesse: bild.length });
    const admin = await personAnmelden(u, "wanda");
    await administratorMachen(u.auth, "wanda");
    const pfad = `/api/admin/meldungen/${meldung?.id ?? ""}/anhang`;
    const geladen = await u.anfrage(pfad, { cookie: admin });
    expect(geladen.status).toBe(200);
    expect(new Uint8Array(await geladen.arrayBuffer())).toEqual(bild);

    await u.alsVerwaltung(`DELETE FROM meldung WHERE id = '${meldung?.id ?? ""}'`);

    expect((await u.anfrage(pfad, { cookie: admin })).status).toBe(404);
    const db = new pg.Client({ connectionString: u.verwaltungUrl });
    await db.connect();
    try {
      expect((await db.query("SELECT 1 FROM meldung_anhang")).rowCount).toBe(0);
    } finally {
      await db.end();
    }
  });

  test("der Server nimmt nur Dokumente und Bilder in den Grössen des Uploads an", async () => {
    const cookie = await personAnmelden(u, "xaver");
    const senden = (name: string, daten: Uint8Array<ArrayBuffer>) =>
      u.anfrage("/api/meldungen", { cookie, body: mitAnhang(`Anhang ${name}`, new File([daten], name)) });
    const text = (inhalt: string) => new TextEncoder().encode(inhalt);
    // Ein Bild über 20 MB, wie in eigenen Notizen: Die Bytes beginnen wie ein PNG.
    const grossesBild = new Uint8Array(20 * 1024 * 1024 + 1);
    grossesBild.set(pngBauen(1, 1));

    expect((await senden("programm.exe", text("MZ\u0090\u0000"))).status).toBe(400);
    expect((await senden("tarnung.png", text("kein Bild, nur Text"))).status).toBe(400);
    expect((await senden("notizen.md", new Uint8Array([0xff, 0xfe, 0x00, 0xd8]))).status).toBe(400);
    expect((await senden("gross.png", grossesBild)).status).toBe(413);
    expect((await senden("skript.pdf", new Uint8Array(pdfBauen([{ zeilen: ["Seite eins"] }])))).status).toBe(204);
    expect((await senden("notizen.md", text("# Notizen"))).status).toBe(204);

    const anhaenge = (await meldungenDesAdministrators()).filter((m) => m.freitext.startsWith("Anhang ")).map((m) => m.anhang?.art);
    expect(anhaenge.sort()).toEqual(["application/pdf", "text/markdown"]);
  });
});

// Ticket 367, entschieden am 22.12.2026 vom Gründer: Nur der Administrator löscht eine Meldung, Anhänge löscht der Server
// 90 Tage nach der Meldung von selbst.
describe("Ticket 367: Meldungen löschen", () => {
  async function meldungMitBild(name: string, freitext: string): Promise<string> {
    const cookie = await personAnmelden(u, name);
    await u.anfrage("/api/meldungen", { cookie, body: mitAnhang(freitext, new File([pngBauen(2, 2)], "a.png")) });
    const id = (await meldungenDesAdministrators()).find((m) => m.freitext === freitext)?.id;
    expect(id).toBeDefined();
    return id ?? "";
  }

  test("nur der Administrator löscht eine Meldung, und der Anhang geht mit", async () => {
    const id = await meldungMitBild("yara", "Zu löschen");
    const person = await personAnmelden(u, "zita");
    const admin = await personAnmelden(u, "alma");
    await administratorMachen(u.auth, "alma");

    expect((await u.anfrage(`/api/admin/meldungen/${id}`, { cookie: person, methode: "DELETE" })).status).toBe(403);
    expect((await meldungenDesAdministrators()).some((m) => m.id === id)).toBe(true);

    const r = await u.anfrage(`/api/admin/meldungen/${id}`, { cookie: admin, methode: "DELETE" });
    expect(r.status).toBe(204);

    expect((await meldungenDesAdministrators()).some((m) => m.id === id)).toBe(false);
    expect((await u.anfrage(`/api/admin/meldungen/${id}`, { cookie: admin, methode: "DELETE" })).status).toBe(404);
    const db = new pg.Client({ connectionString: u.verwaltungUrl });
    await db.connect();
    try {
      expect((await db.query("SELECT 1 FROM meldung_anhang WHERE meldung_id = $1", [id])).rowCount).toBe(0);
    } finally {
      await db.end();
    }
  });

  test("der Server löscht den Anhang nach 90 Tagen, die Meldung bleibt", async () => {
    const alt = await meldungMitBild("bela", "Anhang 91 Tage");
    const grenzfall = await meldungMitBild("cora", "Anhang 90 Tage");
    const jung = await meldungMitBild("dora", "Anhang 89 Tage");
    await u.alsVerwaltung(`UPDATE meldung SET tag = current_date - 91 WHERE id = '${alt}'`);
    await u.alsVerwaltung(`UPDATE meldung SET tag = current_date - 90 WHERE id = '${grenzfall}'`);
    await u.alsVerwaltung(`UPDATE meldung SET tag = current_date - 89 WHERE id = '${jung}'`);

    await meldungAnhaengeAufraeumen({ db: u.db });

    const liste = await meldungenDesAdministrators();
    const anhang = (id: string) => liste.find((m) => m.id === id)?.anhang;
    expect(liste.some((m) => m.id === alt)).toBe(true);
    expect(anhang(alt)).toBeNull();
    expect(anhang(grenzfall)).toBeNull();
    expect(anhang(jung)).not.toBeNull();
  });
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
