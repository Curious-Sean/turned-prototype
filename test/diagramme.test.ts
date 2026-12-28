import { afterEach, describe, expect, test } from "vitest";
import { diagrammSchema, fehlerSchema, gespraechSchema, inhaltEintragSchema, papierkorbEintragSchema, sessionSchema } from "../src/shared/schemas";
import { personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 152: Diagramme unter Inhalte wie die Mockup-Seite "Visualisierungen", Titel "Diagramme". Ein Diagramm ist
// Mermaid-Code mit Titel. "Speichern" unter einer Antwort von Turny mit Diagramm legt es ab (Ticket 104), "Eigenes
// Diagramm" legt ein leeres an. Die Seite zeigt dazu die Diagramme in Mitschriften und die ungespeicherten aus dem Chat.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

const ABLAUF = "flowchart LR\n  A[Vorlast] --> B[Schlagvolumen]";
const ZWEITES = "flowchart TD\n  X --> Y";

/** Text als Zeichenkette in SQL. */
function literal(text: string): string {
  return `'${text.replaceAll("'", "''")}'`;
}

/** Lena bittet in einer Session ohne Thema um ein Diagramm, Turny antwortet mit dem Text. */
async function antwortMitDiagramm(text: string, bitte = "Visualisiere als Ablauf: wie die Vorlast wirkt", aufnahmen: string[] = []) {
  const umgebung = await umgebungErstellen(aufnahmen);
  const cookie = await personAnmelden(umgebung, "lena");
  const session = sessionSchema.parse(
    await (await umgebung.anfrage("/api/sessions", { cookie, body: { themaId: null, schwerpunkt: "Vorlast" } })).json(),
  );
  const nachrichtId = "00000000-0000-4000-8000-000000000152";
  await umgebung.alsVerwaltung(
    `INSERT INTO nachricht (person_id, rolle, text, session_id) SELECT person_id, 'person', ${literal(bitte)}, id FROM session WHERE id = '${session.id}'`,
  );
  await umgebung.alsVerwaltung(
    `INSERT INTO nachricht (id, person_id, rolle, text, session_id) SELECT '${nachrichtId}', person_id, 'turny', ${literal(text)}, id FROM session WHERE id = '${session.id}'`,
  );
  return { umgebung, cookie, session, nachrichtId };
}

function ausAntwort(umgebung: Umgebung, cookie: string, nachrichtId: string) {
  return umgebung.anfrage("/api/diagramme/aus-antwort", { cookie, body: { nachrichtId } });
}

async function inhalte(umgebung: Umgebung, cookie: string) {
  const antwort = await umgebung.anfrage("/api/inhalte/diagramme", { cookie });
  expect(antwort.status).toBe(200);
  return inhaltEintragSchema.array().parse(await antwort.json());
}

describe("Diagramme", () => {
  test("„Speichern“ unter einer Antwort legt jedes Diagramm darin ab, Titel aus der Bitte, ein zweites Mal findet sie wieder", async () => {
    const s = await antwortMitDiagramm(`So hängt es zusammen:\n\n\`\`\`mermaid\n${ABLAUF}\n\`\`\`\n\nUnd so:\n\n\`\`\`mermaid\n${ZWEITES}\n\`\`\``);
    u = s.umgebung;

    const antwort = await ausAntwort(u, s.cookie, s.nachrichtId);

    expect(antwort.status).toBe(201);
    const gespeichert = diagrammSchema.array().parse(await antwort.json());
    const herkunft = { sessionId: s.session.id, session: s.session.name, nachrichtId: s.nachrichtId };
    expect(gespeichert.map(({ titel, mermaid, herkunft }) => ({ titel, mermaid, herkunft }))).toEqual([
      { titel: "Ablauf: wie die Vorlast wirkt", mermaid: ABLAUF, herkunft },
      { titel: "Ablauf: wie die Vorlast wirkt (2)", mermaid: ZWEITES, herkunft },
    ]);
    const nochmal = await ausAntwort(u, s.cookie, s.nachrichtId);
    expect(nochmal.status).toBe(200);
    expect(diagrammSchema.array().parse(await nochmal.json())).toEqual(gespeichert);
  });

  test("ohne Bitte davor heisst das Diagramm „Diagramm aus dem Chat“, eine Antwort ohne Diagramm gibt 400", async () => {
    const s = await antwortMitDiagramm(`\`\`\`mermaid\n${ABLAUF}\n\`\`\``, "Und wie hängt das zusammen?");
    u = s.umgebung;

    const [d] = diagrammSchema.array().parse(await (await ausAntwort(u, s.cookie, s.nachrichtId)).json());

    expect(d?.titel).toBe("Diagramm aus dem Chat");
    await u.alsVerwaltung(`UPDATE nachricht SET text = 'Nur Text' WHERE id = '${s.nachrichtId}'`);
    await u.alsVerwaltung(`DELETE FROM diagramm`);
    expect((await ausAntwort(u, s.cookie, s.nachrichtId)).status).toBe(400);
  });

  test("„Eigenes Diagramm“ legt eines mit Vorlage an, Titel und Code lassen sich ändern", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");

    const angelegt = await u.anfrage("/api/diagramme", { cookie, body: {} });

    expect(angelegt.status).toBe(201);
    const { id, titel, mermaid, herkunft } = diagrammSchema.parse(await angelegt.json());
    expect({ titel, mermaid, herkunft }).toEqual({ titel: "", mermaid: "flowchart LR\n  A[Begriff] --> B[Begriff]", herkunft: null });
    const geaendert = await u.anfrage(`/api/diagramme/${id}`, { cookie, methode: "PATCH", body: { titel: "Frank-Starling", mermaid: ABLAUF } });
    expect(geaendert.status).toBe(200);
    const gelesen = diagrammSchema.parse(await (await u.anfrage(`/api/diagramme/${id}`, { cookie })).json());
    expect(gelesen).toMatchObject({ id, titel: "Frank-Starling", mermaid: ABLAUF, herkunft: null });
  });

  test("Inhalte, Diagramme: gespeicherte, die in Mitschriften und die ungespeicherten aus dem Chat, Text ist der Code", async () => {
    const s = await antwortMitDiagramm(`\`\`\`mermaid\n${ABLAUF}\n\`\`\``);
    u = s.umgebung;
    const eigenes = diagrammSchema.parse(await (await u.anfrage("/api/diagramme", { cookie: s.cookie, body: {} })).json());
    await u.anfrage(`/api/diagramme/${eigenes.id}`, { cookie: s.cookie, methode: "PATCH", body: { titel: "Eigenes" } });
    const geaendert = await u.anfrage(`/api/sessions/${s.session.id}/mitschrift`, {
      cookie: s.cookie,
      methode: "PATCH",
      body: { markdown: `## Konzepte\n### Vorlast\n\`\`\`mermaid\n${ZWEITES}\n\`\`\`` },
    });
    expect(geaendert.status).toBe(200);

    const vorher = await inhalte(u, s.cookie);

    expect(vorher.map((e) => ({ titel: e.titel, text: e.text, ort: e.ort, sessionId: e.sessionId, diagramm: e.diagramm }))).toEqual([
      {
        titel: "Eigenes",
        text: "flowchart LR\n  A[Begriff] --> B[Begriff]",
        ort: "",
        sessionId: null,
        diagramm: { quelltext: "flowchart LR\n  A[Begriff] --> B[Begriff]", herkunft: "eigen", gespeichert: true, inMitschrift: false, nachrichtId: null },
      },
      {
        titel: "Vorlast",
        text: ZWEITES,
        ort: s.session.name,
        sessionId: s.session.id,
        diagramm: { quelltext: ZWEITES, herkunft: "mitschrift", gespeichert: false, inMitschrift: true, nachrichtId: null },
      },
      {
        titel: "Ablauf: wie die Vorlast wirkt",
        text: ABLAUF,
        ort: s.session.name,
        sessionId: s.session.id,
        diagramm: { quelltext: ABLAUF, herkunft: "chat", gespeichert: false, inMitschrift: false, nachrichtId: s.nachrichtId },
      },
    ]);
    await ausAntwort(u, s.cookie, s.nachrichtId);
    const nachher = await inhalte(u, s.cookie);
    // Gespeichert steht es einmal da, unter den gespeicherten, die neuesten zuerst.
    expect(nachher.map((e) => [e.titel, e.diagramm?.herkunft, e.diagramm?.gespeichert])).toEqual([
      ["Ablauf: wie die Vorlast wirkt", "chat", true],
      ["Eigenes", "eigen", true],
      ["Vorlast", "mitschrift", false],
    ]);
  });

  // Ticket 602: Turnys Diagramme sind SVG. Titel und Suchtext kommen aus dem SVG, den Code ändert niemand.
  test("ein SVG aus dem Chat: gespeichert mit seinem Titel, durchsuchbar nach seiner Beschriftung, der Code bleibt fest", async () => {
    const SVG = `<svg viewBox="0 0 720 88"><title>Druck und Arbeit</title><desc>Mehr Druck, mehr Arbeit.</desc><rect width="99" height="40"/><rect x="200" width="99" height="40"/><text x="9" y="20">Vorlast</text></svg>`;
    const s = await antwortMitDiagramm(`\`\`\`svg\n${SVG}\n\`\`\``, "Und wie hängt das zusammen?", ["mitschrift-erklaerung.sse"]);
    u = s.umgebung;

    const [d] = diagrammSchema.array().parse(await (await ausAntwort(u, s.cookie, s.nachrichtId)).json());

    expect(d?.titel).toBe("Druck und Arbeit");
    const [e] = await inhalte(u, s.cookie);
    expect(e?.text).toContain("Vorlast");
    expect(e?.text).not.toContain("<");
    expect(e?.diagramm?.quelltext).toMatch(/^<svg/);
    const pfad = `/api/diagramme/${d?.id ?? ""}`;
    expect((await u.anfrage(pfad, { cookie: s.cookie, methode: "PATCH", body: { mermaid: ABLAUF } })).status).toBe(400);
    expect((await u.anfrage(pfad, { cookie: s.cookie, methode: "PATCH", body: { titel: "Neu" } })).status).toBe(200);

    // In die Mitschrift setzt es der Code. Das günstige Modell sieht nur den Platzhalter, auch wenn es ihn vergisst.
    await u.anfrage(`/api/sessions/${s.session.id}/mitschrift/eintraege`, { cookie: s.cookie, body: { nachrichtId: s.nachrichtId } });
    expect(JSON.stringify(u.api.anfragen[0])).toContain("[Neues Diagramm 1]");
    expect(JSON.stringify(u.api.anfragen[0])).not.toContain("viewBox");
    const inMitschrift = (await inhalte(u, s.cookie)).find((x) => x.diagramm?.herkunft === "mitschrift");
    expect(inMitschrift?.diagramm?.quelltext).toMatch(/^<svg/);
  });

  test("ein Diagramm aus dem Chat steht in der Mitschrift, sobald seine Antwort über „In die Mitschrift“ hineinging", async () => {
    const s = await antwortMitDiagramm(`\`\`\`mermaid\n${ABLAUF}\n\`\`\``, undefined, ["mitschrift-erklaerung.sse"]);
    u = s.umgebung;
    const vorher = await inhalte(u, s.cookie);
    expect(vorher.map((e) => e.diagramm?.inMitschrift)).toEqual([false]);

    // Das günstige Modell schreibt die Antwort um, der Code in der Mitschrift kann darum anders aussehen.
    const eingetragen = await u.anfrage(`/api/sessions/${s.session.id}/mitschrift/eintraege`, { cookie: s.cookie, body: { nachrichtId: s.nachrichtId } });
    expect(eingetragen.status).toBe(200);

    const nachher = await inhalte(u, s.cookie);
    expect(nachher.filter((e) => e.diagramm?.herkunft === "chat").map((e) => e.diagramm?.inMitschrift)).toEqual([true]);
  });

  test("fremde Diagramme bleiben verborgen", async () => {
    const s = await antwortMitDiagramm(`\`\`\`mermaid\n${ABLAUF}\n\`\`\``);
    u = s.umgebung;
    const [d] = diagrammSchema.array().parse(await (await ausAntwort(u, s.cookie, s.nachrichtId)).json());
    const tim = await personAnmelden(u, "tim");

    expect((await u.anfrage(`/api/diagramme/${d?.id ?? ""}`, { cookie: tim })).status).toBe(404);
    expect((await u.anfrage(`/api/diagramme/${d?.id ?? ""}`, { cookie: tim, methode: "PATCH", body: { titel: "x" } })).status).toBe(404);
    expect((await ausAntwort(u, tim, s.nachrichtId)).status).toBe(404);
    expect(await inhalte(u, tim)).toEqual([]);
  });
});

// Ticket 157: "Speichern" ist ein Umschalter (04-oberflaeche.md). Der zweite Klick entfernt die Diagramme der Antwort.
describe("Diagramme aus einer Antwort zurücknehmen", () => {
  const zuruecknehmen = (umgebung: Umgebung, cookie: string, nachrichtId: string, bestaetigt = false) =>
    umgebung.anfrage(`/api/diagramme/aus-antwort/${nachrichtId}${bestaetigt ? "?bestaetigt=1" : ""}`, { cookie, methode: "DELETE" });
  const gespeichertImGespraech = async (umgebung: Umgebung, cookie: string, sessionId: string, nachrichtId: string) =>
    gespraechSchema
      .parse(await (await umgebung.anfrage(`/api/sessions/${sessionId}/gespraech`, { cookie })).json())
      .nachrichten.find((n) => n.id === nachrichtId)?.gespeichert;

  test("das Gespräch nennt die Antwort gespeichert, Zurücknehmen legt alle ihre Diagramme in den Papierkorb und lässt eigene", async () => {
    const s = await antwortMitDiagramm(`\`\`\`mermaid\n${ABLAUF}\n\`\`\`\n\nUnd so:\n\n\`\`\`mermaid\n${ZWEITES}\n\`\`\``);
    u = s.umgebung;
    const eigenes = diagrammSchema.parse(await (await u.anfrage("/api/diagramme", { cookie: s.cookie, methode: "POST" })).json());
    expect(await gespeichertImGespraech(u, s.cookie, s.session.id, s.nachrichtId)).toBeUndefined();
    await ausAntwort(u, s.cookie, s.nachrichtId);
    expect(await gespeichertImGespraech(u, s.cookie, s.session.id, s.nachrichtId)).toBe(true);

    const antwort = await zuruecknehmen(u, s.cookie, s.nachrichtId);

    expect(antwort.status).toBe(204);
    expect(await gespeichertImGespraech(u, s.cookie, s.session.id, s.nachrichtId)).toBeUndefined();
    expect((await inhalte(u, s.cookie)).filter((e) => e.diagramm?.gespeichert).map((e) => e.id)).toEqual([eigenes.id]);
    expect((await zuruecknehmen(u, s.cookie, s.nachrichtId)).status).toBe(404);
    // Ticket 99: Beide liegen im Papierkorb. Ein neues Speichern holt sie von dort zurück, statt neue anzulegen.
    const papierkorb = papierkorbEintragSchema.array().parse(await (await u.anfrage("/api/papierkorb", { cookie: s.cookie })).json());
    expect(papierkorb.map((e) => e.art)).toEqual(["diagramm", "diagramm"]);
    const wieder = await ausAntwort(u, s.cookie, s.nachrichtId);
    expect(wieder.status).toBe(200);
    expect(diagrammSchema.array().parse(await wieder.json()).map((d) => d.id).sort()).toEqual(papierkorb.map((e) => e.id).sort());
  });

  test("ein seither geändertes Diagramm bleibt, bis die Person die Warnung bestätigt; fremde nimmt niemand zurück", async () => {
    const s = await antwortMitDiagramm(`\`\`\`mermaid\n${ABLAUF}\n\`\`\``);
    u = s.umgebung;
    const tim = await personAnmelden(u, "tim");
    const [d] = diagrammSchema.array().parse(await (await ausAntwort(u, s.cookie, s.nachrichtId)).json());
    await u.anfrage(`/api/diagramme/${d?.id ?? ""}`, { cookie: s.cookie, methode: "PATCH", body: { mermaid: ZWEITES } });

    const ohne = await zuruecknehmen(u, s.cookie, s.nachrichtId);

    expect(ohne.status).toBe(409);
    expect(fehlerSchema.parse(await ohne.json()).code).toBe("geaendert");
    expect((await zuruecknehmen(u, tim, s.nachrichtId, true)).status).toBe(404);
    expect((await u.anfrage(`/api/diagramme/${d?.id ?? ""}`, { cookie: s.cookie })).status).toBe(200);
    expect((await zuruecknehmen(u, s.cookie, s.nachrichtId, true)).status).toBe(204);
    expect((await u.anfrage(`/api/diagramme/${d?.id ?? ""}`, { cookie: s.cookie })).status).toBe(404);
  });
});
