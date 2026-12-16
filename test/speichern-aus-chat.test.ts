import { afterEach, describe, expect, test } from "vitest";
import { fehlerSchema, gespraechSchema, inhaltEintragSchema, lernzielListeSchema, notizKurzSchema, notizSchema, papierkorbEintragSchema, sessionSchema, type SchrittEingabe } from "../src/shared/schemas";
import { alleEreignisse, hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 104: "Speichern" unter einer Antwort von Turny, siehe 03-lernablauf.md, "Nebenfrage und Visualisieren". Text
// wird eine eigene Notiz im Thema der Session, bei einer Session ohne Thema unter "Nicht zugeordnet". Die Notiz merkt
// sich die Antwort, aus der sie stammt. Die Messages-API ist durch Aufnahmen ersetzt.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

const SKRIPT = { name: "skript.txt", daten: "ACE-Hemmer senken die Nachlast." };
const FOLIEN = { name: "folien.md", daten: "Gegen einen tieferen Druck pumpt das Herz mit weniger Kraft." };

/** Wie in mitschrift.test.ts: Lena lernt im Thema Herzinsuffizienz, bis Turny mit zwei Belegen erklärt hat. */
async function bisZurErklaerung() {
  const umgebung = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", "schritt-erklaerung.sse"]);
  const cookie = await personAnmelden(umgebung, "lena");
  const themaId = await themaAnlegen(umgebung, cookie, "Herzinsuffizienz");
  const dokumentIds: string[] = [];
  for (const datei of [SKRIPT, FOLIEN]) {
    dokumentIds.push(((await (await hochladen(umgebung, cookie, themaId, datei)).json()) as { id: string }).id);
  }
  const lernziele = lernzielListeSchema.parse(
    await (
      await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, {
        cookie,
        body: {
          lernziele: [
            { wortlaut: "den Kreislauf beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] },
            { wortlaut: "erklären, wie ACE-Hemmer wirken", denkstufe: "understand", erkennbarAn: "", grundlagen: [0] },
          ],
        },
      })
    ).json(),
  );
  const session = sessionSchema.parse(
    await (
      await umgebung.anfrage("/api/sessions", { cookie, body: { themaId, dokumentIds, lernzielIds: lernziele.map((l) => l.id) } })
    ).json(),
  );
  await umgebung.anfrage(`/api/sessions/${session.id}/plan`, { cookie, methode: "POST" });
  const antworten = async (eingabe: SchrittEingabe) => {
    const antwort = await umgebung.anfrage(`/api/sessions/${session.id}/turny`, { cookie, body: eingabe });
    expect(antwort.status).toBe(200);
    await alleEreignisse(antwort);
  };
  await antworten({ text: "Neu für mich", sicherheit: null, neuFuerMich: true });
  await antworten({ text: "Weil es weniger drücken muss?", sicherheit: 30 });
  const gespraech = gespraechSchema.parse(await (await umgebung.anfrage(`/api/sessions/${session.id}/gespraech`, { cookie })).json());
  const erklaerung = gespraech.nachrichten.findLast((n) => n.rolle === "turny");
  const eigene = gespraech.nachrichten.findLast((n) => n.rolle === "person");
  if (!erklaerung || !eigene) throw new Error("Testdaten: Gespräch unvollständig");
  return { umgebung, cookie, themaId, session, erklaerung, eigene };
}

function speichern(umgebung: Umgebung, cookie: string, nachrichtId: string) {
  return umgebung.anfrage("/api/notizen", { cookie, body: { nachrichtId } });
}

describe("Speichern aus dem Gespräch", () => {
  test("Turnys Antwort wird eine eigene Notiz im Thema der Session, mit Titel aus der ersten Zeile und Herkunft", async () => {
    const s = await bisZurErklaerung();
    u = s.umgebung;

    const antwort = await speichern(u, s.cookie, s.erklaerung.id);

    expect(antwort.status).toBe(201);
    const { id } = notizSchema.parse(await antwort.json());
    const gelesen = notizSchema.parse(await (await u.anfrage(`/api/notizen/${id}`, { cookie: s.cookie })).json());
    // Die Kürzel D1 und D2 gelten nur in der Session. In der Notiz steht der Name des Dokuments, die Frage fehlt.
    // Der Titel ist die erste Zeile, höchstens 80 Zeichen, an einer Wortgrenze gekürzt.
    expect(gelesen.titel).toBe("Danke für deine Vermutung, sie wird nicht bewertet. ACE-Hemmer senken die …");
    expect(gelesen.thema).toEqual({ id: s.themaId, name: "Herzinsuffizienz" });
    expect(gelesen.herkunft).toEqual({ sessionId: s.session.id, session: s.session.name, nachrichtId: s.erklaerung.id });
    expect(gelesen.inhalt).toEqual([
      expect.objectContaining({
        type: "paragraph",
        content: [
          {
            type: "text",
            text: "Danke für deine Vermutung, sie wird nicht bewertet. ACE-Hemmer senken die Nachlast. [skript.txt S. 1] Gegen einen tieferen Druck pumpt das Herz mit weniger Kraft. [folien.md S. 1]",
            styles: {},
          },
        ],
        children: [],
      }),
    ]);
    const liste = notizKurzSchema.array().parse(await (await u.anfrage("/api/notizen", { cookie: s.cookie })).json());
    expect(liste).toEqual([{ id, titel: gelesen.titel, themaId: s.themaId, ordnerId: null }]);
    const inhalte = inhaltEintragSchema.array().parse(await (await u.anfrage("/api/inhalte/notizen", { cookie: s.cookie })).json());
    expect(inhalte).toEqual([expect.objectContaining({ id, ort: "Herzinsuffizienz", themaId: s.themaId })]);
  });

  test("ein zweites Speichern derselben Antwort legt keine zweite Notiz an", async () => {
    const s = await bisZurErklaerung();
    u = s.umgebung;

    const erste = await speichern(u, s.cookie, s.erklaerung.id);
    const zweite = await speichern(u, s.cookie, s.erklaerung.id);

    expect([erste.status, zweite.status]).toEqual([201, 200]);
    const id = notizSchema.parse(await erste.json()).id;
    expect(notizSchema.parse(await zweite.json()).id).toBe(id);
    expect(notizKurzSchema.array().parse(await (await u.anfrage("/api/notizen", { cookie: s.cookie })).json())).toHaveLength(1);
  });

  test("nur Antworten von Turny lassen sich speichern, nur eigene", async () => {
    const s = await bisZurErklaerung();
    u = s.umgebung;
    const tom = await personAnmelden(u, "tom");

    const eigene = await speichern(u, s.cookie, s.eigene.id);
    const fremde = await speichern(u, tom, s.erklaerung.id);

    expect([eigene.status, fremde.status]).toEqual([404, 404]);
    expect(notizKurzSchema.array().parse(await (await u.anfrage("/api/notizen", { cookie: tom })).json())).toEqual([]);
  });
});

// Ticket 157: "Speichern" ist ein Umschalter (04-oberflaeche.md). Ein zweiter Klick nimmt das Speichern zurück und
// entfernt die Notiz. Hat die Person sie seither geändert, lehnt der Server ab, bis die Person die Warnung bestätigt.
describe("Speichern zurücknehmen", () => {
  const zuruecknehmen = (umgebung: Umgebung, cookie: string, nachrichtId: string, bestaetigt = false) =>
    umgebung.anfrage(`/api/notizen/aus-antwort/${nachrichtId}${bestaetigt ? "?bestaetigt=1" : ""}`, { cookie, methode: "DELETE" });
  const gespraech = async (umgebung: Umgebung, cookie: string, sessionId: string) =>
    gespraechSchema.parse(await (await umgebung.anfrage(`/api/sessions/${sessionId}/gespraech`, { cookie })).json());

  test("das Gespräch nennt die gespeicherte Antwort mit dem Thema der Notiz, Zurücknehmen legt die Notiz in den Papierkorb", async () => {
    const s = await bisZurErklaerung();
    u = s.umgebung;
    await speichern(u, s.cookie, s.erklaerung.id);
    const vorher = (await gespraech(u, s.cookie, s.session.id)).nachrichten.find((n) => n.id === s.erklaerung.id);
    expect(vorher).toMatchObject({ gespeichert: true, gespeichertImThema: "Herzinsuffizienz" });

    const antwort = await zuruecknehmen(u, s.cookie, s.erklaerung.id);

    expect(antwort.status).toBe(204);
    expect(await (await u.anfrage("/api/notizen", { cookie: s.cookie })).json()).toEqual([]);
    const nachher = (await gespraech(u, s.cookie, s.session.id)).nachrichten.find((n) => n.id === s.erklaerung.id);
    expect(nachher?.gespeichert).toBeUndefined();
    expect((await zuruecknehmen(u, s.cookie, s.erklaerung.id)).status).toBe(404);
    // Ticket 99: Die Notiz liegt im Papierkorb. Ein neues Speichern holt sie von dort zurück, statt eine zweite anzulegen.
    const papierkorb = papierkorbEintragSchema.array().parse(await (await u.anfrage("/api/papierkorb", { cookie: s.cookie })).json());
    expect(papierkorb.map((e) => e.art)).toEqual(["notiz"]);
    const wieder = await speichern(u, s.cookie, s.erklaerung.id);
    expect(wieder.status).toBe(200);
    expect(notizSchema.parse(await wieder.json()).id).toBe(papierkorb[0]?.id);
    expect(await (await u.anfrage("/api/papierkorb", { cookie: s.cookie })).json()).toEqual([]);
  });

  test("eine seither geänderte Notiz bleibt, bis die Person die Warnung bestätigt", async () => {
    const s = await bisZurErklaerung();
    u = s.umgebung;
    const notiz = notizSchema.parse(await (await speichern(u, s.cookie, s.erklaerung.id)).json());
    await u.anfrage(`/api/notizen/${notiz.id}`, { cookie: s.cookie, methode: "PATCH", body: { titel: "Mein Titel" } });

    const ohne = await zuruecknehmen(u, s.cookie, s.erklaerung.id);

    expect(ohne.status).toBe(409);
    expect(fehlerSchema.parse(await ohne.json()).code).toBe("geaendert");
    expect(notizKurzSchema.array().parse(await (await u.anfrage("/api/notizen", { cookie: s.cookie })).json())).toHaveLength(1);
    expect((await zuruecknehmen(u, s.cookie, s.erklaerung.id, true)).status).toBe(204);
    expect(await (await u.anfrage("/api/notizen", { cookie: s.cookie })).json()).toEqual([]);
  });

  test("öffnen und verlassen ohne Änderung braucht keine Bestätigung, fremde Notizen nimmt niemand zurück", async () => {
    const s = await bisZurErklaerung();
    u = s.umgebung;
    const tom = await personAnmelden(u, "tom");
    const notiz = notizSchema.parse(await (await speichern(u, s.cookie, s.erklaerung.id)).json());
    await u.anfrage(`/api/notizen/${notiz.id}`, { cookie: s.cookie, methode: "PATCH", body: { inhalt: notiz.inhalt, schliessen: true } });

    expect((await zuruecknehmen(u, tom, s.erklaerung.id, true)).status).toBe(404);
    expect(notizKurzSchema.array().parse(await (await u.anfrage("/api/notizen", { cookie: s.cookie })).json())).toHaveLength(1);
    expect((await zuruecknehmen(u, s.cookie, s.erklaerung.id)).status).toBe(204);
  });

  test("eine selbst angelegte Notiz lässt sich so nicht löschen", async () => {
    const s = await bisZurErklaerung();
    u = s.umgebung;
    const eigene = notizSchema.parse(await (await u.anfrage("/api/notizen", { cookie: s.cookie, body: {} })).json());

    expect((await zuruecknehmen(u, s.cookie, eigene.id, true)).status).toBe(404);
    expect(notizKurzSchema.array().parse(await (await u.anfrage("/api/notizen", { cookie: s.cookie })).json())).toHaveLength(1);
  });
});

describe("Speichern ohne Thema und bei Diagrammen", () => {
  /** Eine Session ohne Thema mit einer Antwort von Turny, direkt in der Datenbank, weil hier nur das Speichern zählt. */
  async function antwortOhneThema(text: string) {
    const umgebung = await umgebungErstellen();
    const cookie = await personAnmelden(umgebung, "lena");
    const session = sessionSchema.parse(
      await (await umgebung.anfrage("/api/sessions", { cookie, body: { themaId: null, schwerpunkt: "wie ein EKG entsteht" } })).json(),
    );
    const nachrichtId = "00000000-0000-4000-8000-000000000104";
    await umgebung.alsVerwaltung(
      `INSERT INTO nachricht (id, person_id, rolle, text, session_id) SELECT '${nachrichtId}', person_id, 'turny', ${literal(text)}, id FROM session WHERE id = '${session.id}'`,
    );
    return { umgebung, cookie, session, nachrichtId };
  }

  test("bei einer Session ohne Thema liegt die Notiz unter Nicht zugeordnet, Markdown wird zu Blöcken", async () => {
    const s = await antwortOhneThema(
      "### Die P-Welle\nSie zeigt die **Erregung** der Vorhöfe.\n\n- dauert *bis 0,1 s*\n- ist positiv\n\n<frage>Was folgt danach?</frage>",
    );
    u = s.umgebung;

    const antwort = await speichern(u, s.cookie, s.nachrichtId);

    expect(antwort.status).toBe(201);
    const notiz = notizSchema.parse(await antwort.json());
    expect(notiz.titel).toBe("Die P-Welle");
    expect(notiz.thema).toBeNull();
    expect(notiz.herkunft).toEqual({ sessionId: s.session.id, session: s.session.name, nachrichtId: s.nachrichtId });
    const ohneId = (bloecke: typeof notiz.inhalt): unknown =>
      bloecke.map((b) => ({ type: b.type, props: b.props, content: b.content, children: ohneId(b.children) }));
    expect(ohneId(notiz.inhalt)).toEqual([
      { type: "heading", props: { level: 3 }, content: [{ type: "text", text: "Die P-Welle", styles: {} }], children: [] },
      {
        type: "paragraph",
        props: {},
        content: [
          { type: "text", text: "Sie zeigt die ", styles: {} },
          { type: "text", text: "Erregung", styles: { bold: true } },
          { type: "text", text: " der Vorhöfe.", styles: {} },
        ],
        children: [],
      },
      {
        type: "bulletListItem",
        props: {},
        content: [
          { type: "text", text: "dauert ", styles: {} },
          { type: "text", text: "bis 0,1 s", styles: { italic: true } },
        ],
        children: [],
      },
      { type: "bulletListItem", props: {}, content: [{ type: "text", text: "ist positiv", styles: {} }], children: [] },
    ]);
    expect(notizKurzSchema.array().parse(await (await u.anfrage("/api/notizen", { cookie: s.cookie })).json())).toEqual([
      { id: notiz.id, titel: "Die P-Welle", themaId: null, ordnerId: null },
    ]);
  });

  test("eine Antwort mit Diagramm wird keine Notiz, ihr „Speichern“ legt Diagramme ab (diagramme.test.ts, Ticket 152)", async () => {
    const s = await antwortOhneThema("So hängt es zusammen:\n\n```mermaid\nflowchart LR\n  A --> B\n```");
    u = s.umgebung;

    const antwort = await speichern(u, s.cookie, s.nachrichtId);

    expect(antwort.status).toBe(400);
    expect(fehlerSchema.parse(await antwort.json()).code).toBe("diagramm");
    expect(await (await u.anfrage("/api/notizen", { cookie: s.cookie })).json()).toEqual([]);
  });
});

/** Text als Zeichenkette in SQL. */
function literal(text: string): string {
  return `'${text.replaceAll("'", "''")}'`;
}
