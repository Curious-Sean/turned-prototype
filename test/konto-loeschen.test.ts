import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { dokumentSchema, notizSchema } from "../src/shared/schemas";
import { pdfBauen } from "./pdf";
import { pngBauen } from "./png";
import { hochladen, personAnmelden, personMitPasswort, skizzeAnlegen, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 40: "Konto löschen" löscht alle Tabellen der Person und ihre Dateien (05-transparenz-datenschutz.md, "Löschung"),
// sofort und endgültig, ohne Papierkorb (02-datenmodell.md, "Papierkorb"). Ticket 165: nur mit dem richtigen Passwort
// (04-oberflaeche.md, "Einstellungen"). Ticket 51: Mit dem Konto verschwindet auch der eigene API-Schlüssel.

let u: Umgebung;
beforeAll(async () => {
  // Die einzige Aufnahme beantwortet den Prüfaufruf beim Speichern des eigenen Schlüssels (Ticket 51).
  u = await umgebungErstellen(["hallo.sse"]);
});
afterAll(async () => {
  await u.schliessen();
});

async function alsVerwaltung<T>(arbeit: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: u.verwaltungUrl });
  await c.connect();
  try {
    return await arbeit(c);
  } finally {
    await c.end();
  }
}

async function personId(benutzername: string): Promise<string> {
  return alsVerwaltung(async (c) => {
    const { rows } = await c.query<{ id: string }>("SELECT id FROM person WHERE username = $1", [benutzername]);
    const id = rows[0]?.id;
    if (!id) throw new Error(`Keine Person ${benutzername}`);
    return id;
  });
}

/** Zeilen der Person in jeder Tabelle, die eine Spalte person_id trägt, und in person selbst. Nur Tabellen mit Zeilen. */
async function zeilenDerPerson(id: string): Promise<Record<string, number>> {
  return alsVerwaltung(async (c) => {
    const { rows: tabellen } = await c.query<{ name: string }>(
      `SELECT table_name AS name FROM information_schema.columns
       WHERE table_schema = 'public' AND column_name = 'person_id' ORDER BY table_name`,
    );
    const zaehlung: Record<string, number> = {};
    for (const { name } of [...tabellen, { name: "person" }]) {
      const spalte = name === "person" ? "id" : "person_id";
      const { rows } = await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM "${name}" WHERE ${spalte} = $1`, [id]);
      const n = rows[0]?.n ?? 0;
      if (n > 0) zaehlung[name] = n;
    }
    return zaehlung;
  });
}

async function loeschen(cookie: string, body?: unknown) {
  return u.anfrage("/api/konto", { cookie, methode: "DELETE", body });
}

describe("Konto löschen", () => {
  test("danach findet keine Abfrage mehr Daten der Person, ihre Dateien sind fort, die einer anderen Person bleiben", async () => {
    const { cookie, passwort } = await personMitPasswort(u, "mara");
    const andere = await personAnmelden(u, "ben");
    const themaId = await themaAnlegen(u, cookie, "Kardiologie");
    const pdf = { name: "skript.pdf", daten: pdfBauen([{ zeilen: ["Herzinsuffizienz, Text der Seite"] }]) };
    const dokument = dokumentSchema.parse(await (await hochladen(u, cookie, themaId, pdf)).json());
    await skizzeAnlegen(u, cookie, pngBauen(4, 4));
    const { id: notizId } = notizSchema.parse(await (await u.anfrage("/api/notizen", { cookie, body: {} })).json());
    await u.anfrage(`/api/notizen/${notizId}`, { cookie, methode: "PATCH", body: { titel: "Herz" } });
    const schluessel = await u.anfrage("/api/modellzugang", {
      cookie,
      methode: "PUT",
      body: { anbieter: "anthropic", gut: "claude-opus-5-5", guenstig: null, schluessel: "sk-ant-mara" },
    });
    expect(schluessel.status).toBe(200);
    const werte = { fokus: null, tiefe: "standard", zeit: 30, eintraege: 10, folge: "faellig" };
    expect((await u.anfrage("/api/vorlagen", { cookie, body: { name: "Praktikum", werte } })).status).toBe(201);
    const fremdesThema = await themaAnlegen(u, andere, "Pharmakologie");
    const fremdesDokument = dokumentSchema.parse(await (await hochladen(u, andere, fremdesThema, pdf)).json());
    const mara = await personId("mara");
    const ben = await personId("ben");
    const vorher = await zeilenDerPerson(mara);
    expect(Object.keys(vorher)).toEqual(expect.arrayContaining(["person", "thema", "dokument", "skizze", "notiz", "zugang", "sitzung", "eigener_schluessel", "uebersicht_vorlage"]));

    const antwort = await loeschen(cookie, { passwort });

    expect(antwort.status).toBe(204);
    expect(await zeilenDerPerson(mara)).toEqual({});
    await expect(u.ablage.lesen(mara, dokument.id)).rejects.toThrow();
    expect((await u.anfrage("/api/ich", { cookie })).status).toBe(401);
    expect(await zeilenDerPerson(ben)).toMatchObject({ person: 1, thema: 1, dokument: 1 });
    expect((await u.ablage.lesen(ben, fremdesDokument.id)).length).toBeGreaterThan(0);
    expect((await u.anfrage("/api/ich", { cookie: andere })).status).toBe(200);
  });

  test("ohne Anmeldung löscht die Anfrage nichts", async () => {
    expect((await loeschen("", { passwort: "irgendein-passwort" })).status).toBe(401);
  });

  test("ohne richtiges Passwort löscht die Anfrage nichts, die Person bleibt angemeldet", async () => {
    const { cookie, passwort } = await personMitPasswort(u, "lea");
    const andere = await personMitPasswort(u, "tom");
    await themaAnlegen(u, cookie, "Nephrologie");
    const lea = await personId("lea");
    const vorher = await zeilenDerPerson(lea);

    const ohne = await loeschen(cookie);
    const leer = await loeschen(cookie, { passwort: "" });
    const falsch = await loeschen(cookie, { passwort: `${passwort}x` });
    const fremd = await loeschen(cookie, { passwort: andere.passwort });

    expect(ohne.status).toBe(400);
    expect(leer.status).toBe(400);
    expect(falsch.status).toBe(403);
    expect(await falsch.json()).toMatchObject({ code: "falsches_passwort" });
    expect(fremd.status).toBe(403);
    expect(await zeilenDerPerson(lea)).toEqual(vorher);
    expect((await u.anfrage("/api/ich", { cookie })).status).toBe(200);
  });

  test("Konto löschen während eines Uploads wartet und löscht danach Datei und Auftrag (Tickets 166, 636)", async () => {
    // Das Dokument ist gespeichert, Datei und Auftrag noch nicht. Ohne Sperre wäre das Konto nach einer halben Sekunde weg
    // und Datei und Auftrag kämen danach.
    let kontoFaellt: () => Promise<void> = () => Promise.resolve();
    let loeschen: Promise<Response> | null = null;
    const v = await umgebungErstellen([], undefined, {
      ablage: (echt) => ({
        ...echt,
        async speichern(personId, dokumentId, daten) {
          await kontoFaellt();
          await echt.speichern(personId, dokumentId, daten);
        },
      }),
    });
    try {
      const { cookie, passwort } = await personMitPasswort(v, "ida");
      const themaId = await themaAnlegen(v, cookie, "Pulmologie");
      kontoFaellt = async () => {
        kontoFaellt = () => Promise.resolve();
        loeschen = v.anfrage("/api/konto", { cookie, methode: "DELETE", body: { passwort } });
        await Promise.race([loeschen, new Promise((r) => setTimeout(r, 500))]);
      };
      const pdf = { name: "skript.pdf", daten: pdfBauen([{ zeilen: ["Asthma"] }]) };
      const dokument = dokumentSchema.parse(await (await hochladen(v, cookie, themaId, pdf)).json());
      expect((await (loeschen as Promise<Response> | null))?.status).toBe(204);

      const ida = v.entfernt[0]?.personId ?? "";
      await expect(v.ablage.lesen(ida, dokument.id)).rejects.toThrow();
      expect(v.auftraege.map((a) => a.dokumentId)).toEqual([dokument.id]);
      // Erst nach dem Auftrag des Uploads entfernt, sonst bliebe er in der Warteschlange.
      expect(v.entfernt[0]).toEqual({ personId: ida, nachAuftraegen: 1 });
    } finally {
      await v.schliessen();
    }
  });

});
