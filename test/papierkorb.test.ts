import { afterAll, beforeAll, describe, expect, inject, test, vi } from "vitest";
import { eq } from "drizzle-orm";
import { alsPerson } from "../src/server/db/client";
import { verbindungenAbleiten } from "../src/server/db/rollen";
import { notiz as notizTabelle } from "../src/server/db/schema";
import { aufraeumenStarten, papierkorbAufraeumen } from "../src/server/papierkorb";
import { diagrammSchema, dokumentSchema, notizBildSchema, ordnerSchema, notizKurzSchema, notizSchema, papierkorbEintragSchema, skizzeKurzSchema } from "../src/shared/schemas";
import { pdfBauen } from "./pdf";
import { pngBauen } from "./png";
import { hochladen, personAnmelden, skizzeFormular, umgebungErstellen, type Umgebung } from "./umgebung";

// Papierkorb (Ticket 99, 02-datenmodell.md Regel "Papierkorb", GLOSSARY): Löschen legt in den Papierkorb. Dort liegt
// der Eintrag 30 Tage, die Person kann ihn wiederherstellen oder den Papierkorb leeren.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

async function papierkorb(cookie: string) {
  const antwort = await u.anfrage("/api/papierkorb", { cookie });
  expect(antwort.status).toBe(200);
  return papierkorbEintragSchema.array().parse(await antwort.json());
}

async function notizAnlegen(cookie: string, titel: string): Promise<string> {
  const { id } = notizSchema.parse(await (await u.anfrage("/api/notizen", { cookie, body: {} })).json());
  await u.anfrage(`/api/notizen/${id}`, { cookie, methode: "PATCH", body: { titel } });
  return id;
}

async function notizen(cookie: string) {
  return notizKurzSchema.array().parse(await (await u.anfrage("/api/notizen", { cookie })).json());
}

describe("Löschen legt in den Papierkorb", () => {
  test("eine gelöschte Notiz liefert ihren Text für die Suche mit (Ticket 361)", async () => {
    const cookie = await personAnmelden(u, "text_suche");
    const id = await notizAnlegen(cookie, "Niere");
    await u.anfrage(`/api/notizen/${id}`, { cookie, methode: "PATCH", body: { inhalt: [{ id: "a", type: "paragraph", props: {}, content: [{ type: "text", text: "Henle-Schleife", styles: {} }], children: [] }] } });
    await u.anfrage(`/api/notizen/${id}`, { cookie, methode: "DELETE" });
    expect((await papierkorb(cookie))[0]?.text).toContain("Henle-Schleife");
  });

  test("eine gelöschte Notiz verschwindet aus den Notizen und liegt im Papierkorb", async () => {
    const cookie = await personAnmelden(u, "mara");
    const bleibt = await notizAnlegen(cookie, "Herzzyklus");
    const weg = await notizAnlegen(cookie, "Niere");

    const geloescht = await u.anfrage(`/api/notizen/${weg}`, { cookie, methode: "DELETE" });

    expect(geloescht.status).toBe(204);
    expect((await notizen(cookie)).map((n) => n.id)).toEqual([bleibt]);
    expect((await u.anfrage(`/api/notizen/${weg}`, { cookie })).status).toBe(404);
    expect(await papierkorb(cookie)).toEqual([{ art: "notiz", id: weg, titel: "Niere", text: expect.any(String) as string, geloeschtAm: expect.any(String) as string }]);
  });

  test("eine andere Person löscht die Notiz nicht und sieht nichts im Papierkorb", async () => {
    const mara = await personAnmelden(u, "lena");
    const tom = await personAnmelden(u, "tom");
    const id = await notizAnlegen(mara, "Leber");
    await u.anfrage(`/api/notizen/${await notizAnlegen(mara, "Milz")}`, { cookie: mara, methode: "DELETE" });

    const fremd = await u.anfrage(`/api/notizen/${id}`, { cookie: tom, methode: "DELETE" });

    expect(fremd.status).toBe(404);
    expect((await notizen(mara)).map((n) => n.id)).toEqual([id]);
    expect(await papierkorb(tom)).toEqual([]);
  });
});

const SZENE = { elements: [{ id: "r1", type: "rectangle", x: 0, y: 0, width: 100, height: 50 }], files: {} };

async function skizzeAnlegen(cookie: string, titel: string, unterSkizzen = true): Promise<string> {
  const antwort = await u.anfrage("/api/skizzen", { cookie, body: skizzeFormular(SZENE, pngBauen(4, 4), titel, { unterSkizzen }) });
  return skizzeKurzSchema.pick({ id: true }).parse(await antwort.json()).id;
}

describe("Skizzen und Diagramme kommen in den Papierkorb wie Notizen", () => {
  test("eine gelöschte Skizze fehlt unter Skizzen und liegt im Papierkorb", async () => {
    const cookie = await personAnmelden(u, "rita");
    const id = await skizzeAnlegen(cookie, "Nephron");

    const geloescht = await u.anfrage(`/api/skizzen/${id}`, { cookie, methode: "DELETE" });

    expect(geloescht.status).toBe(204);
    expect(skizzeKurzSchema.array().parse(await (await u.anfrage("/api/skizzen", { cookie })).json())).toEqual([]);
    expect((await u.anfrage(`/api/skizzen/${id}`, { cookie })).status).toBe(404);
    expect((await papierkorb(cookie)).map((e) => [e.art, e.titel])).toEqual([["skizze", "Nephron"]]);
  });

  test("die Skizze einer Antwort lässt sich nicht löschen, sie gehört zum Gespräch", async () => {
    const cookie = await personAnmelden(u, "sina");
    const id = await skizzeAnlegen(cookie, "", false);

    expect((await u.anfrage(`/api/skizzen/${id}`, { cookie, methode: "DELETE" })).status).toBe(404);
    expect(await papierkorb(cookie)).toEqual([]);
  });

  test("ein gelöschtes Diagramm ist nicht mehr zu öffnen und liegt im Papierkorb, wiederhergestellt ist es wieder da", async () => {
    const cookie = await personAnmelden(u, "tara");
    const { id } = diagrammSchema.parse(await (await u.anfrage("/api/diagramme", { cookie, body: {} })).json());
    await u.anfrage(`/api/diagramme/${id}`, { cookie, methode: "PATCH", body: { titel: "Kreislauf" } });

    expect((await u.anfrage(`/api/diagramme/${id}`, { cookie, methode: "DELETE" })).status).toBe(204);
    expect((await u.anfrage(`/api/diagramme/${id}`, { cookie })).status).toBe(404);
    expect((await papierkorb(cookie)).map((e) => [e.art, e.titel])).toEqual([["diagramm", "Kreislauf"]]);

    await u.anfrage(`/api/papierkorb/diagramm/${id}/wiederherstellen`, { cookie, body: {} });
    expect(diagrammSchema.parse(await (await u.anfrage(`/api/diagramme/${id}`, { cookie })).json())).toMatchObject({ titel: "Kreislauf" });
  });
});

describe("Wiederherstellen und Papierkorb leeren", () => {
  test("eine wiederhergestellte Notiz steht wieder in den Notizen, mit Titel und Inhalt, und nicht mehr im Papierkorb", async () => {
    const cookie = await personAnmelden(u, "nora");
    const id = await notizAnlegen(cookie, "Lunge");
    await u.anfrage(`/api/notizen/${id}`, { cookie, methode: "DELETE" });

    const zurueck = await u.anfrage(`/api/papierkorb/notiz/${id}/wiederherstellen`, { cookie, body: {} });

    expect(zurueck.status).toBe(204);
    expect(await notizen(cookie)).toEqual([{ id, titel: "Lunge", themaId: null, ordnerId: null }]);
    expect(await papierkorb(cookie)).toEqual([]);
  });

  test("Papierkorb leeren löscht alles darin endgültig, Wiederherstellen findet es danach nicht mehr", async () => {
    const cookie = await personAnmelden(u, "olga");
    const bleibt = await notizAnlegen(cookie, "Bleibt");
    const a = await notizAnlegen(cookie, "A");
    const b = await notizAnlegen(cookie, "B");
    for (const id of [a, b]) await u.anfrage(`/api/notizen/${id}`, { cookie, methode: "DELETE" });

    const geleert = await u.anfrage("/api/papierkorb", { cookie, methode: "DELETE" });

    expect(geleert.status).toBe(204);
    expect(await papierkorb(cookie)).toEqual([]);
    expect((await u.anfrage(`/api/papierkorb/notiz/${a}/wiederherstellen`, { cookie, body: {} })).status).toBe(404);
    expect((await notizen(cookie)).map((n) => n.id)).toEqual([bleibt]);
  });

  test("Wiederherstellen und Leeren wirken nicht auf den Papierkorb einer anderen Person", async () => {
    const mara = await personAnmelden(u, "paula");
    const tom = await personAnmelden(u, "quentin");
    const id = await notizAnlegen(mara, "Gehört Paula");
    await u.anfrage(`/api/notizen/${id}`, { cookie: mara, methode: "DELETE" });

    const fremd = await u.anfrage(`/api/papierkorb/notiz/${id}/wiederherstellen`, { cookie: tom, body: {} });
    await u.anfrage("/api/papierkorb", { cookie: tom, methode: "DELETE" });

    expect(fremd.status).toBe(404);
    expect((await papierkorb(mara)).map((e) => e.id)).toEqual([id]);
  });
});

const TAG = 24 * 60 * 60 * 1000;

function bildFormular() {
  const png = pngBauen(2, 2);
  const formular = new FormData();
  formular.set("datei", new File([png], "bild.png", { type: "image/png" }));
  return formular;
}

async function bildHochladen(cookie: string, notizId: string): Promise<string> {
  const antwort = await u.anfrage(`/api/notizen/${notizId}/bilder`, { cookie, body: bildFormular() });
  return notizBildSchema.parse(await antwort.json()).url;
}

describe("Nach 30 Tagen löscht das Aufräumen endgültig", () => {
  test("vor Ablauf bleibt alles im Papierkorb, danach ist es weg, bei einer Notiz samt Bilddatei", async () => {
    const cookie = await personAnmelden(u, "ute");
    const andere = await personAnmelden(u, "vera");
    const id = await notizAnlegen(cookie, "Mit Bild");
    const url = await bildHochladen(cookie, id);
    const bildId = url.split("/").pop() ?? "";
    const personId = (await u.auth.api.getSession({ headers: new Headers({ cookie }) }))?.user.id ?? "";
    await u.anfrage(`/api/notizen/${id}`, { cookie, methode: "DELETE" });
    const fremd = await notizAnlegen(andere, "Veras");
    await u.anfrage(`/api/notizen/${fremd}`, { cookie: andere, methode: "DELETE" });

    await papierkorbAufraeumen({ db: u.db, ablage: u.ablage, jetzt: new Date(Date.now() + 29 * TAG) });
    expect((await papierkorb(cookie)).map((e) => e.id)).toEqual([id]);
    expect(await u.ablage.lesen(personId, bildId)).toBeInstanceOf(Uint8Array);

    await papierkorbAufraeumen({ db: u.db, ablage: u.ablage, jetzt: new Date(Date.now() + 31 * TAG) });
    expect(await papierkorb(cookie)).toEqual([]);
    expect(await papierkorb(andere)).toEqual([]);
    await expect(u.ablage.lesen(personId, bildId)).rejects.toThrow();
    expect((await u.anfrage(`/api/papierkorb/notiz/${id}/wiederherstellen`, { cookie, body: {} })).status).toBe(404);
  });
});

test("das Aufräumen läuft als Auftrag in pg-boss, einmal gleich nach dem Start", async () => {
  let laeufe = 0;
  const appUrl = verbindungenAbleiten(u.verwaltungUrl, inject("geheimnis")).app;
  const auftrag = await aufraeumenStarten(
    appUrl,
    () => {
      laeufe += 1;
      return Promise.resolve();
    },
    { abfrageSekunden: 0.5 },
  );
  try {
    await vi.waitFor(
      () => {
        expect(laeufe).toBe(1);
      },
      { timeout: 10_000 },
    );
  } finally {
    await auftrag.stoppen();
  }
});

// Ticket 192: Ein Bild, das die Person aus dem Text einer Notiz löscht, ist ein eigener Eintrag im Papierkorb.
describe("Bilder aus dem Text einer Notiz", () => {
  const bildBlock = (url: string, id = "b1") => ({ id, type: "image", props: { url }, content: [], children: [] });
  const absatz = (id: string) => ({ id, type: "paragraph", props: {}, content: [], children: [] });
  const bildId = (url: string) => url.split("/").pop() ?? "";

  async function notizMitBildern(cookie: string, titel: string, anzahl: number) {
    const id = await notizAnlegen(cookie, titel);
    const urls: string[] = [];
    for (let i = 0; i < anzahl; i++) urls.push(await bildHochladen(cookie, id));
    const speichern = (inhalt: unknown[]) => u.anfrage(`/api/notizen/${id}`, { cookie, methode: "PATCH", body: { inhalt } });
    const inhalt = async () => notizSchema.parse(await (await u.anfrage(`/api/notizen/${id}`, { cookie })).json()).inhalt;
    return { id, urls, speichern, inhalt };
  }

  test("ein aus dem Text gelöschtes Bild steht als Eintrag mit dem Namen seiner Notiz im Papierkorb", async () => {
    const cookie = await personAnmelden(u, "bea");
    const n = await notizMitBildern(cookie, "Herzklappen", 2);
    const [weg = "", bleibt = ""] = n.urls;
    await n.speichern([bildBlock(weg, "w"), bildBlock(bleibt, "b")]);

    await n.speichern([bildBlock(bleibt, "b")]);

    expect(await papierkorb(cookie)).toEqual([{ art: "bild", id: bildId(weg), titel: "Herzklappen", text: "", geloeschtAm: expect.any(String) as string }]);
    expect((await u.anfrage(weg, { cookie })).status).toBe(200);
  });

  test("Wiederherstellen bringt das Bild an seine alte Stelle zurück, ist die verschwunden, ans Ende", async () => {
    const cookie = await personAnmelden(u, "cleo");
    const n = await notizMitBildern(cookie, "Aorta", 2);
    const [a = "", b = ""] = n.urls;
    await n.speichern([absatz("p1"), bildBlock(a, "ba"), absatz("p2"), bildBlock(b, "bb"), absatz("p3")]);
    await n.speichern([absatz("p1"), absatz("p3")]);

    expect((await u.anfrage(`/api/papierkorb/bild/${bildId(a)}/wiederherstellen`, { cookie, body: {} })).status).toBe(204);
    expect((await u.anfrage(`/api/papierkorb/bild/${bildId(b)}/wiederherstellen`, { cookie, body: {} })).status).toBe(204);

    // a stand nach p1, das es noch gibt; b stand nach p2, das gelöscht ist.
    expect((await n.inhalt()).map((x) => x.id)).toEqual(["p1", "ba", "p3", "bb"]);
    expect((await n.inhalt()).find((x) => x.id === "ba")?.props.url).toBe(a);
    expect(await papierkorb(cookie)).toEqual([]);
  });

  test("fügt die Person das Bild selbst wieder ein, verschwindet der Eintrag aus dem Papierkorb", async () => {
    const cookie = await personAnmelden(u, "dora");
    const n = await notizMitBildern(cookie, "Milz", 1);
    const [url = ""] = n.urls;
    await n.speichern([bildBlock(url)]);
    await n.speichern([]);
    expect((await papierkorb(cookie)).map((e) => e.art)).toEqual(["bild"]);

    await n.speichern([bildBlock(url)]);

    expect(await papierkorb(cookie)).toEqual([]);
  });

  test("Papierkorb leeren löscht das Bild endgültig, das Aufräumen nach 30 Tagen ab dem Löschen ebenso", async () => {
    const cookie = await personAnmelden(u, "wanda");
    const n = await notizMitBildern(cookie, "Bilder", 2);
    const [alt = "", zurueck = ""] = n.urls;
    await n.speichern([bildBlock(alt, "a"), bildBlock(zurueck, "z")]);
    await n.speichern([]);
    await n.speichern([bildBlock(zurueck, "z")]);

    await papierkorbAufraeumen({ db: u.db, ablage: u.ablage, jetzt: new Date(Date.now() + 29 * TAG) });
    expect((await papierkorb(cookie)).map((e) => e.id)).toEqual([bildId(alt)]);
    expect((await u.anfrage(alt, { cookie })).status).toBe(200);

    await papierkorbAufraeumen({ db: u.db, ablage: u.ablage, jetzt: new Date(Date.now() + 31 * TAG) });
    expect(await papierkorb(cookie)).toEqual([]);
    expect((await u.anfrage(alt, { cookie })).status).toBe(404);
    expect((await u.anfrage(zurueck, { cookie })).status).toBe(200);

    const n2 = await notizMitBildern(cookie, "Noch eins", 1);
    const [nochEins = ""] = n2.urls;
    await n2.speichern([bildBlock(nochEins)]);
    await n2.speichern([]);
    expect((await u.anfrage("/api/papierkorb", { cookie, methode: "DELETE" })).status).toBe(204);
    expect((await u.anfrage(nochEins, { cookie })).status).toBe(404);
    expect((await u.anfrage(`/api/papierkorb/bild/${bildId(nochEins)}/wiederherstellen`, { cookie, body: {} })).status).toBe(404);
  });

  test("liegt die ganze Notiz im Papierkorb, gehen ihre Bilder mit ihr, ohne eigene Einträge", async () => {
    const cookie = await personAnmelden(u, "edda");
    const n = await notizMitBildern(cookie, "Pankreas", 1);
    const [url = ""] = n.urls;
    await n.speichern([bildBlock(url)]);
    await n.speichern([]);

    await u.anfrage(`/api/notizen/${n.id}`, { cookie, methode: "DELETE" });

    expect((await papierkorb(cookie)).map((e) => [e.art, e.id])).toEqual([["notiz", n.id]]);
    expect((await u.anfrage(`/api/papierkorb/bild/${bildId(url)}/wiederherstellen`, { cookie, body: {} })).status).toBe(404);
  });

  test("eine andere Person sieht den Eintrag nicht und stellt ihn nicht wieder her", async () => {
    const cookie = await personAnmelden(u, "frida");
    const fremd = await personAnmelden(u, "gerd");
    const n = await notizMitBildern(cookie, "Galle", 1);
    const [url = ""] = n.urls;
    await n.speichern([bildBlock(url)]);
    await n.speichern([]);

    expect((await u.anfrage(`/api/papierkorb/bild/${bildId(url)}/wiederherstellen`, { cookie: fremd, body: {} })).status).toBe(404);
    expect(await papierkorb(fremd)).toEqual([]);
    expect((await papierkorb(cookie)).map((e) => e.art)).toEqual(["bild"]);
  });
});

describe("Turny sieht nichts aus dem Papierkorb", () => {
  test("eine Notiz nennt im Text für Turny weder eine gelöschte Skizze noch eine gelöschte verlinkte Notiz, wiederhergestellt wieder", async () => {
    const cookie = await personAnmelden(u, "xenia");
    const personId = (await u.auth.api.getSession({ headers: new Headers({ cookie }) }))?.user.id ?? "";
    const skizze = await skizzeAnlegen(cookie, "Nephron");
    const ziel = await notizAnlegen(cookie, "Niere");
    const id = await notizAnlegen(cookie, "Übersicht");
    const inhalt = [
      { id: "s", type: "skizze", props: { skizzeId: skizze }, content: [], children: [] },
      { id: "l", type: "paragraph", props: {}, content: [{ type: "notizLink", props: { notizId: ziel, ueberschriftId: "" } }], children: [] },
    ];
    await u.anfrage(`/api/notizen/${id}`, { cookie, methode: "PATCH", body: { inhalt } });
    // Das Markdown für Turny hat keinen Weg nach aussen, darum direkt gelesen, als die Person selbst.
    const markdown = async () => {
      const [zeile] = await alsPerson(u.db, personId, (tx) =>
        tx.select({ markdown: notizTabelle.markdown }).from(notizTabelle).where(eq(notizTabelle.id, id)),
      );
      return zeile?.markdown ?? "";
    };
    expect(await markdown()).toMatch(/Nephron[\s\S]*Niere/);

    await u.anfrage(`/api/skizzen/${skizze}`, { cookie, methode: "DELETE" });
    await u.anfrage(`/api/notizen/${ziel}`, { cookie, methode: "DELETE" });
    expect(await markdown()).not.toMatch(/Nephron|Niere/);

    await u.anfrage(`/api/papierkorb/skizze/${skizze}/wiederherstellen`, { cookie, body: {} });
    await u.anfrage(`/api/papierkorb/notiz/${ziel}/wiederherstellen`, { cookie, body: {} });
    expect(await markdown()).toMatch(/Nephron[\s\S]*Niere/);
  });
});

// Ticket 189: Dokumente unter "Nicht zugeordnet" und in einem Ordner kommen in denselben Papierkorb.
const SKRIPT = { name: "skript.pdf", daten: pdfBauen([{ zeilen: ["Herzinsuffizienz"] }]) };

async function dokumentHochladen(cookie: string): Promise<string> {
  return dokumentSchema.parse(await (await hochladen(u, cookie, null, SKRIPT)).json()).id;
}

async function dokumenteLesen(cookie: string, pfad: "/api/dokumente" | "/api/ordner/dokumente") {
  return dokumentSchema.array().parse(await (await u.anfrage(pfad, { cookie })).json()).map((d) => d.id);
}

describe("Dokumente im Papierkorb", () => {
  test("ein gelöschtes Dokument unter Nicht zugeordnet und eines im Ordner liegen im Papierkorb, wiederhergestellt an ihrem Ort", async () => {
    const cookie = await personAnmelden(u, "yara");
    const lose = await dokumentHochladen(cookie);
    const imOrdner = await dokumentHochladen(cookie);
    const ordner = ordnerSchema.parse(await (await u.anfrage("/api/ordner", { cookie, body: { name: "Kardio" } })).json());
    await u.anfrage(`/api/dokumente/${imOrdner}`, { cookie, methode: "PATCH", body: { ordnerId: ordner.id } });

    for (const id of [lose, imOrdner]) expect((await u.anfrage(`/api/dokumente/${id}`, { cookie, methode: "DELETE" })).status).toBe(204);

    expect(await dokumenteLesen(cookie, "/api/dokumente")).toEqual([]);
    expect(await dokumenteLesen(cookie, "/api/ordner/dokumente")).toEqual([]);
    expect((await u.anfrage(`/api/dokumente/${lose}/datei`, { cookie })).status).toBe(404);
    expect((await papierkorb(cookie)).map((e) => [e.art, e.titel])).toEqual([
      ["dokument", "skript.pdf"],
      ["dokument", "skript.pdf"],
    ]);

    for (const id of [lose, imOrdner]) {
      expect((await u.anfrage(`/api/papierkorb/dokument/${id}/wiederherstellen`, { cookie, body: {} })).status).toBe(204);
    }
    expect(await dokumenteLesen(cookie, "/api/dokumente")).toEqual([lose]);
    expect(await dokumenteLesen(cookie, "/api/ordner/dokumente")).toEqual([imOrdner]);
  });

  test("nach 30 Tagen löscht das Aufräumen das Dokument samt gespeichertem PDF, Papierkorb leeren ebenso", async () => {
    const cookie = await personAnmelden(u, "zora");
    const alt = await dokumentHochladen(cookie);
    const neu = await dokumentHochladen(cookie);
    const personId = (await u.auth.api.getSession({ headers: new Headers({ cookie }) }))?.user.id ?? "";
    await u.anfrage(`/api/dokumente/${alt}`, { cookie, methode: "DELETE" });

    await papierkorbAufraeumen({ db: u.db, ablage: u.ablage, jetzt: new Date(Date.now() + 29 * TAG) });
    expect(await u.ablage.lesen(personId, alt)).toBeInstanceOf(Uint8Array);

    await papierkorbAufraeumen({ db: u.db, ablage: u.ablage, jetzt: new Date(Date.now() + 31 * TAG) });
    expect(await papierkorb(cookie)).toEqual([]);
    await expect(u.ablage.lesen(personId, alt)).rejects.toThrow();
    expect((await u.anfrage(`/api/papierkorb/dokument/${alt}/wiederherstellen`, { cookie, body: {} })).status).toBe(404);

    await u.anfrage(`/api/dokumente/${neu}`, { cookie, methode: "DELETE" });
    expect((await u.anfrage("/api/papierkorb", { cookie, methode: "DELETE" })).status).toBe(204);
    await expect(u.ablage.lesen(personId, neu)).rejects.toThrow();
  });

  test("ein laufender Upload, den die Person in Neue Session abbricht, ist sofort endgültig weg; ein eingelesenes Dokument nicht", async () => {
    const cookie = await personAnmelden(u, "anke");
    const laeuft = await dokumentHochladen(cookie);
    const fertig = await dokumentHochladen(cookie);
    const personId = (await u.auth.api.getSession({ headers: new Headers({ cookie }) }))?.user.id ?? "";
    await u.alsVerwaltung(`UPDATE dokument SET status = 'wird_eingelesen' WHERE id = '${laeuft}'`);

    expect((await u.anfrage(`/api/dokumente/${laeuft}/abbrechen`, { cookie, body: {} })).status).toBe(204);
    expect((await u.anfrage(`/api/dokumente/${fertig}/abbrechen`, { cookie, body: {} })).status).toBe(404);

    expect(await dokumenteLesen(cookie, "/api/dokumente")).toEqual([fertig]);
    expect(await papierkorb(cookie)).toEqual([]);
    await expect(u.ablage.lesen(personId, laeuft)).rejects.toThrow();
  });
});
