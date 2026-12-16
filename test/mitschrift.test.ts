import { afterEach, describe, expect, test } from "vitest";
import { gespraechSchema, lernzielListeSchema, mitschriftSchema, neuGruppiertSchema, sessionSchema, type Mitschrift, type SchrittEingabe } from "../src/shared/schemas";
import type { Aufnahme } from "../scripts/aufnahme";
import { alleEreignisse, hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 28: die Mitschrift, siehe 03-lernablauf.md, "Mitschrift", und 02-datenmodell.md, Tabellen mitschrift,
// mitschrift_block und aenderung. Das günstige Modell schreibt, ausgelöst durch "In die Mitschrift" oder, bei
// eingeschaltetem "Automatisch", durch eine Bewertung. Die Messages-API ist durch Aufnahmen ersetzt.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

const SKRIPT = { name: "skript.txt", daten: "ACE-Hemmer senken die Nachlast." };
const FOLIEN = { name: "folien.md", daten: "Gegen einen tieferen Druck pumpt das Herz mit weniger Kraft." };

/** Lena startet eine Session zu L1 und L2 mit zwei Dokumenten, Turny plant sie mit plan.sse. Wie in schritt.test.ts. */
async function sessionMitPlan(umgebung: Umgebung, cookie: string) {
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
  const gestartet = await umgebung.anfrage("/api/sessions", {
    cookie,
    body: { themaId, dokumentIds, lernzielIds: lernziele.map((l) => l.id) },
  });
  const { id } = sessionSchema.parse(await gestartet.json());
  await umgebung.anfrage(`/api/sessions/${id}/plan`, { cookie, methode: "POST" });
  return id;
}

async function antworten(umgebung: Umgebung, cookie: string, id: string, eingabe: SchrittEingabe) {
  const antwort = await umgebung.anfrage(`/api/sessions/${id}/turny`, { cookie, body: eingabe });
  expect(antwort.status).toBe(200);
  return alleEreignisse(antwort);
}

/** Bis Turny erklärt hat: neu für mich, Vermutung. Danach steht Turnys Erklärung mit zwei Belegen im Gespräch. */
async function bisZurErklaerung(danach: (string | Aufnahme)[]) {
  const umgebung = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", "schritt-erklaerung.sse", ...danach]);
  const cookie = await personAnmelden(umgebung, "lena");
  const id = await sessionMitPlan(umgebung, cookie);
  await antworten(umgebung, cookie, id, { text: "Neu für mich", sicherheit: null, neuFuerMich: true });
  await antworten(umgebung, cookie, id, { text: "Weil es weniger drücken muss?", sicherheit: 30 });
  const gespraech = gespraechSchema.parse(await (await umgebung.anfrage(`/api/sessions/${id}/gespraech`, { cookie })).json());
  const erklaerung = gespraech.nachrichten.findLast((n) => n.rolle === "turny");
  if (!erklaerung) throw new Error("Testdaten: keine Erklärung von Turny");
  return { umgebung, cookie, id, erklaerung };
}

async function mitschriftLesen(umgebung: Umgebung, cookie: string, id: string): Promise<Mitschrift> {
  const antwort = await umgebung.anfrage(`/api/sessions/${id}/mitschrift`, { cookie });
  expect(antwort.status).toBe(200);
  return mitschriftSchema.parse(await antwort.json());
}

/** Die Blöcke, wie die Aufnahme mitschrift-erklaerung.sse sie liefert. */
const ERKLAERUNG_BLOCK = {
  abschnitt: "konzepte",
  inhalt:
    "### Nachlast\n- ACE-Hemmer senken die Nachlast (skript.txt S. 1)\n- Gegen einen tieferen Druck pumpt das Herz mit weniger Kraft (folien.md S. 1)",
};

/**
 * Ticket 204: Ein Eintrag, wie die API ihn als Markdown zeigt. Die Mitschrift steht in einer Notiz, eine Überschrift ist
 * dort ein eigener Block, und das Markdown setzt eine Leerzeile dahinter.
 */
function eintrag(markdown: string): string {
  return markdown.replace(/^(### [^\n]*)\n(?!\n)/, "$1\n\n");
}

/** Die Aufnahme mitschrift-erklaerung.sse mit einer anderen Antwort des Modells. */
function mitschriftAntwort(bloecke: { abschnitt?: string; ersetzt?: string; inhalt: string }[]): Aufnahme {
  const alsText = (wert: unknown) => JSON.stringify(`${JSON.stringify(wert)}\n`).slice(1, -1);
  return { datei: "mitschrift-erklaerung.sse", ersetzen: { von: alsText({ bloecke: [ERKLAERUNG_BLOCK] }), durch: alsText({ bloecke }) } };
}

async function eintragen(umgebung: Umgebung, cookie: string, id: string, nachrichtId: string): Promise<Mitschrift> {
  const antwort = await umgebung.anfrage(`/api/sessions/${id}/mitschrift/eintraege`, { cookie, body: { nachrichtId } });
  expect(antwort.status).toBe(200);
  return mitschriftSchema.parse(await antwort.json());
}

async function aendern(umgebung: Umgebung, cookie: string, id: string, body: { gesperrt?: boolean; markdown?: string }) {
  return umgebung.anfrage(`/api/sessions/${id}/mitschrift`, { cookie, methode: "PATCH", body });
}

/** Der Text der n-ten Anfrage an die API, ab 0. */
function anfrage(umgebung: Umgebung, n: number): string {
  return JSON.stringify(umgebung.api.anfragen[n]);
}

describe("In die Mitschrift", () => {
  test("schreibt Turnys Antwort über das günstige Modell als Block in den Abschnitt, den das Modell wählt", async () => {
    const s = await bisZurErklaerung(["mitschrift-erklaerung.sse"]);
    u = s.umgebung;

    const antwort = await u.anfrage(`/api/sessions/${s.id}/mitschrift/eintraege`, { cookie: s.cookie, body: { nachrichtId: s.erklaerung.id } });

    expect(antwort.status).toBe(200);
    const mitschrift = mitschriftSchema.parse(await antwort.json());
    expect(mitschrift.bloecke).toEqual([
      expect.objectContaining({
        abschnitt: "konzepte",
        inhalt: eintrag(ERKLAERUNG_BLOCK.inhalt),
        angehaengt: false,
      }),
    ]);
    expect(mitschrift.nachrichtIds).toEqual([s.erklaerung.id]);
    expect(await mitschriftLesen(u, s.cookie, s.id)).toEqual(mitschrift);
    // Das Modell liest die Fundstellen mit dem Namen des Dokuments statt mit dem Kürzel aus dem Gespräch.
    const auftrag = anfrage(u, 3);
    expect(auftrag).toContain("ACE-Hemmer senken die Nachlast. [skript.txt S. 1]");
    expect(auftrag).not.toContain("[D1 S. 1]");
  });
});

describe("Markierter Text und die zwei Wege (Ticket 186)", () => {
  test("„Wörtlich“ hängt den markierten Text ohne Modell unten an, auch gesperrt, und lässt sich rückgängig machen", async () => {
    const s = await bisZurErklaerung(["mitschrift-erklaerung.sse"]);
    u = s.umgebung;
    await eintragen(u, s.cookie, s.id, s.erklaerung.id);
    await aendern(u, s.cookie, s.id, { gesperrt: true });
    const anfragenVorher = u.api.anfragen.length;

    const antwort = await u.anfrage(`/api/sessions/${s.id}/mitschrift/eintraege`, {
      cookie: s.cookie,
      body: { nachrichtId: s.erklaerung.id, weg: "woertlich", auswahl: "  senken die Nachlast  " },
    });

    expect(antwort.status).toBe(200);
    const m = mitschriftSchema.parse(await antwort.json());
    expect(u.api.anfragen.length).toBe(anfragenVorher);
    expect(m.bloecke.map((b) => b.inhalt)).toEqual([eintrag(ERKLAERUNG_BLOCK.inhalt), "senken die Nachlast"]);
    const neu = m.bloecke.at(-1);
    expect(neu).toEqual(expect.objectContaining({ abschnitt: "fakten", angehaengt: true }));
    const zurueck = await u.anfrage(`/api/sessions/${s.id}/mitschrift/aenderungen/${neu?.aenderungId ?? ""}/rueckgaengig`, { cookie: s.cookie, methode: "POST" });
    expect(mitschriftSchema.parse(await zurueck.json()).bloecke.map((b) => b.inhalt)).toEqual([eintrag(ERKLAERUNG_BLOCK.inhalt)]);
  });

  test("„Umformuliert“ schickt dem günstigen Modell nur den markierten Text, die Antwort gilt nicht als ganz eingetragen", async () => {
    const s = await bisZurErklaerung(["mitschrift-erklaerung.sse"]);
    u = s.umgebung;

    const antwort = await u.anfrage(`/api/sessions/${s.id}/mitschrift/eintraege`, {
      cookie: s.cookie,
      body: { nachrichtId: s.erklaerung.id, weg: "umformuliert", auswahl: "nur dieser Teil" },
    });

    const m = mitschriftSchema.parse(await antwort.json());
    expect(m.bloecke).toHaveLength(1);
    expect(m.nachrichtIds).toEqual([]);
    const auftrag = anfrage(u, 3);
    expect(auftrag).toContain("Neu:\\nnur dieser Teil");
    expect(auftrag).not.toContain("ACE-Hemmer senken die Nachlast. [skript.txt S. 1]");
  });
});

describe("Bearbeiten und Sperren", () => {
  test("die Person ändert die Mitschrift als Markdown, ## trennt die Abschnitte", async () => {
    const s = await bisZurErklaerung(["mitschrift-erklaerung.sse"]);
    u = s.umgebung;
    const vorher = await eintragen(u, s.cookie, s.id, s.erklaerung.id);
    expect(vorher.markdown).toBe(`## Konzepte\n\n${eintrag(ERKLAERUNG_BLOCK.inhalt)}`);

    const antwort = await aendern(u, s.cookie, s.id, {
      markdown: "## Fähigkeiten\n\n### Nachlast abschätzen\n- am Blutdruck\n\n## Konzepte\n\n### Nachlast\n- Eigene Worte",
    });

    expect(antwort.status).toBe(200);
    const m = await mitschriftLesen(u, s.cookie, s.id);
    expect(m.bloecke.map((b) => [b.abschnitt, b.inhalt])).toEqual([
      ["faehigkeiten", "### Nachlast abschätzen\n\n- am Blutdruck"],
      ["konzepte", "### Nachlast\n\n- Eigene Worte"],
    ]);
    // Der Block in den Konzepten bleibt derselbe, nur sein Inhalt ändert sich.
    expect(m.bloecke[1]?.id).toBe(vorher.bloecke[0]?.id);
  });

  test("eine unbekannte Überschrift mit ## lehnt der Server ab, statt etwas zu verlieren", async () => {
    const s = await bisZurErklaerung(["mitschrift-erklaerung.sse"]);
    u = s.umgebung;
    await eintragen(u, s.cookie, s.id, s.erklaerung.id);

    const antwort = await aendern(u, s.cookie, s.id, { markdown: "## Sonstiges\n\nText" });

    expect(antwort.status).toBe(400);
    expect((await mitschriftLesen(u, s.cookie, s.id)).bloecke).toHaveLength(1);
  });

  test("S4 Nr. 4: das Modell schreibt auf der Fassung der Person weiter, nicht auf seiner eigenen", async () => {
    const s = await bisZurErklaerung(["mitschrift-erklaerung.sse", mitschriftAntwort([])]);
    u = s.umgebung;
    await eintragen(u, s.cookie, s.id, s.erklaerung.id);
    await aendern(u, s.cookie, s.id, { markdown: "## Konzepte\n\n### Nachlast\n- von Hand" });

    const m = await eintragen(u, s.cookie, s.id, s.erklaerung.id);

    expect(anfrage(u, 4)).toContain("[B1]\\n### Nachlast\\n\\n- von Hand");
    expect(m.bloecke.map((b) => b.inhalt)).toEqual(["### Nachlast\n\n- von Hand"]);
  });

  test("S4 Nr. 3 und 5: gesperrt ändert das System nichts am Bestehenden, Neues kommt unten dazu und ist als angehängt markiert", async () => {
    const neuerBlock = { abschnitt: "konzepte", inhalt: "### Vorlast\n- Neu (skript.txt S. 1)" };
    const s = await bisZurErklaerung([
      "mitschrift-erklaerung.sse",
      mitschriftAntwort([{ ersetzt: "B1", inhalt: "### Nachlast\n- umgeschrieben" }, neuerBlock]),
    ]);
    u = s.umgebung;
    const vorher = await eintragen(u, s.cookie, s.id, s.erklaerung.id);
    expect((await (await aendern(u, s.cookie, s.id, { gesperrt: true })).json()) as Mitschrift).toMatchObject({ gesperrt: true });

    const m = await eintragen(u, s.cookie, s.id, s.erklaerung.id);

    expect(m.bloecke).toEqual([
      expect.objectContaining({ id: vorher.bloecke[0]?.id, inhalt: eintrag(ERKLAERUNG_BLOCK.inhalt), angehaengt: false }),
      expect.objectContaining({ abschnitt: "konzepte", inhalt: eintrag(neuerBlock.inhalt), angehaengt: true }),
    ]);
    // Das Modell erfährt, dass die Mitschrift gesperrt ist, und sieht die bestehenden Blöcke mit ihren Marken.
    expect(anfrage(u, 4)).toContain("Gesperrt\\nMitschrift bisher:");
    expect(anfrage(u, 4)).toContain("[B1]\\n### Nachlast");
  });
});

describe("Rückgängig", () => {
  test("S4 Nr. 6: eine Änderung des Systems an einem Block bekommt ihre Fassung davor zurück, ein neuer Block verschwindet", async () => {
    const s = await bisZurErklaerung([
      "mitschrift-erklaerung.sse",
      mitschriftAntwort([
        { ersetzt: "B1", inhalt: "### Nachlast\n- ergänzt" },
        { abschnitt: "fakten", inhalt: "### Druck\n- ein Fakt" },
      ]),
    ]);
    u = s.umgebung;
    await eintragen(u, s.cookie, s.id, s.erklaerung.id);
    const m = await eintragen(u, s.cookie, s.id, s.erklaerung.id);
    const [geaendert, neu] = m.bloecke;
    expect(geaendert?.inhalt).toBe("### Nachlast\n\n- ergänzt");

    const zurueck = async (aenderungId: string | null | undefined) =>
      u?.anfrage(`/api/sessions/${s.id}/mitschrift/aenderungen/${aenderungId ?? ""}/rueckgaengig`, { cookie: s.cookie, methode: "POST" });
    expect((await zurueck(geaendert?.aenderungId))?.status).toBe(200);
    expect((await zurueck(neu?.aenderungId))?.status).toBe(200);

    const danach = await mitschriftLesen(u, s.cookie, s.id);
    expect(danach.bloecke.map((b) => b.inhalt)).toEqual([eintrag(ERKLAERUNG_BLOCK.inhalt)]);
    // Die Fassung davor ist selbst eine Änderung des Systems, das Anlegen. Auch sie lässt sich zurücknehmen.
    expect((await zurueck(danach.bloecke[0]?.aenderungId))?.status).toBe(200);
    const leer = await mitschriftLesen(u, s.cookie, s.id);
    expect(leer.bloecke).toEqual([]);
    expect(leer.nachrichtIds).toEqual([]);
  });

  test("S4 Nr. 6: hat die Person den Block seither geändert, bleibt ihre Fassung und der Server meldet es", async () => {
    const s = await bisZurErklaerung(["mitschrift-erklaerung.sse"]);
    u = s.umgebung;
    const m = await eintragen(u, s.cookie, s.id, s.erklaerung.id);
    await aendern(u, s.cookie, s.id, { markdown: "## Konzepte\n\n### Nachlast\n- von Hand" });

    const antwort = await u.anfrage(`/api/sessions/${s.id}/mitschrift/aenderungen/${m.bloecke[0]?.aenderungId ?? ""}/rueckgaengig`, {
      cookie: s.cookie,
      methode: "POST",
    });

    expect(antwort.status).toBe(409);
    expect(await antwort.json()).toEqual({ code: "mitschrift_geaendert" });
    expect((await mitschriftLesen(u, s.cookie, s.id)).bloecke[0]?.inhalt).toBe("### Nachlast\n\n- von Hand");
  });
});

describe("Neu gruppieren (Ticket 137)", () => {
  const VON_HAND = [
    "## Konzepte",
    "### Vorlast\n- von Hand",
    "### Nachlast\n- ACE-Hemmer",
    "### Vorlast, Folgen\n- Ödeme",
    "## Fakten",
    "### Druck\n- ein Fakt",
  ].join("\n\n");

  /** Die Aufnahme mitschrift-erklaerung.sse mit der Antwort des Modells auf "Neu gruppieren". */
  function gruppierAntwort(wert: Record<string, string[]>): Aufnahme {
    const alsText = (w: unknown) => JSON.stringify(`${JSON.stringify(w)}\n`).slice(1, -1);
    return { datei: "mitschrift-erklaerung.sse", ersetzen: { von: alsText({ bloecke: [ERKLAERUNG_BLOCK] }), durch: alsText(wert) } };
  }

  test("ordnet die Blöcke innerhalb ihres Abschnitts neu, der Inhalt bleibt gleich, jeder verschobene Block ist einzeln rückgängig", async () => {
    // Das Modell setzt die Folgen der Vorlast neben die Vorlast und nennt einen Fakt im falschen Abschnitt, den der Code überhört.
    const s = await bisZurErklaerung([gruppierAntwort({ konzepte: ["B1", "B3", "B2", "B4"], fakten: ["B4"] })]);
    u = s.umgebung;
    expect((await aendern(u, s.cookie, s.id, { markdown: VON_HAND })).status).toBe(200);

    const antwort = await u.anfrage(`/api/sessions/${s.id}/mitschrift/neu-gruppieren`, { cookie: s.cookie, methode: "POST" });

    expect(antwort.status).toBe(200);
    const { mitschrift, aenderungIds } = neuGruppiertSchema.parse(await antwort.json());
    expect(mitschrift.bloecke.map((b) => b.inhalt)).toEqual(["### Vorlast\n- von Hand", "### Vorlast, Folgen\n- Ödeme", "### Nachlast\n- ACE-Hemmer", "### Druck\n- ein Fakt"].map(eintrag));
    // Verschoben sind nur die Blöcke 2 und 3, nur sie tragen eine Änderung.
    expect(aenderungIds).toHaveLength(2);
    expect(mitschrift.bloecke.map((b) => b.aenderungId !== null)).toEqual([false, true, true, false]);
    // Das Modell sieht die Blöcke mit Marken, nach Abschnitten.
    expect(anfrage(u, 3)).toContain("[B3]\\n### Vorlast, Folgen");

    const nachlast = mitschrift.bloecke[2];
    const zurueck = await u.anfrage(`/api/sessions/${s.id}/mitschrift/aenderungen/${nachlast?.aenderungId ?? ""}/rueckgaengig`, { cookie: s.cookie, methode: "POST" });
    expect(zurueck.status).toBe(200);
    const danach = mitschriftSchema.parse(await zurueck.json());
    expect(danach.bloecke.map((b) => b.inhalt)).toEqual(["### Vorlast\n- von Hand", "### Nachlast\n- ACE-Hemmer", "### Vorlast, Folgen\n- Ödeme", "### Druck\n- ein Fakt"].map(eintrag));
  });

  test("gesperrt lehnt der Server ab, ohne Auftrag ans Modell", async () => {
    const s = await bisZurErklaerung([]);
    u = s.umgebung;
    await aendern(u, s.cookie, s.id, { markdown: VON_HAND, gesperrt: true });

    const antwort = await u.anfrage(`/api/sessions/${s.id}/mitschrift/neu-gruppieren`, { cookie: s.cookie, methode: "POST" });

    expect(antwort.status).toBe(409);
    expect(await antwort.json()).toEqual({ code: "mitschrift_gesperrt" });
    expect(u.api.anfragen).toHaveLength(3);
  });
});

describe("Fremde Mitschriften", () => {
  test("eine andere Person sieht die Mitschrift nicht und schreibt nicht hinein", async () => {
    const s = await bisZurErklaerung([]);
    u = s.umgebung;
    const tom = await personAnmelden(u, "tom");

    expect((await u.anfrage(`/api/sessions/${s.id}/mitschrift`, { cookie: tom })).status).toBe(404);
    const eintrag = await u.anfrage(`/api/sessions/${s.id}/mitschrift/eintraege`, { cookie: tom, body: { nachrichtId: s.erklaerung.id } });
    expect(eintrag.status).toBe(404);
    expect((await aendern(u, tom, s.id, { gesperrt: true })).status).toBe(404);
    expect(u.api.anfragen).toHaveLength(3);
  });
});

/** Bis Turny die Antwort auf die Lernzielfrage zu L1 bewertet hat, mit `bewertung`. Wie in schritt.test.ts. */
async function frageBeantwortet(bewertung: string, automatisch: boolean, danach: (string | Aufnahme)[] = []) {
  const s = await bisZurErklaerung(["schritt-frage.sse", bewertung, "schritt-nach-frage.sse", ...danach]);
  if (automatisch) {
    const ich = await s.umgebung.anfrage("/api/ich", { cookie: s.cookie, methode: "PATCH", body: { mitschriftAutomatisch: true } });
    expect(await ich.json()).toMatchObject({ mitschriftAutomatisch: true });
  }
  await antworten(s.umgebung, s.cookie, s.id, { text: "Das Herz pumpt gegen weniger Druck.", sicherheit: 70 });
  await antworten(s.umgebung, s.cookie, s.id, { text: "Die Nachlast sinkt, das Herz pumpt mit weniger Kraft.", sicherheit: 90 });
  return s;
}

/** Die Mitschrift, sobald das Modell nicht mehr schreibt. */
async function mitschriftFertig(umgebung: Umgebung, cookie: string, id: string): Promise<Mitschrift> {
  for (let i = 0; i < 100; i++) {
    const m = await mitschriftLesen(umgebung, cookie, id);
    if (!m.schreibt) return m;
    await new Promise((fertig) => setTimeout(fertig, 50));
  }
  throw new Error("Die Mitschrift wird nicht fertig");
}

const KONZEPT_BLOCK = { abschnitt: "konzepte", inhalt: "### Wirkung der ACE-Hemmer\n- ACE-Hemmer senken die Nachlast (skript.txt S. 1)" };

describe("Automatisch", () => {
  test("ist standardmässig aus: Nach einer richtigen Antwort bleibt die Mitschrift leer, kein Auftrag ans Modell", async () => {
    const s = await frageBeantwortet("bewertung-richtig.sse", false);
    u = s.umgebung;

    const m = await mitschriftFertig(u, s.cookie, s.id);

    expect(m).toMatchObject({ automatisch: false, bloecke: [] });
    expect(u.api.anfragen).toHaveLength(6);
  });

  test("S4 Nr. 2: eingeschaltet schreibt das günstige Modell nach einer richtigen Antwort die Konzepte der Frage hinein", async () => {
    const s = await frageBeantwortet("bewertung-richtig.sse", true, [mitschriftAntwort([KONZEPT_BLOCK])]);
    u = s.umgebung;

    const m = await mitschriftFertig(u, s.cookie, s.id);

    expect(m).toMatchObject({ automatisch: true, bloecke: [expect.objectContaining({ ...KONZEPT_BLOCK, inhalt: eintrag(KONZEPT_BLOCK.inhalt) })], nachrichtIds: [] });
    const auftrag = anfrage(u, 6);
    expect(auftrag).toContain('Konzept \\"Wirkung der ACE-Hemmer\\":\\n- ACE-Hemmer senken die Nachlast [skript.txt S. 1]');
    expect(auftrag).toContain("Frage: Ein Patient nimmt neu einen ACE-Hemmer.");
  });

  test("S4 Nr. 1: ein gesagtes Konzept kommt nicht hinein, solange die Person es nicht wiedergegeben hat", async () => {
    // Drei Antworten ohne Fortschritt, danach sagt Turny die Lösung im zweiten Ausgang. Wie in schritt.test.ts.
    const s = await bisZurErklaerung([
      "schritt-frage.sse",
      "bewertung-leer.sse",
      "schritt-schleife-eingrenzen.sse",
      "bewertung-leer.sse",
      "schritt-schleife-ohne-kategorie.sse",
      "bewertung-leer.sse",
      "schritt-zweiter-ausgang.sse",
    ]);
    u = s.umgebung;
    await u.anfrage("/api/ich", { cookie: s.cookie, methode: "PATCH", body: { mitschriftAutomatisch: true } });
    await antworten(u, s.cookie, s.id, { text: "Das Herz pumpt gegen weniger Druck.", sicherheit: 70 });
    for (const text of ["Weiss nicht", "Keine Ahnung.", "Immer noch nicht."]) await antworten(u, s.cookie, s.id, { text, sicherheit: null });

    const m = await mitschriftFertig(u, s.cookie, s.id);

    expect(m.bloecke).toEqual([]);
    expect(u.api.anfragen).toHaveLength(10);
  });

  test("S4 Nr. 1, S17 Nr. 2: ein falsch beantwortetes Konzept kommt nicht hinein", async () => {
    // Nach der falschen Antwort folgt die Schleife. Ohne Hinweis-Tag fordert der Code Turnys Antwort einmal neu an.
    const s = await frageBeantwortet("bewertung-falsch.sse", true, ["schritt-nach-frage.sse"]);
    u = s.umgebung;

    const m = await mitschriftFertig(u, s.cookie, s.id);

    expect(m.bloecke).toEqual([]);
    expect(u.api.anfragen.filter((a) => JSON.stringify(a).includes("Auftrag: die Mitschrift"))).toEqual([]);
  });
});

describe("Die Mitschrift ist eine Notiz (Ticket 204, ADR 0009)", () => {
  const abschnitt = (id: string, a: string) => ({ id, type: "mitschriftAbschnitt", props: { abschnitt: a }, children: [] });
  const text = (t: string, styles: Record<string, unknown> = {}) => ({ type: "text", text: t, styles });
  const BILD = { id: "bild", type: "image", props: { url: "https://example.org/herz.png", caption: "Herz", previewWidth: 300 }, children: [] };
  /** Ein Konzept mit fettem Wort und einem Bild, wie die Person es im Editor schreibt. */
  const VON_HAND = [
    abschnitt("a1", "faehigkeiten"),
    abschnitt("a2", "konzepte"),
    { id: "h", type: "heading", props: { level: 3 }, content: [text("Nachlast")], children: [] },
    { id: "p", type: "paragraph", props: {}, content: [text("ACE-Hemmer "), text("senken", { bold: true }), text(" die Nachlast")], children: [] },
    BILD,
    abschnitt("a3", "fakten"),
  ];

  async function speichern(umgebung: Umgebung, cookie: string, id: string, inhalt: unknown[], fassung: number) {
    return umgebung.anfrage(`/api/sessions/${id}/mitschrift`, { cookie, methode: "PATCH", body: { inhalt, fassung } });
  }

  test("eine neue Mitschrift ist eine Notiz mit den drei festen Abschnitten, die unter den eigenen Notizen fehlt", async () => {
    const s = await bisZurErklaerung([]);
    u = s.umgebung;

    const m = await mitschriftLesen(u, s.cookie, s.id);

    expect(m.inhalt.map((b) => [b.type, b.props.abschnitt])).toEqual([
      ["mitschriftAbschnitt", "faehigkeiten"],
      ["mitschriftAbschnitt", "konzepte"],
      ["mitschriftAbschnitt", "fakten"],
    ]);
    expect(m.bloecke).toEqual([]);
    expect(await (await u.anfrage("/api/notizen", { cookie: s.cookie })).json()).toEqual([]);
    // Bearbeiten und Löschen gehen nur über die Mitschrift und ihre Session.
    expect((await u.anfrage(`/api/notizen/${m.notizId}`, { cookie: s.cookie, methode: "PATCH", body: { titel: "x" } })).status).toBe(404);
    expect((await u.anfrage(`/api/notizen/${m.notizId}`, { cookie: s.cookie, methode: "DELETE" })).status).toBe(404);
  });

  test("der Editor speichert den Inhalt, ein fehlender Abschnitt kommt zurück, eine veraltete Fassung lehnt der Server ab", async () => {
    const s = await bisZurErklaerung(["mitschrift-erklaerung.sse"]);
    u = s.umgebung;
    const leer = await mitschriftLesen(u, s.cookie, s.id);

    const gespeichert = await speichern(u, s.cookie, s.id, VON_HAND.filter((b) => b.id !== "a1"), leer.fassung);

    expect(gespeichert.status).toBe(200);
    const m = mitschriftSchema.parse(await gespeichert.json());
    expect(m.inhalt.map((b) => (b.type === "mitschriftAbschnitt" ? b.props.abschnitt : b.id))).toEqual(["faehigkeiten", "konzepte", "h", "p", "bild", "fakten"]);
    expect(m.bloecke.map((b) => [b.abschnitt, b.blockIds])).toEqual([["konzepte", ["h", "p", "bild"]]]);
    // Turny schreibt, danach speichert der Editor auf seiner alten Fassung: Turnys Änderung bleibt.
    await eintragen(u, s.cookie, s.id, s.erklaerung.id);
    const alt = await speichern(u, s.cookie, s.id, VON_HAND, m.fassung);
    expect(alt.status).toBe(409);
    expect(await alt.json()).toEqual({ code: "mitschrift_geaendert" });
    expect((await mitschriftLesen(u, s.cookie, s.id)).bloecke).toHaveLength(2);
  });

  test("schreibt Turny einen Eintrag um, bleiben Bilder als Platzhalter unverändert, Formatierung fällt weg, Rückgängig holt beides zurück", async () => {
    const s = await bisZurErklaerung([mitschriftAntwort([{ ersetzt: "B1", inhalt: "### Nachlast\n- ACE-Hemmer senken die Nachlast (skript.txt S. 1)\n[Bild 1]" }])]);
    u = s.umgebung;
    const leer = await mitschriftLesen(u, s.cookie, s.id);
    await speichern(u, s.cookie, s.id, VON_HAND, leer.fassung);

    const m = await eintragen(u, s.cookie, s.id, s.erklaerung.id);

    // Das Modell sieht das Bild als Platzhalter und den Text ohne Auszeichnung.
    const auftrag = anfrage(u, 3);
    expect(auftrag).toContain("[B1]\\n### Nachlast\\n\\nACE-Hemmer senken die Nachlast\\n\\n[Bild 1]");
    expect(auftrag).not.toContain("herz.png");
    expect(m.inhalt.find((b) => b.id === "bild")).toEqual(BILD);
    expect(m.inhalt.map((b) => b.type)).toEqual(["mitschriftAbschnitt", "mitschriftAbschnitt", "heading", "bulletListItem", "image", "mitschriftAbschnitt"]);
    expect(JSON.stringify(m.inhalt)).not.toContain("bold");

    const eintrag = m.bloecke[0];
    const zurueck = await u.anfrage(`/api/sessions/${s.id}/mitschrift/aenderungen/${eintrag?.aenderungId ?? ""}/rueckgaengig`, { cookie: s.cookie, methode: "POST" });
    expect(zurueck.status).toBe(200);
    expect(mitschriftSchema.parse(await zurueck.json()).inhalt.slice(2, 5)).toEqual(VON_HAND.slice(2, 5));
  });

  test("ein Link in der Mitschrift steht unter „Verlinkt von“ mit dem Namen der Session, der Export trägt ihn als Dateinamen", async () => {
    const s = await bisZurErklaerung([]);
    u = s.umgebung;
    const ziel = (await (await u.anfrage("/api/notizen", { cookie: s.cookie, methode: "POST", body: {} })).json()) as { id: string };
    const leer = await mitschriftLesen(u, s.cookie, s.id);
    const link = { id: "l", type: "paragraph", props: {}, content: [{ type: "notizLink", props: { notizId: ziel.id, ueberschriftId: "" } }], children: [] };
    await speichern(u, s.cookie, s.id, [...VON_HAND.slice(0, 3), link, ...VON_HAND.slice(5)], leer.fassung);
    const { name } = sessionSchema.parse(await (await u.anfrage(`/api/sessions/${s.id}`, { cookie: s.cookie })).json());

    const verlinkt: unknown = await (await u.anfrage(`/api/notizen/${ziel.id}/verlinkt-von`, { cookie: s.cookie })).json();

    expect(verlinkt).toEqual([{ id: leer.notizId, titel: name, art: "mitschrift", sessionId: s.id }]);
    const zip = await u.anfrage(`/api/notizen/${leer.notizId}/obsidian`, { cookie: s.cookie });
    expect(zip.status).toBe(200);
    expect(zip.headers.get("content-disposition")).toContain(encodeURIComponent(`${name}.zip`));
  });
});
