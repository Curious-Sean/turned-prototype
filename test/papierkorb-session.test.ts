import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  dokumentSchema,
  inhaltEintragSchema,
  lernzielListeSchema,
  mitschriftSchema,
  papierkorbEintragSchema,
  sessionSchema,
  sessionUmfangSchema,
} from "../src/shared/schemas";
import { papierkorbAufraeumen } from "../src/server/papierkorb";
import { pdfBauen } from "./pdf";
import { hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 198 (02-datenmodell.md, Regel "Papierkorb"): Sessions kommen in den Papierkorb mit dem, was die Person in der
// Warnung wählt; Dokumente eines Themas oder einer Session kommen einzeln in den Papierkorb.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

const TAG = 24 * 60 * 60 * 1000;

const SKRIPT = { name: "skript.pdf", daten: pdfBauen([{ zeilen: ["Herzinsuffizienz"] }]) };

async function papierkorb(cookie: string) {
  return papierkorbEintragSchema.array().parse(await (await u.anfrage("/api/papierkorb", { cookie })).json());
}

async function dokumente(cookie: string, pfad: string) {
  return dokumentSchema.array().parse(await (await u.anfrage(pfad, { cookie })).json()).map((d) => d.id);
}

/** Eine Session ohne Thema, der die Person beim Start ein Dokument gab. Das Dokument gehört dann ihr. */
async function sessionMitDokument(cookie: string) {
  const dokument = dokumentSchema.parse(await (await hochladen(u, cookie, null, SKRIPT)).json()).id;
  const session = sessionSchema.parse(await (await u.anfrage("/api/sessions", { cookie, body: { themaId: null, schwerpunkt: "Nachlast", dokumentIds: [dokument] } })).json()).id;
  return { session, dokument };
}

describe("Dokument eines Themas oder einer Session", () => {
  test("Löschen legt das Dokument eines Themas in den Papierkorb, Wiederherstellen gibt es dem Thema zurück", async () => {
    const cookie = await personAnmelden(u, "anna");
    const thema = await themaAnlegen(u, cookie, "Herz");
    const dokument = dokumentSchema.parse(await (await hochladen(u, cookie, thema, SKRIPT)).json()).id;

    expect((await u.anfrage(`/api/dokumente/${dokument}`, { cookie, methode: "DELETE" })).status).toBe(204);

    expect(await dokumente(cookie, `/api/themen/${thema}/dokumente`)).toEqual([]);
    expect((await papierkorb(cookie)).map((e) => [e.art, e.id])).toEqual([["dokument", dokument]]);

    expect((await u.anfrage(`/api/papierkorb/dokument/${dokument}/wiederherstellen`, { cookie, body: {} })).status).toBe(204);
    expect(await dokumente(cookie, `/api/themen/${thema}/dokumente`)).toEqual([dokument]);
  });

  test("liegt das Thema inzwischen im Papierkorb, kommt das Dokument unter Nicht zugeordnet zurück", async () => {
    const cookie = await personAnmelden(u, "bert");
    const thema = await themaAnlegen(u, cookie, "Herz");
    const dokument = dokumentSchema.parse(await (await hochladen(u, cookie, thema, SKRIPT)).json()).id;
    await u.anfrage(`/api/dokumente/${dokument}`, { cookie, methode: "DELETE" });
    await u.anfrage(`/api/themen/${thema}`, { cookie, methode: "DELETE", body: {} });

    expect((await u.anfrage(`/api/papierkorb/dokument/${dokument}/wiederherstellen`, { cookie, body: {} })).status).toBe(204);

    expect(await dokumente(cookie, "/api/dokumente")).toEqual([dokument]);
  });

  test("Löschen legt das Dokument einer Session in den Papierkorb", async () => {
    const cookie = await personAnmelden(u, "carla");
    const { dokument } = await sessionMitDokument(cookie);

    expect((await u.anfrage(`/api/dokumente/${dokument}`, { cookie, methode: "DELETE" })).status).toBe(204);

    expect((await papierkorb(cookie)).map((e) => [e.art, e.id])).toEqual([["dokument", dokument]]);
  });
});

/** Eine Session im Thema `thema` mit einem neuen Lernziel. */
async function sessionImThema(cookie: string, thema: string): Promise<string> {
  const lernziele = lernzielListeSchema.parse(
    await (
      await u.anfrage(`/api/themen/${thema}/lernziele`, {
        cookie,
        body: { lernziele: [{ wortlaut: "die Vorlast erklären", denkstufe: "understand", erkennbarAn: "" }] },
      })
    ).json(),
  );
  const body = { themaId: thema, lernzielIds: lernziele.map((l) => l.id) };
  return sessionSchema.parse(await (await u.anfrage("/api/sessions", { cookie, body })).json()).id;
}

async function sessionLoeschen(cookie: string, id: string, wahl: object) {
  return u.anfrage(`/api/sessions/${id}`, { cookie, methode: "DELETE", body: wahl });
}

describe("Session", () => {
  test("ohne Wahl kommt die Session in den Papierkorb, ihr Dokument unter Nicht zugeordnet; Wiederherstellen holt sie zurück", async () => {
    const cookie = await personAnmelden(u, "dora");
    const { session, dokument } = await sessionMitDokument(cookie);

    expect((await sessionLoeschen(cookie, session, {})).status).toBe(204);

    expect((await u.anfrage(`/api/sessions/${session}`, { cookie })).status).toBe(404);
    expect(await dokumente(cookie, "/api/dokumente")).toEqual([dokument]);
    expect((await papierkorb(cookie)).map((e) => [e.art, e.id, e.titel])).toEqual([["session", session, "Nachlast"]]);

    expect((await u.anfrage(`/api/papierkorb/session/${session}/wiederherstellen`, { cookie, body: {} })).status).toBe(204);

    expect((await u.anfrage(`/api/sessions/${session}`, { cookie })).status).toBe(200);
    expect(await papierkorb(cookie)).toEqual([]);
  });

  test("ein gewähltes Dokument geht mit der Session und kommt mit ihr zurück", async () => {
    const cookie = await personAnmelden(u, "emil");
    const { session, dokument } = await sessionMitDokument(cookie);

    await sessionLoeschen(cookie, session, { dokumente: true });

    expect(await dokumente(cookie, "/api/dokumente")).toEqual([]);
    expect((await u.anfrage(`/api/dokumente/${dokument}/datei`, { cookie })).status).toBe(404);
    expect((await papierkorb(cookie)).map((e) => e.art)).toEqual(["session"]);

    await u.anfrage(`/api/papierkorb/session/${session}/wiederherstellen`, { cookie, body: {} });

    expect((await u.anfrage(`/api/dokumente/${dokument}/datei`, { cookie })).status).toBe(200);
  });

  test("liegt ihr Thema im Papierkorb, kommt die Session ohne Thema zurück", async () => {
    const cookie = await personAnmelden(u, "fritz");
    const thema = await themaAnlegen(u, cookie, "Herz");
    const session = await sessionImThema(cookie, thema);
    await sessionLoeschen(cookie, session, {});
    await u.anfrage(`/api/themen/${thema}`, { cookie, methode: "DELETE", body: {} });

    await u.anfrage(`/api/papierkorb/session/${session}/wiederherstellen`, { cookie, body: {} });

    expect(sessionSchema.parse(await (await u.anfrage(`/api/sessions/${session}`, { cookie })).json()).themaId).toBeNull();
  });
});

describe("Mitschrift", () => {
  async function mitschriften(cookie: string) {
    return inhaltEintragSchema.array().parse(await (await u.anfrage("/api/inhalte/mitschriften", { cookie })).json());
  }

  /** Eine Session ohne Thema mit einem Konzept in der Mitschrift. */
  async function sessionMitMitschrift(cookie: string) {
    const { session } = await sessionMitDokument(cookie);
    await u.anfrage(`/api/sessions/${session}/mitschrift`, { cookie, methode: "PATCH", body: { markdown: "## Konzepte\n\n### Nachlast\n- Druck" } });
    return session;
  }

  test("die Warnung zählt die Blöcke der Mitschrift und die Dokumente der Session", async () => {
    const cookie = await personAnmelden(u, "gerda");
    const session = await sessionMitMitschrift(cookie);

    const umfang = sessionUmfangSchema.parse(await (await u.anfrage(`/api/sessions/${session}/umfang`, { cookie })).json());

    expect(umfang).toEqual({ dokumente: 1, mitschrift: 1, fehler: 0 });
  });

  test("ohne Wahl bleibt die Mitschrift unter Inhalte, Mitschriften und lässt sich lesen, auch nach dem Aufräumen", async () => {
    const cookie = await personAnmelden(u, "hanna");
    const session = await sessionMitMitschrift(cookie);

    await sessionLoeschen(cookie, session, {});

    expect((await mitschriften(cookie)).map((m) => [m.titel, m.text])).toEqual([["Nachlast", "### Nachlast\n\n- Druck"]]);
    expect(mitschriftSchema.parse(await (await u.anfrage(`/api/sessions/${session}/mitschrift`, { cookie })).json()).markdown).toBe(
      "## Konzepte\n\n### Nachlast\n\n- Druck",
    );

    await papierkorbAufraeumen({ db: u.db, ablage: u.ablage, jetzt: new Date(Date.now() + 31 * TAG) });

    expect((await mitschriften(cookie)).map((m) => m.titel)).toEqual(["Nachlast"]);
    expect(await papierkorb(cookie)).toEqual([]);
  });

  async function mitschriftId(cookie: string) {
    return (await mitschriften(cookie))[0]?.id ?? "";
  }

  async function schreiben(cookie: string, session: string, konzept: string) {
    const r = await u.anfrage(`/api/sessions/${session}/mitschrift`, { cookie, methode: "PATCH", body: { markdown: `## Konzepte\n\n### ${konzept}\n- x` } });
    expect(r.ok).toBe(true);
  }

  test("allein gelöscht liegt die Mitschrift im Papierkorb, die Session beginnt eine neue, Wiederherstellen tauscht beide (Ticket 793)", async () => {
    const cookie = await personAnmelden(u, "jana");
    const session = await sessionMitMitschrift(cookie);
    const alt = await mitschriftId(cookie);

    expect((await u.anfrage(`/api/mitschriften/${alt}`, { cookie, methode: "DELETE" })).status).toBe(204);

    expect(await mitschriften(cookie)).toEqual([]);
    expect((await papierkorb(cookie)).map((e) => [e.art, e.id, e.titel])).toEqual([["mitschrift", alt, "Nachlast"]]);
    expect((await papierkorb(cookie))[0]?.text).toContain("Druck");
    expect((await u.anfrage(`/api/sessions/${session}`, { cookie })).status).toBe(200);

    await schreiben(cookie, session, "Vorlast");
    const neu = await mitschriftId(cookie);
    expect(neu).not.toBe(alt);

    expect((await u.anfrage(`/api/papierkorb/mitschrift/${alt}/wiederherstellen`, { cookie, body: {} })).status).toBe(204);
    expect(await mitschriftId(cookie)).toBe(alt);
    expect((await papierkorb(cookie)).map((e) => e.id)).toEqual([neu]);
  });

  test("holt die Person erst die ältere Mitschrift und dann die Session zurück, bleibt die neuere im Papierkorb (Ticket 793)", async () => {
    const cookie = await personAnmelden(u, "karl");
    const session = await sessionMitMitschrift(cookie);
    const alt = await mitschriftId(cookie);
    await u.anfrage(`/api/mitschriften/${alt}`, { cookie, methode: "DELETE" });
    await schreiben(cookie, session, "Vorlast");
    const neu = await mitschriftId(cookie);
    await sessionLoeschen(cookie, session, { mitschrift: true });

    await u.anfrage(`/api/papierkorb/mitschrift/${alt}/wiederherstellen`, { cookie, body: {} });
    expect((await u.anfrage(`/api/papierkorb/session/${session}/wiederherstellen`, { cookie, body: {} })).status).toBe(204);

    expect(await mitschriftId(cookie)).toBe(alt);
    expect((await papierkorb(cookie)).map((e) => [e.art, e.id])).toEqual([["mitschrift", neu]]);
  });

  test("eine später gelöschte Mitschrift behält ihre 30 Tage, auch wenn die Session vorher fällig ist (Ticket 793)", async () => {
    const cookie = await personAnmelden(u, "lena");
    const session = await sessionMitMitschrift(cookie);
    const id = await mitschriftId(cookie);
    await sessionLoeschen(cookie, session, {});
    await u.anfrage(`/api/mitschriften/${id}`, { cookie, methode: "DELETE" });
    await u.alsVerwaltung(`UPDATE session SET geloescht_am = now() - interval '31 days' WHERE id = '${session}'`);

    await papierkorbAufraeumen({ db: u.db, ablage: u.ablage });
    expect((await papierkorb(cookie)).map((e) => [e.art, e.titel])).toEqual([["mitschrift", "Nachlast"]]);

    await papierkorbAufraeumen({ db: u.db, ablage: u.ablage, jetzt: new Date(Date.now() + 31 * TAG) });
    expect(await papierkorb(cookie)).toEqual([]);
  });

  test("gewählt geht die Mitschrift mit der Session; das Aufräumen löscht beide", async () => {
    const cookie = await personAnmelden(u, "ida");
    const session = await sessionMitMitschrift(cookie);

    await sessionLoeschen(cookie, session, { mitschrift: true });

    expect(await mitschriften(cookie)).toEqual([]);

    await papierkorbAufraeumen({ db: u.db, ablage: u.ablage, jetzt: new Date(Date.now() + 31 * TAG) });

    expect(await papierkorb(cookie)).toEqual([]);
    expect((await u.anfrage(`/api/papierkorb/session/${session}/wiederherstellen`, { cookie, body: {} })).status).toBe(404);
  });
});
