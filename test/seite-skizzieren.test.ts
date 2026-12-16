import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { dokumentSchema, ordnerSchema, skizzeImBaumSchema, skizzeSchema, verlinktVonNachZielSchema } from "../src/shared/schemas";
import { pdfBauen } from "./pdf";
import { pngBauen } from "./png";
import { hochladen, personAnmelden, skizzeFormular, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 105: "Seite skizzieren" im Viewer legt die Seite als Bild in eine neue Skizze. Die Skizze nennt Dokument und
// Seite. Sie liegt, wo ihr Dokument liegt, steht unter Inhalte, Skizzen, und die Seite zeigt sie unter "Verlinkt von".

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

const SKRIPT = { name: "skript.pdf", daten: pdfBauen([{ zeilen: ["Herz"] }, { zeilen: ["Niere"] }, { zeilen: ["Lunge"] }]) };
const SZENE = { elements: [{ id: "seite", type: "image", x: 0, y: 0, width: 60, height: 80, locked: true, fileId: "f1" }], files: {} };

async function seiteSkizzieren(cookie: string, dokumentId: string, seite: number, titel = "skript.pdf S. 2") {
  const formular = skizzeFormular(SZENE, pngBauen(60, 80), titel, { unterSkizzen: true });
  formular.set("dokumentId", dokumentId);
  formular.set("seite", String(seite));
  return u.anfrage("/api/skizzen", { cookie, body: formular });
}

async function pdfHochladen(cookie: string, themaId: string | null) {
  return dokumentSchema.parse(await (await hochladen(u, cookie, themaId, SKRIPT)).json()).id;
}

describe("Seite skizzieren", () => {
  test("die Seite zeigt die Skizze unter Verlinkt von, die Skizze nennt Datei und Seite", async () => {
    const cookie = await personAnmelden(u, "seite_anna");
    const dokumentId = await pdfHochladen(cookie, await themaAnlegen(u, cookie));

    const angelegt = await seiteSkizzieren(cookie, dokumentId, 2);

    expect(angelegt.status).toBe(201);
    const { id } = skizzeSchema.pick({ id: true }).parse(await angelegt.json());
    const verlinkt = verlinktVonNachZielSchema.parse(await (await u.anfrage(`/api/dokumente/${dokumentId}/verlinkt-von`, { cookie })).json());
    expect(verlinkt).toEqual({ "2": [{ id, titel: "skript.pdf S. 2", art: "skizze" }] });
    const gelesen = skizzeSchema.parse(await (await u.anfrage(`/api/skizzen/${id}`, { cookie })).json());
    expect(gelesen.seite).toEqual({ dokumentId, dateiname: "skript.pdf", seite: 2 });
  });

  test("eine Seite, die es im PDF nicht gibt, oder ein fremdes PDF lehnt der Server ab", async () => {
    const mara = await personAnmelden(u, "seite_mara");
    const tom = await personAnmelden(u, "seite_tom");
    const dokumentId = await pdfHochladen(mara, await themaAnlegen(u, mara));

    const zuWeit = await seiteSkizzieren(mara, dokumentId, 4);
    const fremd = await seiteSkizzieren(tom, dokumentId, 1);

    expect([zuWeit.status, fremd.status]).toEqual([400, 404]);
  });

  test("die Skizze liegt, wo ihr Dokument liegt, und wandert mit ihm", async () => {
    const cookie = await personAnmelden(u, "seite_ida");
    const dokumentId = await pdfHochladen(cookie, null);
    const { id } = skizzeSchema.pick({ id: true }).parse(await (await seiteSkizzieren(cookie, dokumentId, 1)).json());
    const imBaum = async () =>
      skizzeImBaumSchema.array().parse(await (await u.anfrage("/api/skizzen", { cookie })).json()).find((s) => s.id === id)?.ort;

    expect(await imBaum()).toEqual({ themaId: null, ordnerId: null, sessionId: null });

    const ordner = ordnerSchema.parse(await (await u.anfrage("/api/ordner", { cookie, body: { name: "Physiologie" } })).json());
    expect((await u.anfrage(`/api/dokumente/${dokumentId}`, { cookie, methode: "PATCH", body: { ordnerId: ordner.id } })).status).toBe(200);

    expect(await imBaum()).toEqual({ themaId: null, ordnerId: ordner.id, sessionId: null });
  });

  test("liegt das Dokument im Papierkorb, nennt die Skizze die Seite als im Papierkorb; endgültig gelöscht bleibt sie ohne Seite unter Skizzen", async () => {
    const cookie = await personAnmelden(u, "seite_lou");
    const dokumentId = await pdfHochladen(cookie, null);
    const { id } = skizzeSchema.pick({ id: true }).parse(await (await seiteSkizzieren(cookie, dokumentId, 1)).json());
    const seite = async () => skizzeSchema.parse(await (await u.anfrage(`/api/skizzen/${id}`, { cookie })).json()).seite;

    expect((await u.anfrage(`/api/dokumente/${dokumentId}`, { cookie, methode: "DELETE" })).status).toBe(204);

    expect(await seite()).toEqual({ dokumentId, dateiname: "skript.pdf", seite: 1, imPapierkorb: true });

    expect((await u.anfrage(`/api/papierkorb/dokument/${dokumentId}/wiederherstellen`, { cookie, body: {} })).status).toBe(204);
    expect(await seite()).toEqual({ dokumentId, dateiname: "skript.pdf", seite: 1 });

    expect((await u.anfrage(`/api/dokumente/${dokumentId}`, { cookie, methode: "DELETE" })).status).toBe(204);
    expect((await u.anfrage("/api/papierkorb", { cookie, methode: "DELETE" })).status).toBe(204);

    const liste = skizzeImBaumSchema.array().parse(await (await u.anfrage("/api/skizzen", { cookie })).json());
    expect(liste.find((s) => s.id === id)).toEqual({ id, titel: "skript.pdf S. 2", ort: null });
    expect(await seite()).toBeUndefined();
  });
});
