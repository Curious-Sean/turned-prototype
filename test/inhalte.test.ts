import { afterEach, describe, expect, test } from "vitest";
import { dokumentSchema, inhaltEintragSchema, karteikarteListeSchema, lernzielListeSchema, sessionSchema } from "../src/shared/schemas";
import { pngBauen } from "./png";
import { hochladen, personAnmelden, skizzeFormular, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 36: Inhalte nach Art. Jede Art liefert ihre Einträge mit Titel und Text, der Browser sucht darin
// (01-architektur.md, "Drei Arten von Suche", Zeile "In Inhalte"; 04-oberflaeche.md, Zeile "Inhalte").

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

async function eintraege(umgebung: Umgebung, cookie: string, art: string) {
  const antwort = await umgebung.anfrage(`/api/inhalte/${art}`, { cookie });
  expect(antwort.status).toBe(200);
  return inhaltEintragSchema.array().parse(await antwort.json());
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

async function lernzieleAnlegen(umgebung: Umgebung, cookie: string, themaId: string) {
  const antwort = await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, {
    cookie,
    body: {
      lernziele: [
        { wortlaut: "die Ursachen der Herzinsuffizienz nennen", denkstufe: "remember", erkennbarAn: "nennt drei Ursachen" },
        { wortlaut: "erklären, warum ACE-Hemmer helfen", denkstufe: "understand", erkennbarAn: "" },
      ],
    },
  });
  return lernzielListeSchema.parse(await antwort.json());
}

describe("Inhalte nach Art", () => {
  test("Notizen: Titel und Text als Markdown, ohne Thema", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const { id } = (await (await u.anfrage("/api/notizen", { cookie, body: {} })).json()) as { id: string };
    await u.anfrage(`/api/notizen/${id}`, {
      cookie,
      methode: "PATCH",
      body: { titel: "Herzzyklus", inhalt: [absatz("a", "Systole vor Diastole")] },
    });

    expect(await eintraege(u, cookie, "notizen")).toEqual([
      { id, titel: "Herzzyklus", text: "Systole vor Diastole", ort: "", themaId: null, sessionId: null },
    ]);
  });

  test("Skizzen: nur die unter Skizzen, mit den Texten der Zeichnung als Text", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const szene = {
      elements: [
        { id: "r1", type: "rectangle", x: 0, y: 0, width: 10, height: 10 },
        { id: "t1", type: "text", text: "Vorlast", x: 0, y: 0 },
        { id: "t2", type: "text", text: "Nachlast", x: 0, y: 20 },
      ],
      files: {},
    };
    const angelegt = await u.anfrage("/api/skizzen", { cookie, body: skizzeFormular(szene, pngBauen(4, 4), "Herz", { unterSkizzen: true }) });
    const { id } = (await angelegt.json()) as { id: string };
    await u.anfrage("/api/skizzen", { cookie, body: skizzeFormular(szene, pngBauen(4, 4), "nur als Antwort") });

    expect(await eintraege(u, cookie, "skizzen")).toEqual([
      { id, titel: "Herz", text: "Vorlast\nNachlast", ort: "", themaId: null, sessionId: null },
    ]);
  });

  test("Lernziele: Wortlaut als Titel, woran erkennbar als Text, mit Thema", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const themaId = await themaAnlegen(u, cookie, "Herzinsuffizienz");
    const [l1, l2] = await lernzieleAnlegen(u, cookie, themaId);

    expect(await eintraege(u, cookie, "lernziele")).toEqual([
      {
        id: l1?.id,
        titel: "die Ursachen der Herzinsuffizienz nennen",
        text: "nennt drei Ursachen",
        ort: "Herzinsuffizienz",
        themaId,
        sessionId: null,
        lernziel: { kurznummer: "L1", denkstufe: "remember", stand: "open", mitschriften: [] },
      },
      {
        id: l2?.id,
        titel: "erklären, warum ACE-Hemmer helfen",
        text: "",
        ort: "Herzinsuffizienz",
        themaId,
        sessionId: null,
        lernziel: { kurznummer: "L2", denkstufe: "understand", stand: "open", mitschriften: [] },
      },
    ]);
  });

  test("Lernziele: die Mitschriften der Sessions, in denen das Lernziel Ziel war (Reiter wie im Mockup)", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const themaId = await themaAnlegen(u, cookie, "Herzinsuffizienz");
    const [l1, l2] = await lernzieleAnlegen(u, cookie, themaId);
    if (!l1 || !l2) throw new Error("Testdaten: Lernziele fehlen");
    const sessionMit = async (lernzielIds: string[], markdown: string | null) => {
      const s = sessionSchema.parse(await (await u?.anfrage("/api/sessions", { cookie, body: { themaId, lernzielIds } }))?.json());
      if (markdown !== null) {
        const geaendert = await u?.anfrage(`/api/sessions/${s.id}/mitschrift`, { cookie, methode: "PATCH", body: { markdown } });
        expect(geaendert?.status).toBe(200);
      }
      return s;
    };
    const erste = await sessionMit([l1.id], "## Fähigkeiten\n### Ursachen nennen\nIschämie, Hypertonie");
    // Ohne Mitschrift zählt die Session nicht: Das Lernziel steht in keiner Mitschrift.
    await sessionMit([l2.id], null);
    const zweite = await sessionMit([l1.id, l2.id], "## Fakten\nACE-Hemmer senken die Nachlast");

    const [z1, z2] = await eintraege(u, cookie, "lernziele");

    expect(z1?.lernziel?.mitschriften).toEqual([
      { sessionId: erste.id, name: erste.name },
      { sessionId: zweite.id, name: zweite.name },
    ]);
    expect(z2?.lernziel?.mitschriften).toEqual([{ sessionId: zweite.id, name: zweite.name }]);
  });

  test("Karten: Frage als Titel, Antwort als Text, mit Thema", async () => {
    u = await umgebungErstellen(["karteikarten-schreiben.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const themaId = await themaAnlegen(u, cookie, "Herzinsuffizienz");
    const ziele = await lernzieleAnlegen(u, cookie, themaId);
    const geschrieben = await u.anfrage(`/api/themen/${themaId}/karten`, { cookie, body: { lernzielIds: ziele.map((l) => l.id) } });
    const karten = karteikarteListeSchema.parse(await geschrieben.json());

    expect(await eintraege(u, cookie, "karten")).toEqual(
      karten.map((k) => ({
        id: k.id,
        titel: k.frage,
        text: k.antwort,
        ort: "Herzinsuffizienz",
        themaId,
        sessionId: null,
        // Ticket 152: Stand und Fälligkeit für die Tabelle, dazu alles, was "Abfragen" für den Durchgang braucht.
        karte: {
          id: k.id,
          lernzielId: k.lernzielId,
          themaId,
          thema: "Herzinsuffizienz",
          kurznummer: k.kurznummer,
          frage: k.frage,
          antwort: k.antwort,
          stand: "open",
          prioritaet: "normal",
          unklar: false,
          gesperrt: true,
          booster: false,
          faellig: k.faellig,
        },
      })),
    );
    expect(karten.length).toBe(2);
  });

  test("Mitschriften: Name der Session als Titel, die Blöcke als Text, mit Session", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const gestartet = await u.anfrage("/api/sessions", { cookie, body: { themaId: null, schwerpunkt: "Nachlast" } });
    const session = sessionSchema.parse(await gestartet.json());
    const geaendert = await u.anfrage(`/api/sessions/${session.id}/mitschrift`, {
      cookie,
      methode: "PATCH",
      body: { markdown: "## Konzepte\n### Nachlast\nDruck, gegen den das Herz pumpt\n## Fakten\nACE-Hemmer senken sie" },
    });
    expect(geaendert.status).toBe(200);

    const [eintrag, ...rest] = await eintraege(u, cookie, "mitschriften");

    expect(rest).toEqual([]);
    expect(eintrag).toMatchObject({ titel: session.name, ort: "", themaId: null, sessionId: session.id });
    expect(eintrag?.text).toBe("### Nachlast\n\nDruck, gegen den das Herz pumpt\n\nACE-Hemmer senken sie");
  });

  test("Mitschriften: Status, Datum, Zahl der Lernziele und die Überschriften der Konzepte (Karte wie im Mockup)", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const themaId = await themaAnlegen(u, cookie, "Herzinsuffizienz");
    const ziele = await lernzieleAnlegen(u, cookie, themaId);
    const gestartet = await u.anfrage("/api/sessions", { cookie, body: { themaId, lernzielIds: ziele.map((l) => l.id) } });
    const session = sessionSchema.parse(await gestartet.json());
    const geaendert = await u.anfrage(`/api/sessions/${session.id}/mitschrift`, {
      cookie,
      methode: "PATCH",
      body: {
        markdown:
          "## Konzepte\n### Nachlast\n- Druck, gegen den das Herz pumpt\n- steigt bei Hypertonie\n### Vorlast\nFüllung am Ende der Diastole\n## Fakten\n### kein Konzept\n- ACE-Hemmer senken sie",
      },
    });
    expect(geaendert.status).toBe(200);

    const [eintrag] = await eintraege(u, cookie, "mitschriften");

    expect(eintrag?.mitschrift).toMatchObject({ status: "laeuft", lernziele: 2, konzepte: ["Nachlast", "Vorlast"] });
    // Angelegt während dieses Tests.
    expect(eintrag?.mitschrift?.datum.slice(0, 10)).toBe(new Date().toISOString().slice(0, 10));
  });

  test("Quellen: alle Dokumente, auch die unter Nicht zugeordnet, Dateiname als Titel, Seiten als Text (Ticket 157)", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const themaId = await themaAnlegen(u, cookie, "Kardiologie");
    const hoch = async (zu: string | null, name: string, daten: string) =>
      dokumentSchema.parse(await (await hochladen(u as Umgebung, cookie, zu, { name, daten })).json());
    const imThema = await hoch(themaId, "ekg.txt", "Das EKG misst die elektrische Aktivität des Herzens.");
    const ohneOrt = await hoch(null, "niere.txt", "Die Henle-Schleife konzentriert den Harn.");
    const inSession = await hoch(null, "lunge.txt", "Die Alveolen tauschen Gase aus.");
    const session = sessionSchema.parse(
      await (await u.anfrage("/api/sessions", { cookie, body: { themaId: null, schwerpunkt: "Atmung", dokumentIds: [inSession.id] } })).json(),
    );

    const liste = await eintraege(u, cookie, "quellen");

    // Neueste zuerst. Ort ist das Thema, bei einem Dokument einer Session ohne Thema deren Name, sonst leer.
    expect(liste.map((e) => [e.id, e.titel, e.ort, e.themaId, e.sessionId])).toEqual([
      [inSession.id, "lunge.txt", session.name, null, session.id],
      [ohneOrt.id, "niere.txt", "", null, null],
      [imThema.id, "ekg.txt", "Kardiologie", themaId, null],
    ]);
    expect(liste[1]?.text).toContain("Henle-Schleife konzentriert");
    expect(liste[2]?.quelle?.art).toBe("text");
    // Hochgeladen während dieses Tests.
    expect(liste[2]?.quelle?.hochgeladen.slice(0, 10)).toBe(new Date().toISOString().slice(0, 10));
  });

  test("Sessions: alle Sessions mit Name, Schwerpunkt als Text, Thema, Status und Datum, neueste zuerst (Ticket 157)", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const themaId = await themaAnlegen(u, cookie, "Kardiologie");
    const starten = async (body: object) =>
      sessionSchema.parse(await (await (u as Umgebung).anfrage("/api/sessions", { cookie, body })).json());
    const [ziel] = await lernzieleAnlegen(u, cookie, themaId);
    const alt = await starten({ themaId, schwerpunkt: "EKG lesen", lernzielIds: [ziel?.id] });
    const neu = await starten({ themaId: null, schwerpunkt: "Nachlast" });
    await u.alsVerwaltung(`UPDATE session SET status = 'abgeschlossen' WHERE id = '${alt.id}'`);

    const liste = await eintraege(u, cookie, "sessions");

    expect(liste.map(({ session, ...e }) => ({ ...e, status: session?.status }))).toEqual([
      { id: neu.id, titel: neu.name, text: "Nachlast", ort: "", themaId: null, sessionId: neu.id, ordnerId: null, status: "laeuft" },
      { id: alt.id, titel: alt.name, text: "EKG lesen", ort: "Kardiologie", themaId, sessionId: alt.id, ordnerId: null, status: "abgeschlossen" },
    ]);
    // Angelegt während dieses Tests.
    expect(liste[0]?.session?.datum.slice(0, 10)).toBe(new Date().toISOString().slice(0, 10));
  });

  test("fremde Einträge fehlen, eine unbekannte Art gibt 404", async () => {
    u = await umgebungErstellen();
    const eva = await personAnmelden(u, "eva");
    const tim = await personAnmelden(u, "tim");
    await u.anfrage("/api/notizen", { cookie: eva, body: {} });
    await lernzieleAnlegen(u, eva, await themaAnlegen(u, eva));
    await hochladen(u, eva, null, { name: "niere.txt", daten: "Die Henle-Schleife konzentriert den Harn." });
    await u.anfrage("/api/sessions", { cookie: eva, body: { themaId: null, schwerpunkt: "Niere" } });

    expect(await eintraege(u, tim, "notizen")).toEqual([]);
    expect(await eintraege(u, tim, "quellen")).toEqual([]);
    expect(await eintraege(u, tim, "sessions")).toEqual([]);
    expect(await eintraege(u, tim, "lernziele")).toEqual([]);
    expect((await u.anfrage("/api/inhalte/fehler", { cookie: tim })).status).toBe(404);
  });
});
