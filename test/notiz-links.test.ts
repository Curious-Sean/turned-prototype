import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { alsPerson } from "../src/server/db/client";
import { notiz as notizTabelle } from "../src/server/db/schema";
import { dokumentSchema, lernzielListeSchema, linkZieleSchema, markierungSchema, notizSchema, sessionSchema, verlinktVonNachZielSchema, verlinktVonSchema } from "../src/shared/schemas";
import { pdfBauen } from "./pdf";
import { hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 100, Regel "Links" in 02-datenmodell.md: Die Person setzt Links zwischen ihren eigenen Notizen, auch auf eine
// Überschrift darin. Jedes Ziel zeigt "Verlinkt von" mit allen Notizen, die darauf zeigen. Die Tabelle `link` folgt bei
// jedem Speichern dem Inhalt.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

async function notizMit(cookie: string, titel: string, inhalt: unknown[] = []) {
  const { id } = notizSchema.parse(await (await u.anfrage("/api/notizen", { cookie, body: {} })).json());
  await speichern(cookie, id, { titel, inhalt });
  return id;
}

async function speichern(cookie: string, id: string, body: Record<string, unknown>) {
  const antwort = await u.anfrage(`/api/notizen/${id}`, { cookie, methode: "PATCH", body });
  expect(antwort.status).toBe(200);
}

async function verlinktVon(cookie: string, id: string) {
  const antwort = await u.anfrage(`/api/notizen/${id}/verlinkt-von`, { cookie });
  expect(antwort.status).toBe(200);
  return verlinktVonSchema.parse(await antwort.json());
}

describe("Verlinkt von", () => {
  test("nennt jede Notiz, die auf das Ziel oder eine Überschrift darin zeigt, mit Titel; nach Entfernen des Links nicht mehr", async () => {
    const cookie = await personAnmelden(u, "mara");
    const ziel = await notizMit(cookie, "Herzzyklus", [ueberschrift("h1", "Systole")]);
    const plan = await notizMit(cookie, "Lernplan", [absatzMitLink("a", ziel)]);
    const fragen = await notizMit(cookie, "Fragen", [absatzMitLink("a", ziel, "h1"), absatzMitLink("b", ziel)]);

    expect(await verlinktVon(cookie, ziel)).toEqual([
      { id: fragen, titel: "Fragen" },
      { id: plan, titel: "Lernplan" },
    ]);

    await speichern(cookie, plan, { inhalt: [absatz("a", "ohne Link")] });

    expect(await verlinktVon(cookie, ziel)).toEqual([{ id: fragen, titel: "Fragen" }]);
  });

  test("ein Link auf die Notiz selbst steht nicht darunter; eine andere Person sieht nichts", async () => {
    const mara = await personAnmelden(u, "lena");
    const tom = await personAnmelden(u, "tom");
    const ziel = await notizMit(mara, "Herz");
    await speichern(mara, ziel, { inhalt: [ueberschrift("h1", "Oben"), absatzMitLink("a", ziel, "h1")] });
    await notizMit(mara, "Plan", [absatzMitLink("a", ziel)]);
    // Ein Link auf eine fremde Notiz bleibt im Text, zählt aber nirgends.
    await notizMit(tom, "Fremd", [absatzMitLink("a", ziel)]);

    expect((await verlinktVon(mara, ziel)).map((n) => n.titel)).toEqual(["Plan"]);
    expect(await verlinktVon(tom, ziel)).toEqual([]);
  });
});

/** Das Markdown der Notiz, das Suche und Turny bekommen, gelesen als die Person. */
async function fuerTurny(cookie: string, id: string) {
  const sitzung = await u.auth.api.getSession({ headers: new Headers({ cookie }) });
  const [zeile] = await alsPerson(u.db, sitzung?.user.id ?? "", (tx) =>
    tx.select({ markdown: notizTabelle.markdown }).from(notizTabelle).where(eq(notizTabelle.id, id)),
  );
  return zeile?.markdown;
}

describe("Link im Markdown für Turny", () => {
  test("steht als [[Titel]] und [[Titel#Überschrift]]; Zeichen, die in Obsidian einen Link teilen, werden Leerzeichen", async () => {
    const cookie = await personAnmelden(u, "nico");
    const ziel = await notizMit(cookie, "Herz [Grundlagen]", [ueberschrift("h1", "Systole | Diastole")]);
    const quelle = await notizMit(cookie, "Plan", [absatzMitLink("a", ziel), absatzMitLink("b", ziel, "h1")]);

    expect(await fuerTurny(cookie, quelle)).toBe("Siehe [[Herz Grundlagen]]\n\nSiehe [[Herz Grundlagen#Systole Diastole]]");
  });

  test("Umbenennen von Ziel und Überschrift bricht keinen Link: Markdown und Verlinkt von folgen dem neuen Namen", async () => {
    const cookie = await personAnmelden(u, "olga");
    const ziel = await notizMit(cookie, "Herz", [ueberschrift("h1", "Systole"), absatzMitLink("s", "", "h1")]);
    // Die Notiz zeigt auch auf ihre eigene Überschrift; ihr eigenes Markdown folgt dem neuen Titel ebenso.
    await speichern(cookie, ziel, { inhalt: [ueberschrift("h1", "Systole"), absatzMitLink("s", ziel, "h1")] });
    const quelle = await notizMit(cookie, "Plan", [absatzMitLink("a", ziel, "h1")]);

    await speichern(cookie, ziel, { titel: "Herzzyklus" });
    await speichern(cookie, ziel, { inhalt: [ueberschrift("h1", "Austreibung"), absatzMitLink("s", ziel, "h1")] });
    await speichern(cookie, quelle, { titel: "Lernplan" });

    expect(await fuerTurny(cookie, quelle)).toBe("Siehe [[Herzzyklus#Austreibung]]");
    expect(await fuerTurny(cookie, ziel)).toBe("## Austreibung\n\nSiehe [[Herzzyklus#Austreibung]]");
    expect(await verlinktVon(cookie, ziel)).toEqual([{ id: quelle, titel: "Lernplan" }]);
  });

  test("ein Link auf eine fremde Notiz fehlt im Markdown, der Text drumherum bleibt", async () => {
    const mara = await personAnmelden(u, "ida");
    const tom = await personAnmelden(u, "jan");
    const fremd = await notizMit(tom, "Geheim");
    const quelle = await notizMit(mara, "Plan", [absatzMitLink("a", fremd)]);

    expect(await fuerTurny(mara, quelle)).toBe("Siehe ");
  });
});

function absatz(id: string, text: string) {
  return { id, type: "paragraph", props: {}, content: [{ type: "text", text, styles: {} }], children: [] };
}

function ueberschrift(id: string, text: string, ebene = 2) {
  return { id, type: "heading", props: { level: ebene }, content: [{ type: "text", text, styles: {} }], children: [] };
}

function absatzMitLink(id: string, notizId: string, ueberschriftId = "") {
  return {
    id,
    type: "paragraph",
    props: {},
    content: [
      { type: "text", text: "Siehe ", styles: {} },
      { type: "notizLink", props: { notizId, ueberschriftId } },
    ],
    children: [],
  };
}

// Ticket 101: Links auf ein Lernziel, eine Mitschrift, eine Seite eines PDFs und eine einzelne Markierung. Im Inhalt
// ist ein solcher Link Inline-Inhalt der Art `zielLink` mit Art, ID des Ziels und, bei einer Dokumentseite, der Seite.

const SKRIPT = { name: "skript.pdf", daten: pdfBauen([{ zeilen: ["Herz"] }, { zeilen: ["Niere"] }, { zeilen: ["Lunge"] }]) };

/** Thema mit Lernziel, PDF, Markierung auf Seite 2 und einer Session mit Mitschrift. */
async function zieleAnlegen(cookie: string) {
  const themaId = await themaAnlegen(u, cookie, "Kardiologie");
  const [lernziel] = lernzielListeSchema.parse(
    await (
      await u.anfrage(`/api/themen/${themaId}/lernziele`, {
        cookie,
        body: { lernziele: [{ wortlaut: "den Herzzyklus beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] }] },
      })
    ).json(),
  );
  const dokumentId = dokumentSchema.parse(await (await hochladen(u, cookie, themaId, SKRIPT)).json()).id;
  const markierung = await u.anfrage(`/api/dokumente/${dokumentId}/markierungen`, {
    cookie,
    body: { seite: 2, rechtecke: [{ left: 72, top: 90, width: 40, height: 12 }], text: "Niere", notiz: "", farbe: "gruen" },
  });
  const session = sessionSchema.parse(
    await (await u.anfrage("/api/sessions", { cookie, body: { themaId, dokumentIds: [dokumentId], lernzielIds: [lernziel?.id] } })).json(),
  );
  const mitschrift = await u.anfrage(`/api/sessions/${session.id}/mitschrift`, {
    cookie,
    methode: "PATCH",
    body: { markdown: "## Fähigkeiten\n\nden Zyklus zeichnen" },
  });
  expect(mitschrift.status).toBe(200);
  // Die ID der Mitschrift kennt die Oberfläche aus der Liste nach "[[".
  const ziele = linkZieleSchema.parse(await (await u.anfrage("/api/links/ziele", { cookie })).json());
  const mitschriftId = ziele.mitschriften.find((m) => m.sessionId === session.id)?.id ?? "";
  return {
    themaId,
    lernzielId: lernziel?.id ?? "",
    dokumentId,
    markierungId: markierungSchema.parse(await markierung.json()).id,
    sessionId: session.id,
    sessionName: session.name,
    mitschriftId,
  };
}

function absatzMitZiel(id: string, art: string, zielId: string, seite = 0) {
  return {
    id,
    type: "paragraph",
    props: {},
    content: [
      { type: "text", text: "Siehe ", styles: {} },
      { type: "zielLink", props: { art, zielId, seite } },
    ],
    children: [],
  };
}

async function verlinktNachZiel(cookie: string, pfad: string) {
  const antwort = await u.anfrage(pfad, { cookie });
  expect(antwort.status).toBe(200);
  return verlinktVonNachZielSchema.parse(await antwort.json());
}

describe("Verlinkt von bei Lernziel, Mitschrift und Dokumentseite", () => {
  test("nennt die Notizen, die auf das Ziel zeigen; eine Markierung zählt bei ihrer Seite", async () => {
    const cookie = await personAnmelden(u, "paula");
    const z = await zieleAnlegen(cookie);
    const plan = await notizMit(cookie, "Lernplan", [
      absatzMitZiel("a", "lernziel", z.lernzielId),
      absatzMitZiel("b", "mitschrift", z.mitschriftId),
      absatzMitZiel("c", "dokumentseite", z.dokumentId, 3),
    ]);
    const fragen = await notizMit(cookie, "Fragen", [absatzMitZiel("a", "markierung", z.markierungId)]);

    expect(await verlinktNachZiel(cookie, `/api/themen/${z.themaId}/verlinkt-von`)).toEqual({ [z.lernzielId]: [{ id: plan, titel: "Lernplan" }] });
    expect(await verlinktVonMitschrift(cookie, z.sessionId)).toEqual([{ id: plan, titel: "Lernplan" }]);
    expect(await verlinktNachZiel(cookie, `/api/dokumente/${z.dokumentId}/verlinkt-von`)).toEqual({
      "2": [{ id: fragen, titel: "Fragen" }],
      "3": [{ id: plan, titel: "Lernplan" }],
    });

    await speichern(cookie, plan, { inhalt: [absatz("a", "ohne Link")] });

    expect(await verlinktNachZiel(cookie, `/api/themen/${z.themaId}/verlinkt-von`)).toEqual({});
    expect(await verlinktVonMitschrift(cookie, z.sessionId)).toEqual([]);
  });

  test("ein Link auf ein fremdes Ziel oder eine Seite, die es im PDF nicht gibt, zählt nirgends", async () => {
    const mara = await personAnmelden(u, "quirin");
    const tom = await personAnmelden(u, "rosa");
    const z = await zieleAnlegen(mara);
    await notizMit(mara, "Zu weit", [absatzMitZiel("a", "dokumentseite", z.dokumentId, 4)]);
    await notizMit(tom, "Fremd", [absatzMitZiel("a", "lernziel", z.lernzielId), absatzMitZiel("b", "markierung", z.markierungId)]);

    expect(await verlinktNachZiel(mara, `/api/themen/${z.themaId}/verlinkt-von`)).toEqual({});
    expect(await verlinktNachZiel(mara, `/api/dokumente/${z.dokumentId}/verlinkt-von`)).toEqual({});
  });
});

async function verlinktVonMitschrift(cookie: string, sessionId: string) {
  const antwort = await u.anfrage(`/api/sessions/${sessionId}/mitschrift/verlinkt-von`, { cookie });
  expect(antwort.status).toBe(200);
  return verlinktVonSchema.parse(await antwort.json());
}

describe("Link auf Lernziel, Mitschrift, Dokumentseite und Markierung im Markdown für Turny", () => {
  test("steht als [[lernziel:…]], [[mitschrift:…]], [[Datei.pdf#page=3]] und [[Datei.pdf#page=2|markierter Text]]", async () => {
    const cookie = await personAnmelden(u, "sven");
    const z = await zieleAnlegen(cookie);
    const quelle = await notizMit(cookie, "Plan", [
      absatzMitZiel("a", "lernziel", z.lernzielId),
      absatzMitZiel("b", "mitschrift", z.mitschriftId),
      absatzMitZiel("c", "dokumentseite", z.dokumentId, 3),
      absatzMitZiel("d", "markierung", z.markierungId),
    ]);

    expect(await fuerTurny(cookie, quelle)).toBe(
      [
        "Siehe [[lernziel:den Herzzyklus beschreiben]]",
        `Siehe [[mitschrift:${z.sessionName}]]`,
        "Siehe [[skript.pdf#page=3]]",
        "Siehe [[skript.pdf#page=2|Niere]]",
      ].join("\n\n"),
    );
  });
});

// Ticket 106: Eingebettet ist ein eigener Block, der nur das Ziel nennt: `notizEinbettung` mit der ID der Notiz und,
// bei einem Abschnitt, der Block-ID seiner Überschrift, `seitenEinbettung` mit der ID des PDFs und der Seite, gezählt
// wie im Viewer. Wie in Obsidian zählt eine Einbettung als Verweis auf ihr Ziel.

describe("Einbettung im Markdown für Turny und in Verlinkt von", () => {
  test("steht als ![[Titel]], ![[Titel#Überschrift]] und ![[Datei.pdf#page=3]]; das Ziel nennt die einbettende Notiz", async () => {
    const cookie = await personAnmelden(u, "paul");
    const z = await zieleAnlegen(cookie);
    const ziel = await notizMit(cookie, "Herz", [ueberschrift("h1", "Systole")]);
    const quelle = await notizMit(cookie, "Plan", [
      { id: "a", type: "notizEinbettung", props: { notizId: ziel, ueberschriftId: "" }, children: [] },
      { id: "b", type: "notizEinbettung", props: { notizId: ziel, ueberschriftId: "h1" }, children: [] },
      { id: "c", type: "seitenEinbettung", props: { dokumentId: z.dokumentId, seite: 3 }, children: [] },
    ]);

    expect(await fuerTurny(cookie, quelle)).toBe("![[Herz]]\n\n![[Herz#Systole]]\n\n![[skript.pdf#page=3]]");
    expect(await verlinktVon(cookie, ziel)).toEqual([{ id: quelle, titel: "Plan" }]);
    expect(await verlinktNachZiel(cookie, `/api/dokumente/${z.dokumentId}/verlinkt-von`)).toEqual({ "3": [{ id: quelle, titel: "Plan" }] });
  });
});

// Ticket 197, Regel "Papierkorb" in 02-datenmodell.md: Liegt ein Dokument im Papierkorb, zeigen Links auf eine seiner
// Seiten oder Markierungen "Im Papierkorb" mit "Wiederherstellen". Die Liste nach "[[" bietet es nicht mehr an, nennt
// es aber unter `papierkorb`, damit ein Link darauf seinen Text behält.

async function linkZiele(cookie: string) {
  return linkZieleSchema.parse(await (await u.anfrage("/api/links/ziele", { cookie })).json());
}

/** Ein PDF unter "Nicht zugeordnet" mit einer Markierung auf Seite 2. Dokumente eines Themas kommen erst mit Ticket 190 in den Papierkorb. */
async function loseMitMarkierung(cookie: string) {
  const dokumentId = dokumentSchema.parse(await (await hochladen(u, cookie, null, SKRIPT)).json()).id;
  const markierung = await u.anfrage(`/api/dokumente/${dokumentId}/markierungen`, {
    cookie,
    body: { seite: 2, rechtecke: [{ left: 72, top: 90, width: 40, height: 12 }], text: "Niere", notiz: "", farbe: "gruen" },
  });
  return { dokumentId, markierungId: markierungSchema.parse(await markierung.json()).id };
}

describe("Links auf ein Dokument im Papierkorb", () => {
  test("die Ziele nennen PDF und Markierungen im Papierkorb getrennt; wiederhergestellt stehen sie wieder unter den Zielen", async () => {
    const cookie = await personAnmelden(u, "tilda");
    const z = await loseMitMarkierung(cookie);
    const vorher = await linkZiele(cookie);

    expect((await u.anfrage(`/api/dokumente/${z.dokumentId}`, { cookie, methode: "DELETE" })).status).toBe(204);

    const geloescht = await linkZiele(cookie);
    expect(geloescht.dokumente).toEqual([]);
    expect(geloescht.markierungen).toEqual([]);
    expect(geloescht.papierkorb).toEqual({ dokumente: vorher.dokumente, markierungen: vorher.markierungen, mitschriften: [], diagramme: [] });

    expect((await u.anfrage(`/api/papierkorb/dokument/${z.dokumentId}/wiederherstellen`, { cookie, body: {} })).status).toBe(204);

    expect(await linkZiele(cookie)).toEqual(vorher);
  });

  test("Speichern einer Notiz behält Links auf Seite und Markierung im Papierkorb; wiederhergestellt nennt die Seite die Notiz", async () => {
    const cookie = await personAnmelden(u, "ulla");
    const z = await loseMitMarkierung(cookie);
    const plan = await notizMit(cookie, "Lernplan", [absatzMitZiel("a", "dokumentseite", z.dokumentId, 3)]);
    expect((await u.anfrage(`/api/dokumente/${z.dokumentId}`, { cookie, methode: "DELETE" })).status).toBe(204);

    await speichern(cookie, plan, { inhalt: [absatzMitZiel("a", "dokumentseite", z.dokumentId, 3), absatzMitZiel("b", "markierung", z.markierungId)] });
    expect((await u.anfrage(`/api/papierkorb/dokument/${z.dokumentId}/wiederherstellen`, { cookie, body: {} })).status).toBe(204);

    expect(await verlinktNachZiel(cookie, `/api/dokumente/${z.dokumentId}/verlinkt-von`)).toEqual({
      "2": [{ id: plan, titel: "Lernplan" }],
      "3": [{ id: plan, titel: "Lernplan" }],
    });
  });

  test("Turny sieht im Markdown der Notiz keinen Link auf ein Dokument im Papierkorb, wiederhergestellt wieder", async () => {
    const cookie = await personAnmelden(u, "vera");
    const z = await loseMitMarkierung(cookie);
    const plan = await notizMit(cookie, "Lernplan", [absatzMitZiel("a", "dokumentseite", z.dokumentId, 3), absatzMitZiel("b", "markierung", z.markierungId)]);

    expect((await u.anfrage(`/api/dokumente/${z.dokumentId}`, { cookie, methode: "DELETE" })).status).toBe(204);
    expect(await fuerTurny(cookie, plan)).toBe("Siehe \n\nSiehe ");

    expect((await u.anfrage(`/api/papierkorb/dokument/${z.dokumentId}/wiederherstellen`, { cookie, body: {} })).status).toBe(204);
    expect(await fuerTurny(cookie, plan)).toBe("Siehe [[skript.pdf#page=3]]\n\nSiehe [[skript.pdf#page=2|Niere]]");
  });
});

// Ticket 199: ebenso, wenn das Dokument mit seinem Ordner, Thema oder seiner Session in den Papierkorb geht und mit
// ihnen zurückkommt.
describe("Turny und ein Dokument, das mit seinem Ordner in den Papierkorb geht", () => {
  test("das Markdown der verlinkenden Notiz nennt das Dokument nicht mehr, nach dem Wiederherstellen des Ordners wieder", async () => {
    const cookie = await personAnmelden(u, "wilma");
    const z = await loseMitMarkierung(cookie);
    const ordner = ((await (await u.anfrage("/api/ordner", { cookie, body: { name: "Niere", oberordnerId: null } })).json()) as { id: string }).id;
    await u.anfrage(`/api/dokumente/${z.dokumentId}`, { cookie, methode: "PATCH", body: { ordnerId: ordner } });
    const plan = await notizMit(cookie, "Lernplan", [absatzMitZiel("a", "dokumentseite", z.dokumentId, 3), absatzMitZiel("b", "markierung", z.markierungId)]);

    expect((await u.anfrage(`/api/ordner/${ordner}`, { cookie, methode: "DELETE" })).status).toBe(204);
    expect(await fuerTurny(cookie, plan)).toBe("Siehe \n\nSiehe ");

    expect((await u.anfrage(`/api/papierkorb/ordner/${ordner}/wiederherstellen`, { cookie, body: {} })).status).toBe(204);
    expect(await fuerTurny(cookie, plan)).toBe("Siehe [[skript.pdf#page=3]]\n\nSiehe [[skript.pdf#page=2|Niere]]");
  });
});

// Ticket 220: Wie eine Notiz bettet die Person eine Mitschrift ein, ganz oder einen Abschnitt ab einer Überschrift,
// und ein gespeichertes Diagramm. Der Block nennt nur das Ziel: `mitschriftEinbettung` mit der ID der Mitschrift und,
// bei einem Abschnitt, der Block-ID seiner Überschrift, `diagrammEinbettung` mit der ID des Diagramms.

async function diagrammMit(cookie: string, titel: string) {
  const neu = (await (await u.anfrage("/api/diagramme", { cookie, body: {} })).json()) as { id: string };
  expect((await u.anfrage(`/api/diagramme/${neu.id}`, { cookie, methode: "PATCH", body: { titel } })).status).toBe(200);
  return neu.id;
}

describe("Eingebettete Mitschrift und eingebettetes Diagramm", () => {
  test("Mitschrift und Diagramm nennen die Notiz in Verlinkt von; Turny liest ![[mitschrift:Session]], den Abschnitt und ![[diagramm:Titel]]", async () => {
    const cookie = await personAnmelden(u, "xenia220");
    const z = await zieleAnlegen(cookie);
    const diagrammId = await diagrammMit(cookie, "Herzzyklus");
    const mitschrift = (await (await u.anfrage(`/api/sessions/${z.sessionId}/mitschrift`, { cookie })).json()) as {
      inhalt: { id: string; type: string; props: Record<string, unknown> }[];
    };
    const faehigkeiten = mitschrift.inhalt.find((b) => b.type === "mitschriftAbschnitt" && b.props.abschnitt === "faehigkeiten")?.id ?? "";
    const quelle = await notizMit(cookie, "Zusammenfassung", [
      { id: "a", type: "mitschriftEinbettung", props: { mitschriftId: z.mitschriftId, ueberschriftId: "" }, children: [] },
      { id: "b", type: "mitschriftEinbettung", props: { mitschriftId: z.mitschriftId, ueberschriftId: faehigkeiten }, children: [] },
      { id: "c", type: "diagrammEinbettung", props: { diagrammId }, children: [] },
    ]);

    expect(await fuerTurny(cookie, quelle)).toBe(
      [`![[mitschrift:${z.sessionName}]]`, `![[mitschrift:${z.sessionName}#Fähigkeiten]]`, "![[diagramm:Herzzyklus]]"].join("\n\n"),
    );
    expect(await verlinktVonPfad(cookie, `/api/sessions/${z.sessionId}/mitschrift/verlinkt-von`)).toEqual([{ id: quelle, titel: "Zusammenfassung" }]);
    expect(await verlinktVonPfad(cookie, `/api/diagramme/${diagrammId}/verlinkt-von`)).toEqual([{ id: quelle, titel: "Zusammenfassung" }]);
  });
});

async function verlinktVonPfad(cookie: string, pfad: string) {
  const antwort = await u.anfrage(pfad, { cookie });
  expect(antwort.status).toBe(200);
  return verlinktVonSchema.parse(await antwort.json());
}
