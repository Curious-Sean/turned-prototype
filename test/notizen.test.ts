import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { alsPerson } from "../src/server/db/client";
import { notiz as notizTabelle, person as personTabelle } from "../src/server/db/schema";
import { fehlerSchema, notizBildSchema, notizKurzSchema, notizSchema } from "../src/shared/schemas";
import { pixelZaehlen, pngLesen } from "./png";
import { personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";

// Eigene Notizen (Ticket 96, GLOSSARY "Eigene Notiz"): Die Person legt sie an, schreibt Titel und Text, und findet sie
// wieder. Gespeichert wird BlockNote-JSON, daneben derselbe Inhalt als Markdown für Suche und Turny.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

async function notizen(cookie: string) {
  return notizKurzSchema.array().parse(await (await u.anfrage("/api/notizen", { cookie })).json());
}

describe("Eigene Notiz", () => {
  test("eine neue Notiz ist leer und steht in der Liste der eigenen Notizen", async () => {
    const cookie = await personAnmelden(u, "mara");

    const angelegt = await u.anfrage("/api/notizen", { cookie, body: {} });

    expect(angelegt.status).toBe(201);
    const notiz = notizSchema.parse(await angelegt.json());
    expect(notiz).toMatchObject({ titel: "", inhalt: [] });
    expect((await notizen(cookie)).map((n) => n.id)).toEqual([notiz.id]);
  });

  test("Titel und Text, gespeichert über PATCH, kommen beim nächsten Lesen unverändert zurück", async () => {
    const cookie = await personAnmelden(u, "ines");
    const { id } = notizSchema.parse(await (await u.anfrage("/api/notizen", { cookie, body: {} })).json());

    const gespeichert = await u.anfrage(`/api/notizen/${id}`, {
      cookie,
      methode: "PATCH",
      body: { titel: "Herzzyklus", inhalt: [absatz("a", "Systole: Kammer zieht sich zusammen")] },
    });
    await u.anfrage(`/api/notizen/${id}`, { cookie, methode: "PATCH", body: { titel: "Herzzyklus, Phasen" } });

    expect(gespeichert.status).toBe(200);
    const gelesen = notizSchema.parse(await (await u.anfrage(`/api/notizen/${id}`, { cookie })).json());
    expect(gelesen).toEqual({
      id,
      titel: "Herzzyklus, Phasen",
      inhalt: [absatz("a", "Systole: Kammer zieht sich zusammen")],
      thema: null,
      herkunft: null,
    });
    expect(await notizen(cookie)).toEqual([{ id, titel: "Herzzyklus, Phasen", themaId: null, ordnerId: null }]);
  });

  test("eine andere Person sieht, liest und ändert die Notiz nicht", async () => {
    const mara = await personAnmelden(u, "lena");
    const tom = await personAnmelden(u, "tom");
    const { id } = notizSchema.parse(await (await u.anfrage("/api/notizen", { cookie: mara, body: {} })).json());

    const lesen = await u.anfrage(`/api/notizen/${id}`, { cookie: tom });
    const aendern = await u.anfrage(`/api/notizen/${id}`, { cookie: tom, methode: "PATCH", body: { titel: "Fremd" } });

    expect([lesen.status, aendern.status]).toEqual([404, 404]);
    expect(await notizen(tom)).toEqual([]);
    expect(await notizen(mara)).toEqual([{ id, titel: "", themaId: null, ordnerId: null }]);
  });

  test("jedes Speichern des Inhalts schreibt die Spalte markdown neu", async () => {
    const cookie = await personAnmelden(u, "nico");
    const { id } = notizSchema.parse(await (await u.anfrage("/api/notizen", { cookie, body: {} })).json());
    const speichern = (inhalt: unknown[]) => u.anfrage(`/api/notizen/${id}`, { cookie, methode: "PATCH", body: { inhalt } });
    // Die Spalte hat keinen Weg nach aussen, bis Suche und Turny sie lesen (Tickets 82, 103). Darum hier direkt gelesen,
    // als die Person selbst.
    const sitzung = await u.auth.api.getSession({ headers: new Headers({ cookie }) });
    const markdown = async () => {
      const [zeile] = await alsPerson(u.db, sitzung?.user.id ?? "", (tx) =>
        tx.select({ markdown: notizTabelle.markdown }).from(notizTabelle).where(eq(notizTabelle.id, id)),
      );
      return zeile?.markdown;
    };

    await speichern([absatz("a", "erste Fassung")]);
    const erste = await markdown();
    await speichern([absatz("a", "zweite Fassung")]);

    expect(erste).toBe("erste Fassung");
    expect(await markdown()).toBe("zweite Fassung");
  });
});

// Ticket 112: Bilder in der eigenen Notiz. Die Datei gehört der Person wie die Notiz, liegt in der Ablage wie die Dateien
// der Dokumente und ist nach neuem Laden unter ihrer Adresse da.
// Ticket 153, Regel "Unbenannte Notizen" in 02-datenmodell.md: Schliesst die Person eine Notiz ohne Titel, heisst sie
// "Unbenannt", die nächste "Unbenannt 1", dann "Unbenannt 2". Der Browser schliesst mit PATCH und `schliessen: true`.
describe("Unbenannte Notiz", () => {
  async function neu(cookie: string) {
    return notizSchema.parse(await (await u.anfrage("/api/notizen", { cookie, body: {} })).json()).id;
  }
  async function schliessen(cookie: string, id: string, aenderung: object = {}) {
    const antwort = await u.anfrage(`/api/notizen/${id}`, { cookie, methode: "PATCH", body: { ...aenderung, schliessen: true } });
    expect(antwort.status).toBe(200);
    return notizKurzSchema.parse(await antwort.json()).titel;
  }

  test("beim Schliessen ohne Titel heisst die Notiz Unbenannt, die nächste Unbenannt 1, dann Unbenannt 2", async () => {
    const cookie = await personAnmelden(u, "uwe");
    const [a, b, c] = [await neu(cookie), await neu(cookie), await neu(cookie)];

    expect(await schliessen(cookie, a)).toBe("Unbenannt");
    expect(await schliessen(cookie, b, { titel: "  " })).toBe("Unbenannt 1");
    expect(await schliessen(cookie, c)).toBe("Unbenannt 2");
    expect(await notizen(cookie)).toEqual([
      { id: a, titel: "Unbenannt", themaId: null, ordnerId: null },
      { id: b, titel: "Unbenannt 1", themaId: null, ordnerId: null },
      { id: c, titel: "Unbenannt 2", themaId: null, ordnerId: null },
    ]);
  });

  test("zwei gleichzeitig geschlossene Notizen bekommen nie denselben Namen", async () => {
    const cookie = await personAnmelden(u, "vera");
    const ids = await Promise.all(Array.from({ length: 6 }, () => neu(cookie)));

    const namen = await Promise.all(ids.map((id) => schliessen(cookie, id)));

    expect(namen.toSorted()).toEqual(["Unbenannt", "Unbenannt 1", "Unbenannt 2", "Unbenannt 3", "Unbenannt 4", "Unbenannt 5"]);
  });

  test("Lücken füllt die kleinste freie Nummer; Notizen anderer Personen und mit Titel zählen nicht mit", async () => {
    const cookie = await personAnmelden(u, "wim");
    const andere = await personAnmelden(u, "xaver");
    await schliessen(andere, await neu(andere));
    await schliessen(cookie, await neu(cookie), { titel: "Unbenannt 2" });
    const mitTitel = await neu(cookie);

    expect(await schliessen(cookie, await neu(cookie))).toBe("Unbenannt");
    expect(await schliessen(cookie, await neu(cookie))).toBe("Unbenannt 1");
    expect(await schliessen(cookie, await neu(cookie))).toBe("Unbenannt 3");
    expect(await schliessen(cookie, mitTitel, { titel: "Herz" })).toBe("Herz");
  });

  test("ohne Schliessen bleibt ein leerer Titel leer; eine bestehende Notiz ohne Titel heisst beim nächsten Schliessen Unbenannt", async () => {
    const cookie = await personAnmelden(u, "yara");
    const id = await neu(cookie);

    const gespeichert = await u.anfrage(`/api/notizen/${id}`, { cookie, methode: "PATCH", body: { titel: "" } });

    expect(notizKurzSchema.parse(await gespeichert.json()).titel).toBe("");
    expect(await schliessen(cookie, id)).toBe("Unbenannt");
  });

  test("in englischer Sprache heisst die Notiz Untitled", async () => {
    const cookie = await personAnmelden(u, "zoe");
    // Die Sprache wählt die Person beim ersten Login, einen Weg zum Ändern gibt es noch nicht. Darum hier direkt.
    const sitzung = await u.auth.api.getSession({ headers: new Headers({ cookie }) });
    const personId = sitzung?.user.id ?? "";
    await alsPerson(u.db, personId, (tx) => tx.update(personTabelle).set({ sprache: "en" }).where(eq(personTabelle.id, personId)));

    expect(await schliessen(cookie, await neu(cookie))).toBe("Untitled");
    expect(await schliessen(cookie, await neu(cookie))).toBe("Untitled 1");
  });
});

describe("Bild in einer eigenen Notiz", () => {
  test("ein hochgeladenes Bild kommt unter seiner Adresse unverändert zurück, auch nach einem Neustart des Servers", async () => {
    const cookie = await personAnmelden(u, "bea");
    const { id } = notizSchema.parse(await (await u.anfrage("/api/notizen", { cookie, body: {} })).json());

    const hochgeladen = await u.anfrage(`/api/notizen/${id}/bilder`, { cookie, body: bildFormular(PNG, "herz.png", "image/png") });

    expect(hochgeladen.status).toBe(201);
    const { url } = notizBildSchema.parse(await hochgeladen.json());
    expect(url).toMatch(/^\/api\/notiz-bilder\/[0-9a-f-]{36}$/);
    u = await u.neustarten();
    const gelesen = await u.anfrage(url, { cookie });
    expect(gelesen.status).toBe(200);
    expect(gelesen.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await gelesen.arrayBuffer())).toEqual(PNG);
  });

  test("eine andere Person liest das Bild nicht und lädt keins in fremde Notizen", async () => {
    const eva = await personAnmelden(u, "eva");
    const tim = await personAnmelden(u, "tim");
    const { id } = notizSchema.parse(await (await u.anfrage("/api/notizen", { cookie: eva, body: {} })).json());
    const { url } = notizBildSchema.parse(
      await (await u.anfrage(`/api/notizen/${id}/bilder`, { cookie: eva, body: bildFormular(PNG, "a.png", "image/png") })).json(),
    );

    const lesen = await u.anfrage(url, { cookie: tim });
    const hochladen = await u.anfrage(`/api/notizen/${id}/bilder`, { cookie: tim, body: bildFormular(PNG, "b.png", "image/png") });

    expect([lesen.status, hochladen.status]).toEqual([404, 404]);
    expect((await u.anfrage(url, { cookie: eva })).status).toBe(200);
  });

  test("nur PNG, JPEG, GIF, WebP und SVG, erkannt am Inhalt; andere Dateien lehnt der Server ab", async () => {
    const cookie = await personAnmelden(u, "ida");
    const { id } = notizSchema.parse(await (await u.anfrage("/api/notizen", { cookie, body: {} })).json());
    const text = new TextEncoder().encode("kein Bild");

    // Endung und Typ sagen PNG, der Inhalt nicht.
    const antwort = await u.anfrage(`/api/notizen/${id}/bilder`, { cookie, body: bildFormular(text, "x.png", "image/png") });

    expect(antwort.status).toBe(400);
    expect(fehlerSchema.parse(await antwort.json()).code).toBe("format_unbekannt");
  });
});

// Ticket 113: SVG kommt als PNG in die Notiz. Der Server wandelt beim Hochladen um und speichert nur das PNG, so gelangt
// kein Skript aus dem SVG in den Browser.
describe("SVG in einer eigenen Notiz", () => {
  test("ein hochgeladenes SVG kommt als PNG zurück, das Original speichert der Server nicht", async () => {
    const cookie = await personAnmelden(u, "svea");
    const { id } = notizSchema.parse(await (await u.anfrage("/api/notizen", { cookie, body: {} })).json());
    const svg = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"><rect width="100" height="50" fill="#c00"/></svg>',
    );

    const hochgeladen = await u.anfrage(`/api/notizen/${id}/bilder`, { cookie, body: bildFormular(svg, "kreis.svg", "image/svg+xml") });

    expect(hochgeladen.status).toBe(201);
    const { url } = notizBildSchema.parse(await hochgeladen.json());
    const gelesen = await u.anfrage(url, { cookie });
    expect(gelesen.headers.get("content-type")).toBe("image/png");
    const bild = pngLesen(new Uint8Array(await gelesen.arrayBuffer()));
    expect(pixelZaehlen(bild, (r, g, b, a) => r > 180 && g < 40 && b < 40 && a === 255)).toBe(bild.breite * bild.hoehe);
  });

  test("ein kaputtes SVG lehnt der Server als unlesbar ab und speichert nichts", async () => {
    const cookie = await personAnmelden(u, "svenja");
    const { id } = notizSchema.parse(await (await u.anfrage("/api/notizen", { cookie, body: {} })).json());
    const kaputt = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect');

    const antwort = await u.anfrage(`/api/notizen/${id}/bilder`, { cookie, body: bildFormular(kaputt, "kaputt.svg", "image/svg+xml") });

    expect(antwort.status).toBe(400);
    expect(fehlerSchema.parse(await antwort.json()).code).toBe("svg_unlesbar");
  });
});

/** Kleinstes gültiges PNG: ein Pixel. */
const PNG = new Uint8Array(
  Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"),
);

function bildFormular(daten: Uint8Array<ArrayBuffer>, name: string, typ: string) {
  const formular = new FormData();
  formular.set("datei", new File([daten], name, { type: typ }));
  return formular;
}

/** Ein Absatz, wie BlockNote ihn speichert. */
function absatz(id: string, text: string) {
  return {
    id,
    type: "paragraph",
    props: { backgroundColor: "default", textColor: "default", textAlignment: "left" },
    content: [{ type: "text", text, styles: {} }],
    children: [],
  };
}
