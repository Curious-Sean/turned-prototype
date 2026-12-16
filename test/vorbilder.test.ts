import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { vorbildSchema, vorbilderSchema } from "../src/shared/schemas";
import { personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 38: Vorbilder, siehe 04-oberflaeche.md, "Vorbilder", und 02-datenmodell.md, Tabelle vorbild. "Echt" ist nur
// eine Markierung: kein Benutzername, keine Einladung, keine Nachrichten (00-ueberblick.md, "Echte Vorbilder").

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

async function vorbilder(cookie: string) {
  const antwort = await u.anfrage("/api/vorbilder", { cookie });
  expect(antwort.status).toBe(200);
  return vorbilderSchema.parse(await antwort.json());
}

describe("Vorbilder", () => {
  test("eine Person legt Vorbilder an und sieht nur ihre eigenen, neueste zuerst", async () => {
    const ada = await personAnmelden(u, "ada");
    const bea = await personAnmelden(u, "bea");
    const thema = await themaAnlegen(u, ada, "Kardiologie");
    expect(await vorbilder(ada)).toEqual([]);

    const erfunden = await u.anfrage("/api/vorbilder", {
      cookie: ada,
      body: { name: "  Dr. Funkel ", echt: false, themaId: thema, text: "Erklärt ruhig" },
    });
    expect(erfunden.status).toBe(201);
    const echt = await u.anfrage("/api/vorbilder", { cookie: ada, body: { name: "Marie Curie", echt: true, themaId: null } });
    expect(echt.status).toBe(201);

    const liste = await vorbilder(ada);
    expect(liste.map(({ name, echt, themaId, text }) => ({ name, echt, themaId, text }))).toEqual([
      { name: "Marie Curie", echt: true, themaId: null, text: "" },
      { name: "Dr. Funkel", echt: false, themaId: thema, text: "Erklärt ruhig" },
    ]);
    expect(await vorbilder(bea)).toEqual([]);
  });

  test("Entfernen löscht ein eigenes Vorbild, ein fremdes nicht", async () => {
    const cem = await personAnmelden(u, "cem");
    const dan = await personAnmelden(u, "dan");
    const angelegt = await u.anfrage("/api/vorbilder", { cookie: cem, body: { name: "Funkel", echt: false, themaId: null } });
    const { id } = vorbildSchema.parse(await angelegt.json());

    expect((await u.anfrage(`/api/vorbilder/${id}`, { cookie: dan, methode: "DELETE" })).status).toBe(404);
    expect(await vorbilder(cem)).toHaveLength(1);

    expect((await u.anfrage(`/api/vorbilder/${id}`, { cookie: cem, methode: "DELETE" })).status).toBe(204);
    expect(await vorbilder(cem)).toEqual([]);
  });

  test("ein Thema einer anderen Person gibt 404, ein leerer Name 400", async () => {
    const eva = await personAnmelden(u, "eva");
    const fia = await personAnmelden(u, "fia");
    const fremd = await themaAnlegen(u, fia, "Neurologie");

    const mitFremdemThema = await u.anfrage("/api/vorbilder", { cookie: eva, body: { name: "Funkel", echt: false, themaId: fremd } });
    expect(mitFremdemThema.status).toBe(404);
    const ohneName = await u.anfrage("/api/vorbilder", { cookie: eva, body: { name: "  ", echt: false, themaId: null } });
    expect(ohneName.status).toBe(400);
    expect(await vorbilder(eva)).toEqual([]);
  });
});
