import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  dokumentSchema,
  lernzielListeSchema,
  notizKurzSchema,
  notizSchema,
  ordnerSchema,
  papierkorbEintragSchema,
  sessionSchema,
  terminSchema,
  themaUmfangSchema,
  themenUebersichtSchema,
} from "../src/shared/schemas";
import { papierkorbAufraeumen } from "../src/server/papierkorb";
import { pdfBauen } from "./pdf";
import { hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 190 (02-datenmodell.md, Regel "Papierkorb"): Ordner und Themen kommen in den Papierkorb, ein Ordner samt
// Inhalt, ein Thema mit dem, was die Person in der Warnung wählt. Im Papierkorb steht nur der Ordner oder das Thema.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

async function papierkorb(cookie: string) {
  return papierkorbEintragSchema.array().parse(await (await u.anfrage("/api/papierkorb", { cookie })).json());
}

async function uebersicht(cookie: string) {
  return themenUebersichtSchema.parse(await (await u.anfrage("/api/themen", { cookie })).json());
}

async function ordnerAnlegen(cookie: string, name: string, oberordnerId: string | null = null): Promise<string> {
  return ordnerSchema.parse(await (await u.anfrage("/api/ordner", { cookie, body: { name, oberordnerId } })).json()).id;
}

async function notizAnlegen(cookie: string, titel: string, ort: { ordnerId?: string; themaId?: string } = {}): Promise<string> {
  const { id } = notizSchema.parse(await (await u.anfrage("/api/notizen", { cookie, body: {} })).json());
  await u.anfrage(`/api/notizen/${id}`, { cookie, methode: "PATCH", body: { titel, ...ort } });
  return id;
}

async function notizen(cookie: string) {
  return notizKurzSchema.array().parse(await (await u.anfrage("/api/notizen", { cookie })).json());
}

const TAG = 24 * 60 * 60 * 1000;

const SKRIPT = { name: "skript.pdf", daten: pdfBauen([{ zeilen: ["Herzinsuffizienz"] }]) };

async function dokumenteInOrdnern(cookie: string) {
  return dokumentSchema.array().parse(await (await u.anfrage("/api/ordner/dokumente", { cookie })).json());
}

describe("Ordner", () => {
  test("ein gelöschter Ordner geht samt Unterordnern, Themen, Notizen und Dokumenten, im Papierkorb steht nur er", async () => {
    const cookie = await personAnmelden(u, "mara");
    const kardio = await ordnerAnlegen(cookie, "Kardio");
    const ekg = await ordnerAnlegen(cookie, "EKG", kardio);
    const bleibt = await ordnerAnlegen(cookie, "Bleibt");
    const thema = (await (await u.anfrage("/api/themen", { cookie, body: { name: "Herz", ordnerId: kardio } })).json()) as { id: string };
    const notiz = await notizAnlegen(cookie, "Rhythmus", { ordnerId: ekg });
    const dokument = dokumentSchema.parse(await (await hochladen(u, cookie, null, SKRIPT)).json()).id;
    await u.anfrage(`/api/dokumente/${dokument}`, { cookie, methode: "PATCH", body: { ordnerId: kardio } });

    expect((await u.anfrage(`/api/ordner/${kardio}`, { cookie, methode: "DELETE" })).status).toBe(204);

    expect(await uebersicht(cookie)).toEqual({ ordner: [{ id: bleibt, name: "Bleibt", oberordnerId: null }], themenOrdner: [], themen: [] });
    expect(await notizen(cookie)).toEqual([]);
    expect(await dokumenteInOrdnern(cookie)).toEqual([]);
    expect((await u.anfrage(`/api/themen/${thema.id}`, { cookie })).status).toBe(404);
    expect((await papierkorb(cookie)).map((e) => [e.art, e.id, e.titel])).toEqual([["ordner", kardio, "Kardio"]]);

    expect((await u.anfrage(`/api/papierkorb/ordner/${kardio}/wiederherstellen`, { cookie, body: {} })).status).toBe(204);

    const zurueck = await uebersicht(cookie);
    expect(zurueck.ordner.map((o) => o.id).toSorted()).toEqual([kardio, ekg, bleibt].toSorted());
    expect(zurueck.themen).toEqual([{ id: thema.id, name: "Herz", ordnerId: kardio }]);
    expect(await notizen(cookie)).toEqual([{ id: notiz, titel: "Rhythmus", themaId: null, ordnerId: ekg }]);
    expect((await dokumenteInOrdnern(cookie)).map((d) => d.id)).toEqual([dokument]);
    expect(await papierkorb(cookie)).toEqual([]);
  });
});

/** Ein Thema mit Lernziel, Termin, Session, Dokument und eigener Notiz. */
async function themaMitInhalt(cookie: string) {
  const id = await themaAnlegen(u, cookie, "Niere");
  const lernziele = lernzielListeSchema.parse(
    await (
      await u.anfrage(`/api/themen/${id}/lernziele`, {
        cookie,
        body: { lernziele: [{ wortlaut: "die Filtration erklären", denkstufe: "understand", erkennbarAn: "" }] },
      })
    ).json(),
  );
  const lernzielIds = lernziele.map((l) => l.id);
  await u.anfrage("/api/termine", { cookie, body: { themaId: id, name: "Prüfung Niere", art: "pruefung", datum: "2027-02-15" } });
  const dokument = dokumentSchema.parse(await (await hochladen(u, cookie, id, SKRIPT)).json()).id;
  const session = sessionSchema.parse(await (await u.anfrage("/api/sessions", { cookie, body: { themaId: id, lernzielIds } })).json()).id;
  const notiz = await notizAnlegen(cookie, "Nephron", { themaId: id });
  return { id, dokument, session, notiz };
}

async function termine(cookie: string) {
  return terminSchema.array().parse(await (await u.anfrage("/api/termine", { cookie })).json());
}

async function themaLoeschen(cookie: string, id: string, wahl: object) {
  return u.anfrage(`/api/themen/${id}`, { cookie, methode: "DELETE", body: wahl });
}

describe("Thema", () => {
  test("die Warnung nennt, wie viel am Thema hängt", async () => {
    const cookie = await personAnmelden(u, "nina");
    const thema = await themaMitInhalt(cookie);

    const umfang = themaUmfangSchema.parse(await (await u.anfrage(`/api/themen/${thema.id}/umfang`, { cookie })).json());

    expect(umfang).toEqual({ sessions: 1, dokumente: 1, notizen: 1, lernziele: 1, termine: 1, karteikarten: 0 });
  });

  test("ohne Wahl gehen nur Lernziele und Termine mit; Session, Dokument und Notiz kommen unter Nicht zugeordnet", async () => {
    const cookie = await personAnmelden(u, "olaf");
    const thema = await themaMitInhalt(cookie);

    expect((await themaLoeschen(cookie, thema.id, {})).status).toBe(204);

    expect((await uebersicht(cookie)).themen).toEqual([]);
    expect(await termine(cookie)).toEqual([]);
    expect((await u.anfrage(`/api/themen/${thema.id}/lernziele`, { cookie })).status).toBe(404);
    const session = sessionSchema.parse(await (await u.anfrage(`/api/sessions/${thema.session}`, { cookie })).json());
    expect(session.themaId).toBeNull();
    expect(dokumentSchema.array().parse(await (await u.anfrage("/api/dokumente", { cookie })).json()).map((d) => d.id)).toEqual([thema.dokument]);
    expect(await notizen(cookie)).toEqual([{ id: thema.notiz, titel: "Nephron", themaId: null, ordnerId: null }]);
    expect((await papierkorb(cookie)).map((e) => [e.art, e.titel])).toEqual([["thema", "Niere"]]);

    expect((await u.anfrage(`/api/papierkorb/thema/${thema.id}/wiederherstellen`, { cookie, body: {} })).status).toBe(204);

    expect((await uebersicht(cookie)).themen.map((t) => t.id)).toEqual([thema.id]);
    expect((await termine(cookie)).map((t) => t.name)).toEqual(["Prüfung Niere"]);
    expect(lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${thema.id}/lernziele`, { cookie })).json())).toHaveLength(1);
  });

  test("gewählte Sessions, Dokumente und Notizen gehen mit und kommen mit dem Thema zurück", async () => {
    const cookie = await personAnmelden(u, "petra");
    const thema = await themaMitInhalt(cookie);

    expect((await themaLoeschen(cookie, thema.id, { sessions: true, dokumente: true, notizen: true })).status).toBe(204);

    expect((await u.anfrage(`/api/sessions/${thema.session}`, { cookie })).status).toBe(404);
    expect((await u.anfrage(`/api/dokumente/${thema.dokument}/datei`, { cookie })).status).toBe(404);
    expect(await notizen(cookie)).toEqual([]);
    expect((await papierkorb(cookie)).map((e) => e.art)).toEqual(["thema"]);

    await u.anfrage(`/api/papierkorb/thema/${thema.id}/wiederherstellen`, { cookie, body: {} });

    expect(sessionSchema.parse(await (await u.anfrage(`/api/sessions/${thema.session}`, { cookie })).json()).themaId).toBe(thema.id);
    expect(dokumentSchema.array().parse(await (await u.anfrage(`/api/themen/${thema.id}/dokumente`, { cookie })).json()).map((d) => d.id)).toEqual([
      thema.dokument,
    ]);
    expect(await notizen(cookie)).toEqual([{ id: thema.notiz, titel: "Nephron", themaId: thema.id, ordnerId: null }]);
  });
});

describe("Wiederherstellen und Aufräumen", () => {
  test("eine Notiz, wiederhergestellt in einen gelöschten Ordner, kommt unter Nicht zugeordnet", async () => {
    const cookie = await personAnmelden(u, "quirin");
    const ordner = await ordnerAnlegen(cookie, "Kardio");
    const notiz = await notizAnlegen(cookie, "EKG", { ordnerId: ordner });
    await u.anfrage(`/api/notizen/${notiz}`, { cookie, methode: "DELETE" });
    await u.anfrage(`/api/ordner/${ordner}`, { cookie, methode: "DELETE" });

    expect((await u.anfrage(`/api/papierkorb/notiz/${notiz}/wiederherstellen`, { cookie, body: {} })).status).toBe(204);

    expect(await notizen(cookie)).toEqual([{ id: notiz, titel: "EKG", themaId: null, ordnerId: null }]);
    expect((await papierkorb(cookie)).map((e) => e.art)).toEqual(["ordner"]);
  });

  test("nach 30 Tagen löscht das Aufräumen Ordner und Thema samt allem, was mitging, auch die Datei des Dokuments", async () => {
    const cookie = await personAnmelden(u, "rosa");
    const personId = (await u.auth.api.getSession({ headers: new Headers({ cookie }) }))?.user.id ?? "";
    const ordner = await ordnerAnlegen(cookie, "Kardio");
    const thema = await themaMitInhalt(cookie);
    await u.anfrage(`/api/themen/${thema.id}`, { cookie, methode: "PATCH", body: { ordnerId: ordner } });
    const spaeter = await notizAnlegen(cookie, "Später fällig", { ordnerId: ordner });
    await u.anfrage(`/api/notizen/${spaeter}`, { cookie, methode: "DELETE" });
    await u.anfrage(`/api/ordner/${ordner}`, { cookie, methode: "DELETE" });
    await u.alsVerwaltung(`UPDATE notiz SET geloescht_am = now() + interval '10 days' WHERE id = '${spaeter}'`);

    await papierkorbAufraeumen({ db: u.db, ablage: u.ablage, jetzt: new Date(Date.now() + 31 * TAG) });

    expect((await papierkorb(cookie)).map((e) => e.id)).toEqual([spaeter]);
    await expect(u.ablage.lesen(personId, thema.dokument)).rejects.toThrow();
    expect((await u.anfrage(`/api/papierkorb/ordner/${ordner}/wiederherstellen`, { cookie, body: {} })).status).toBe(404);
    expect((await u.anfrage(`/api/papierkorb/notiz/${spaeter}/wiederherstellen`, { cookie, body: {} })).status).toBe(204);
    expect((await notizen(cookie)).map((n) => [n.id, n.ordnerId])).toEqual([[spaeter, null]]);
  });
});
