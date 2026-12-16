import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { alsPerson } from "../src/server/db/client";
import { skizze } from "../src/server/db/schema";
import { fehlerSchema, gespraechSchema, notizSchema, papierkorbEintragSchema, sessionSchema, skizzeKurzSchema, skizzeSchema } from "../src/shared/schemas";
import { pngBauen } from "./png";
import { personAnmelden, skizzeFormular, umgebungErstellen, URSPRUNG, type Umgebung } from "./umgebung";

// Skizzen, Ticket 24. Eine Skizze ist eine Zeichnung aus Excalidraw: die Szene als Vektordaten, damit die Person sie
// wieder bearbeiten kann, und ein PNG für das Modell. Sie liegt in der Tabelle `skizze`, unabhängig von Versuch und
// Session, damit dieselbe Skizze später auch in einer Notiz stehen kann (Ticket 102).

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

/** Eine Szene, wie Excalidraw sie liefert: ein Rechteck mit Text. Was der Server nicht kennt, bleibt unverändert. */
const SZENE = {
  elements: [
    { id: "r1", type: "rectangle", x: 10, y: 20, width: 200, height: 80, version: 3, strokeColor: "#1e1e1e" },
    { id: "t1", type: "text", x: 30, y: 45, width: 120, height: 25, text: "Nachlast", version: 2 },
  ],
  files: {},
};

describe("Skizze", () => {
  test("eine gespeicherte Skizze kommt mit Titel, Szene und Bild zurück, ohne Session", async () => {
    const cookie = await personAnmelden(u, "lena");
    const bild = pngBauen(40, 20);

    const angelegt = await u.anfrage("/api/skizzen", { cookie, body: skizzeFormular(SZENE, bild, "Vor- und Nachlast") });

    expect(angelegt.status).toBe(201);
    const { id } = skizzeSchema.pick({ id: true }).parse(await angelegt.json());
    const gelesen = await u.anfrage(`/api/skizzen/${id}`, { cookie });
    expect(skizzeSchema.parse(await gelesen.json())).toEqual({ id, titel: "Vor- und Nachlast", szene: SZENE });
    const png = await u.anfrage(`/api/skizzen/${id}/bild`, { cookie });
    expect(png.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await png.arrayBuffer())).toEqual(bild);
  });

  test("eine andere Person liest weder Szene noch Bild", async () => {
    const eva = await personAnmelden(u, "eva");
    const tim = await personAnmelden(u, "tim");
    const { id } = skizzeSchema
      .pick({ id: true })
      .parse(await (await u.anfrage("/api/skizzen", { cookie: eva, body: skizzeFormular(SZENE, pngBauen(4, 4)) })).json());

    const szene = await u.anfrage(`/api/skizzen/${id}`, { cookie: tim });
    const bild = await u.anfrage(`/api/skizzen/${id}/bild`, { cookie: tim });

    expect([szene.status, bild.status]).toEqual([404, 404]);
  });

  test("das Bild muss ein PNG sein, höchstens 1568 Pixel an der längsten Kante, sonst lehnt der Server ab", async () => {
    const cookie = await personAnmelden(u, "ida");
    const keinPng = new Uint8Array(new TextEncoder().encode("kein Bild"));

    const ohnePng = await u.anfrage("/api/skizzen", { cookie, body: skizzeFormular(SZENE, keinPng) });
    // So gross war die Skizze in der Testkonversation, 06-offene-punkte.md: Das Modell las sie erst verkleinert.
    const zuBreit = await u.anfrage("/api/skizzen", { cookie, body: skizzeFormular(SZENE, pngBauen(1569, 10)) });
    const zuHoch = await u.anfrage("/api/skizzen", { cookie, body: skizzeFormular(SZENE, pngBauen(10, 1569)) });
    const passt = await u.anfrage("/api/skizzen", { cookie, body: skizzeFormular(SZENE, pngBauen(1568, 10)) });

    expect([ohnePng.status, zuBreit.status, zuHoch.status, passt.status]).toEqual([400, 400, 400, 201]);
  });
});

// Ticket 102: Skizzen in eigenen Notizen. Eine Skizze, die die Person in einer Notiz zeichnet, liegt auch unter Inhalte,
// Skizzen. Ticket 131: Bearbeitet die Person sie, überschreibt der Server dieselbe Zeile.
describe("Inhalte, Skizzen", () => {
  const anlegen = async (cookie: string, titel: string, ablage: { unterSkizzen?: boolean }) => {
    const antwort = await u.anfrage("/api/skizzen", { cookie, body: skizzeFormular(SZENE, pngBauen(4, 4), titel, ablage) });
    expect(antwort.status).toBe(201);
    return skizzeSchema.pick({ id: true }).parse(await antwort.json()).id;
  };

  test("die Liste zeigt Skizzen unter Skizzen, nicht Skizzen nur als Antwort", async () => {
    const cookie = await personAnmelden(u, "noa");
    const herz = await anlegen(cookie, "Herzzyklus", { unterSkizzen: true });
    await anlegen(cookie, "nur als Antwort", {});
    const andere = await anlegen(cookie, "Nephron", { unterSkizzen: true });

    const liste = await u.anfrage("/api/skizzen", { cookie });

    expect(liste.status).toBe(200);
    expect(skizzeKurzSchema.array().parse(await liste.json())).toEqual([
      { id: andere, titel: "Nephron" },
      { id: herz, titel: "Herzzyklus" },
    ]);
  });

  test("fremde Skizzen fehlen in der Liste", async () => {
    const eva = await personAnmelden(u, "eva2");
    const tim = await personAnmelden(u, "tim2");
    const fremd = await anlegen(eva, "Evas", { unterSkizzen: true });

    expect(await (await u.anfrage("/api/skizzen", { cookie: tim })).json()).toEqual([]);
    expect(skizzeKurzSchema.array().parse(await (await u.anfrage("/api/skizzen", { cookie: eva })).json())).toEqual([
      { id: fremd, titel: "Evas" },
    ]);
  });

  test("Bearbeiten überschreibt die Skizze: dieselbe ID, neuer Titel, neue Szene, neues Bild, keine zweite in der Liste", async () => {
    const cookie = await personAnmelden(u, "mara");
    const id = await anlegen(cookie, "Herzzyklus", { unterSkizzen: true });
    const neueSzene = { elements: [{ id: "e1", type: "ellipse", x: 5, y: 5, width: 40, height: 40 }], files: {} };
    const neuesBild = pngBauen(12, 7);

    const geaendert = await u.anfrage(`/api/skizzen/${id}`, {
      cookie,
      methode: "PUT",
      body: skizzeFormular(neueSzene, neuesBild, "Herzzyklus, ergänzt"),
    });

    expect(geaendert.status).toBe(200);
    expect(skizzeSchema.parse(await (await u.anfrage(`/api/skizzen/${id}`, { cookie })).json())).toEqual({
      id,
      titel: "Herzzyklus, ergänzt",
      szene: neueSzene,
    });
    expect(new Uint8Array(await (await u.anfrage(`/api/skizzen/${id}/bild`, { cookie })).arrayBuffer())).toEqual(neuesBild);
    expect(await (await u.anfrage("/api/skizzen", { cookie })).json()).toEqual([{ id, titel: "Herzzyklus, ergänzt", ort: null }]);
  });

  // Das Bild einer Skizze speichert der Browser zwischen. Nach dem Überschreiben darf er die alte Fassung nicht zeigen.
  test("das Bild einer Skizze unter Skizzen prüft der Browser jedes Mal nach und bekommt nach dem Bearbeiten die neue Fassung", async () => {
    const cookie = await personAnmelden(u, "pia");
    const id = await anlegen(cookie, "Nephron", { unterSkizzen: true });
    const erstes = await u.anfrage(`/api/skizzen/${id}/bild`, { cookie });
    const marke = erstes.headers.get("etag") ?? "";
    const nachfragen = () => u.app.request(`${URSPRUNG}/api/skizzen/${id}/bild`, { headers: { cookie, "if-none-match": marke } });

    const unveraendert = await nachfragen();
    const neuesBild = pngBauen(8, 3);
    await u.anfrage(`/api/skizzen/${id}`, { cookie, methode: "PUT", body: skizzeFormular(SZENE, neuesBild, "Nephron") });
    const nachBearbeiten = await nachfragen();

    expect(erstes.headers.get("cache-control")).toBe("private, no-cache");
    expect(marke).not.toBe("");
    expect(unveraendert.status).toBe(304);
    expect(nachBearbeiten.status).toBe(200);
    expect(new Uint8Array(await nachBearbeiten.arrayBuffer())).toEqual(neuesBild);
  });

  test("eine Skizze nur als Antwort ändert sich nie, und unter Skizzen legt sie die App nicht nachträglich ab", async () => {
    const cookie = await personAnmelden(u, "jona");
    const id = await anlegen(cookie, "Antwort", {});

    const geaendert = await u.anfrage(`/api/skizzen/${id}`, { cookie, methode: "PUT", body: skizzeFormular(SZENE, pngBauen(9, 9), "anders") });
    const umgelegt = alsPerson(u.db, await personId(cookie), (tx) => tx.update(skizze).set({ unterSkizzen: true }).where(eq(skizze.id, id)));

    expect(geaendert.status).toBe(404);
    await expect(umgelegt).rejects.toMatchObject({ cause: { code: "42501" } });
    expect(skizzeSchema.parse(await (await u.anfrage(`/api/skizzen/${id}`, { cookie })).json()).titel).toBe("Antwort");
  });

  test("eine fremde Skizze überschreibt niemand", async () => {
    const eva = await personAnmelden(u, "eva4");
    const tim = await personAnmelden(u, "tim4");
    const id = await anlegen(eva, "Evas", { unterSkizzen: true });

    const geaendert = await u.anfrage(`/api/skizzen/${id}`, { cookie: tim, methode: "PUT", body: skizzeFormular(SZENE, pngBauen(9, 9), "Tims") });

    expect(geaendert.status).toBe(404);
    expect(skizzeSchema.parse(await (await u.anfrage(`/api/skizzen/${id}`, { cookie: eva })).json()).titel).toBe("Evas");
  });
});

// Ticket 36: "Speichern" an einer Skizze aus einer Antwort legt eine Kopie unter Inhalte, Skizzen ab. Die Skizze der
// Antwort bleibt, wie sie ist (Ticket 131); nur die Kopie lässt sich in Notizen einfügen und überschreiben.
describe("Skizze aus einer Antwort speichern", () => {
  const antwortSkizze = async (cookie: string, titel: string) => {
    const antwort = await u.anfrage("/api/skizzen", { cookie, body: skizzeFormular(SZENE, pngBauen(6, 3), titel) });
    return skizzeSchema.pick({ id: true }).parse(await antwort.json()).id;
  };
  const speichern = (cookie: string, id: string) => u.anfrage(`/api/skizzen/${id}/speichern`, { cookie, methode: "POST" });

  test("Speichern legt eine Kopie mit Titel, Szene und Bild unter Skizzen ab, die Antwort-Skizze bleibt ausserhalb", async () => {
    const cookie = await personAnmelden(u, "lea");
    const id = await antwortSkizze(cookie, "Vorlast");

    const gespeichert = await speichern(cookie, id);

    expect(gespeichert.status).toBe(201);
    const kopie = skizzeSchema.pick({ id: true }).parse(await gespeichert.json()).id;
    expect(kopie).not.toBe(id);
    expect(await (await u.anfrage("/api/skizzen", { cookie })).json()).toEqual([{ id: kopie, titel: "Vorlast", ort: null }]);
    expect(skizzeSchema.parse(await (await u.anfrage(`/api/skizzen/${kopie}`, { cookie })).json())).toEqual({ id: kopie, titel: "Vorlast", szene: SZENE });
    expect(new Uint8Array(await (await u.anfrage(`/api/skizzen/${kopie}/bild`, { cookie })).arrayBuffer())).toEqual(pngBauen(6, 3));
  });

  test("ein zweites Speichern derselben Antwort-Skizze legt keine zweite Kopie an", async () => {
    const cookie = await personAnmelden(u, "lea2");
    const id = await antwortSkizze(cookie, "Nachlast");

    const erste = await speichern(cookie, id);
    const zweite = await speichern(cookie, id);

    expect([erste.status, zweite.status]).toEqual([201, 200]);
    const kopie = skizzeSchema.pick({ id: true }).parse(await erste.json()).id;
    expect(skizzeSchema.pick({ id: true }).parse(await zweite.json()).id).toBe(kopie);
    expect(await (await u.anfrage("/api/skizzen", { cookie })).json()).toEqual([{ id: kopie, titel: "Nachlast", ort: null }]);
  });

  test("eine Skizze, die schon unter Skizzen liegt, bleibt beim Speichern allein", async () => {
    const cookie = await personAnmelden(u, "lea3");
    const angelegt = await u.anfrage("/api/skizzen", { cookie, body: skizzeFormular(SZENE, pngBauen(4, 4), "Niere", { unterSkizzen: true }) });
    const { id } = skizzeSchema.pick({ id: true }).parse(await angelegt.json());

    const gespeichert = await speichern(cookie, id);

    expect(gespeichert.status).toBe(200);
    expect(skizzeSchema.pick({ id: true }).parse(await gespeichert.json()).id).toBe(id);
    expect(await (await u.anfrage("/api/skizzen", { cookie })).json()).toEqual([{ id, titel: "Niere", ort: null }]);
  });

  test("eine fremde Skizze speichert niemand", async () => {
    const eva = await personAnmelden(u, "eva5");
    const tim = await personAnmelden(u, "tim5");
    const id = await antwortSkizze(eva, "Evas");

    const gespeichert = await speichern(tim, id);

    expect(gespeichert.status).toBe(404);
    expect(await (await u.anfrage("/api/skizzen", { cookie: tim })).json()).toEqual([]);
  });
});

// Ticket 157: "Speichern" ist ein Umschalter (04-oberflaeche.md). Der zweite Klick entfernt die Kopie unter Skizzen, die
// Skizze der Antwort bleibt.
describe("Gespeicherte Skizze zurücknehmen", () => {
  const antwortSkizze = async (cookie: string, titel: string) => {
    const antwort = await u.anfrage("/api/skizzen", { cookie, body: skizzeFormular(SZENE, pngBauen(6, 3), titel) });
    return skizzeSchema.pick({ id: true }).parse(await antwort.json()).id;
  };
  const speichern = async (cookie: string, id: string) =>
    skizzeSchema.pick({ id: true }).parse(await (await u.anfrage(`/api/skizzen/${id}/speichern`, { cookie, methode: "POST" })).json()).id;
  const zuruecknehmen = (cookie: string, id: string, bestaetigt = false) =>
    u.anfrage(`/api/skizzen/${id}/speichern${bestaetigt ? "?bestaetigt=1" : ""}`, { cookie, methode: "DELETE" });

  test("Zurücknehmen legt die Kopie in den Papierkorb, die Skizze der Antwort bleibt und lässt sich wieder speichern", async () => {
    const cookie = await personAnmelden(u, "mia");
    const id = await antwortSkizze(cookie, "Vorlast");
    const kopie = await speichern(cookie, id);

    const antwort = await zuruecknehmen(cookie, id);

    expect(antwort.status).toBe(204);
    expect(await (await u.anfrage("/api/skizzen", { cookie })).json()).toEqual([]);
    expect((await u.anfrage(`/api/skizzen/${kopie}`, { cookie })).status).toBe(404);
    expect((await u.anfrage(`/api/skizzen/${id}`, { cookie })).status).toBe(200);
    expect((await zuruecknehmen(cookie, id)).status).toBe(404);
    // Ticket 99: Die Kopie liegt im Papierkorb. Ein neues Speichern holt sie von dort zurück, statt eine zweite anzulegen.
    const papierkorb = papierkorbEintragSchema.array().parse(await (await u.anfrage("/api/papierkorb", { cookie })).json());
    expect(papierkorb.map((e) => [e.art, e.id])).toEqual([["skizze", kopie]]);
    expect(await speichern(cookie, id)).toBe(kopie);
    expect(await (await u.anfrage("/api/papierkorb", { cookie })).json()).toEqual([]);
  });

  test("das Gespräch nennt die Nachricht mit der Skizze gespeichert, solange die Kopie unter Skizzen liegt", async () => {
    const cookie = await personAnmelden(u, "mia4");
    const id = await antwortSkizze(cookie, "Herz");
    const session = sessionSchema.parse(await (await u.anfrage("/api/sessions", { cookie, body: { themaId: null, schwerpunkt: "Herz" } })).json());
    await u.alsVerwaltung(
      `INSERT INTO nachricht (person_id, rolle, text, session_id, skizze_id) SELECT person_id, 'person', 'Meine Skizze', id, '${id}' FROM session WHERE id = '${session.id}'`,
    );
    const gespeichert = async () =>
      gespraechSchema.parse(await (await u.anfrage(`/api/sessions/${session.id}/gespraech`, { cookie })).json()).nachrichten.map((n) => n.gespeichert);

    expect(await gespeichert()).toEqual([undefined]);
    await speichern(cookie, id);
    expect(await gespeichert()).toEqual([true]);
    await zuruecknehmen(cookie, id);
    expect(await gespeichert()).toEqual([undefined]);
  });

  test("eine seither geänderte Kopie bleibt, bis die Person die Warnung bestätigt", async () => {
    const cookie = await personAnmelden(u, "mia2");
    const id = await antwortSkizze(cookie, "Nachlast");
    const kopie = await speichern(cookie, id);
    await u.anfrage(`/api/skizzen/${kopie}`, { cookie, methode: "PUT", body: skizzeFormular(SZENE, pngBauen(6, 3), "Nachlast, ergänzt") });

    const ohne = await zuruecknehmen(cookie, id);

    expect(ohne.status).toBe(409);
    expect(fehlerSchema.parse(await ohne.json()).code).toBe("geaendert");
    expect(await (await u.anfrage("/api/skizzen", { cookie })).json()).toEqual([{ id: kopie, titel: "Nachlast, ergänzt", ort: null }]);
    expect((await zuruecknehmen(cookie, id, true)).status).toBe(204);
    expect(await (await u.anfrage("/api/skizzen", { cookie })).json()).toEqual([]);
  });

  test("eine Kopie, die in einer Notiz steht, bleibt, bis die Person die Warnung bestätigt", async () => {
    const cookie = await personAnmelden(u, "mia3");
    const id = await antwortSkizze(cookie, "Niere");
    const kopie = await speichern(cookie, id);
    const notiz = notizSchema.parse(await (await u.anfrage("/api/notizen", { cookie, body: {} })).json());
    const inhalt = [{ id: "b1", type: "skizze", props: { skizzeId: kopie }, content: [], children: [] }];
    const geaendert = await u.anfrage(`/api/notizen/${notiz.id}`, { cookie, methode: "PATCH", body: { inhalt } });
    expect(geaendert.status).toBe(200);

    const ohne = await zuruecknehmen(cookie, id);

    expect(ohne.status).toBe(409);
    expect(fehlerSchema.parse(await ohne.json()).code).toBe("in_notiz");
    expect((await zuruecknehmen(cookie, id, true)).status).toBe(204);
  });

  test("eine selbst angelegte Skizze, die Skizze der Antwort und fremde Kopien löscht das Zurücknehmen nicht", async () => {
    const eva = await personAnmelden(u, "eva7");
    const tim = await personAnmelden(u, "tim7");
    const id = await antwortSkizze(eva, "Evas");
    const kopie = await speichern(eva, id);
    const eigene = skizzeSchema
      .pick({ id: true })
      .parse(await (await u.anfrage("/api/skizzen", { cookie: eva, body: skizzeFormular(SZENE, pngBauen(4, 4), "Eigene", { unterSkizzen: true }) })).json()).id;

    const status = [
      (await zuruecknehmen(tim, id, true)).status,
      (await zuruecknehmen(eva, eigene, true)).status,
      (await zuruecknehmen(eva, kopie, true)).status,
    ];

    expect(status).toEqual([404, 404, 404]);
    expect(await (await u.anfrage("/api/skizzen", { cookie: eva })).json()).toEqual([
      { id: eigene, titel: "Eigene", ort: null },
      { id: kopie, titel: "Evas", ort: null },
    ]);
    expect((await u.anfrage(`/api/skizzen/${id}`, { cookie: eva })).status).toBe(200);
  });
});

/** Die Person zu einem Cookie, für Schreiben direkt in der Datenbank als sie selbst. */
async function personId(cookie: string) {
  const sitzung = await u.auth.api.getSession({ headers: new Headers({ cookie }) });
  return sitzung?.user.id ?? "";
}
