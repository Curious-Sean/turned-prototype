import { afterEach, describe, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import {
  gespraechSchema,
  inhaltEintragSchema,
  kontextSchema,
  lernzielListeSchema,
  sessionSchema,
  themaSchema,
  type KontextAendern,
  type SchrittEingabe,
} from "../src/shared/schemas";
import { alleEreignisse, hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Kompaktierung in der Session (Ticket 34) und die Schalter für das, was Turny liest (Ticket 174). Siehe 01-architektur.md, "Kompaktierung", und
// 03-lernablauf.md, "Kontext abwählen". Die Kompaktierung selbst prüft kompaktierung.test.ts am Gateway; hier geht es
// darum, dass die Session sie auslöst, festhält und das volle Protokoll behält.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

const ZUSAMMENFASSUNG = "Die Person hat die Vorlast als Füllung des Ventrikels erklärt. Offen ist die Nachlast.";
/** Rund 25 000 Tokens in der Schätzung des Gateways, 4 Zeichen pro Token. */
const LANG = "Herz ".repeat(20_000);

async function sessionMitPlan(umgebung: Umgebung, cookie: string) {
  const themaId = await themaAnlegen(umgebung, cookie, "Herzinsuffizienz");
  const hochgeladen = await hochladen(umgebung, cookie, themaId, { name: "skript.txt", daten: "ACE-Hemmer senken die Nachlast." });
  const dokumentId = ((await hochgeladen.json()) as { id: string }).id;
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
    body: { themaId, dokumentIds: [dokumentId], lernzielIds: lernziele.map((l) => l.id) },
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

/** Ein langes älteres Gespräch, direkt in der Datenbank, und ein gemeldeter Stand von `tokens` Eingabe-Tokens. */
async function langesGespraech(umgebung: Umgebung, id: string, tokens: number) {
  await umgebung.alsVerwaltung(
    `INSERT INTO nachricht (person_id, session_id, rolle, text)
       SELECT person_id, id, 'person', 'Erklär mir die Vorlast. ${LANG}' FROM session WHERE id = '${id}';
     INSERT INTO nachricht (person_id, session_id, rolle, text)
       SELECT person_id, id, 'turny', 'Die Vorlast ist die Füllung des Ventrikels.' FROM session WHERE id = '${id}';
     INSERT INTO tokenverbrauch (person_id, anbieter, modell, zweck, eingabe_tokens, kosten_dollar, session_id)
       SELECT person_id, 'anthropic', 'claude-opus-5-5', 'gespraech', ${String(tokens)}, 0, id FROM session WHERE id = '${id}';`,
  );
}

function anfrage(umgebung: Umgebung, nr: number): string {
  return JSON.stringify(umgebung.api.anfragen[nr]);
}

describe("Kompaktierung in der Session", () => {
  test("ab 170 000 Tokens fasst das Lehrmodell den älteren Teil zusammen, das volle Protokoll bleibt", async () => {
    u = await umgebungErstellen(["plan.sse", "zusammenfassung.sse", "schritt-probe-1.sse", "schritt-probe-2.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);
    await langesGespraech(u, id, 170_000);

    await antworten(u, cookie, id, { text: "Den Kreislauf grob.", sicherheit: 50 });

    expect(anfrage(u, 1)).toContain("Protokoll des älteren Teils");
    expect(anfrage(u, 1)).toContain("Erklär mir die Vorlast.");
    expect(anfrage(u, 2)).toContain(ZUSAMMENFASSUNG);
    expect(anfrage(u, 2)).not.toContain("Herz Herz Herz");
    expect(anfrage(u, 2)).toContain("Den Kreislauf grob.");

    // Das volle Protokoll bleibt: Die Person sieht ihr Gespräch unverändert.
    const gespraech = gespraechSchema.parse(await (await u.anfrage(`/api/sessions/${id}/gespraech`, { cookie })).json());
    expect(gespraech.nachrichten[0]?.text).toContain("Erklär mir die Vorlast. Herz Herz");

    // Der nächste Turn beginnt mit dem kompaktierten Verlauf, ohne neue Zusammenfassung.
    await antworten(u, cookie, id, { text: "Die Nachlast.", sicherheit: 90 });
    expect(u.api.anfragen).toHaveLength(4);
    expect(anfrage(u, 3)).toContain(ZUSAMMENFASSUNG);
    expect(anfrage(u, 3)).not.toContain("Herz Herz Herz");
    expect(anfrage(u, 3)).toContain("Den Kreislauf grob.");
  });

  test("eine falsche Antwort der Person bleibt im Wortlaut, der Rest wird zusammengefasst", async () => {
    u = await umgebungErstellen(["plan.sse", "zusammenfassung.sse", "schritt-probe-1.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);
    const FALSCH = "Die Vorlast ist der Druck in der Aorta.";
    await u.alsVerwaltung(
      `WITH n AS (
         INSERT INTO nachricht (person_id, session_id, rolle, text)
           SELECT person_id, id, 'person', '${FALSCH}' FROM session WHERE id = '${id}' RETURNING id, person_id, session_id, text)
       INSERT INTO versuch (person_id, session_id, schritt_id, art, frage, antwort, antwort_nachricht_id, ergebnis, beantwortet_am, abgeschlossen)
         SELECT n.person_id, n.session_id, (SELECT id FROM schritt WHERE session_id = n.session_id ORDER BY nr LIMIT 1),
                'lernzielfrage', 'Was ist die Vorlast?', n.text, n.id, 'falsch', now(), true FROM n;`,
    );
    await langesGespraech(u, id, 170_000);

    await antworten(u, cookie, id, { text: "Den Kreislauf grob.", sicherheit: 50 });

    expect(anfrage(u, 1)).toContain(`[Person, bleibt im Wortlaut]\\n${FALSCH}`);
    expect(anfrage(u, 1)).toContain("[Person]\\nErklär mir die Vorlast.");
    expect(anfrage(u, 2)).toContain(FALSCH);
    expect(anfrage(u, 2)).toContain(ZUSAMMENFASSUNG);
    expect(anfrage(u, 2)).not.toContain("Herz Herz Herz");
  });

  test("unter 170 000 Tokens geht das Gespräch ganz mit", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-probe-1.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);
    await langesGespraech(u, id, 169_999);

    await antworten(u, cookie, id, { text: "Den Kreislauf grob.", sicherheit: 50 });

    expect(u.api.anfragen).toHaveLength(2);
    expect(anfrage(u, 1)).toContain("Herz Herz Herz");
  });
});

async function kontext(umgebung: Umgebung, cookie: string, id: string) {
  const antwort = await umgebung.anfrage(`/api/sessions/${id}/kontext`, { cookie });
  expect(antwort.status).toBe(200);
  return kontextSchema.parse(await antwort.json());
}

async function schalten(umgebung: Umgebung, cookie: string, id: string, body: KontextAendern) {
  return umgebung.anfrage(`/api/sessions/${id}/kontext`, { cookie, methode: "PUT", body });
}

/** Das erste Dokument der Session. */
async function erstesDokument(umgebung: Umgebung, cookie: string, id: string) {
  const d = (await kontext(umgebung, cookie, id)).dokumente[0];
  if (!d) throw new Error("Session ohne Dokument");
  return d;
}

describe("Kompaktierung bei abgewähltem Material", () => {
  test("sie läuft trotzdem, fasst den vollen Verlauf zusammen, und das Material bleibt danach weg", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-probe-1.sse", "zusammenfassung.sse", "schritt-probe-2.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);
    await antworten(u, cookie, id, { text: "Den Kreislauf grob.", sicherheit: 50 });
    const d1 = await erstesDokument(u, cookie, id);
    expect((await schalten(u, cookie, id, { art: "dokument", id: d1.id, zustand: "aus" })).status).toBe(200);
    await langesGespraech(u, id, 170_000);

    await antworten(u, cookie, id, { text: "Die Nachlast.", sicherheit: 90 });

    expect(anfrage(u, 2)).toContain("Protokoll des älteren Teils");
    expect(anfrage(u, 2)).toContain("Z1 ACE-Hemmer senken die Nachlast.");
    expect(anfrage(u, 3)).toContain(ZUSAMMENFASSUNG);
    expect(anfrage(u, 3)).not.toContain("Z1 ACE-Hemmer senken die Nachlast.");
    expect(anfrage(u, 3)).toContain("Die Nachlast.");
  });
});

describe("Was Turny in der Session liest", () => {
  test("zeigt Dokumente, Mitschrift und Füllstand, standardmässig ist alles an", async () => {
    u = await umgebungErstellen(["plan.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);
    expect(await kontext(u, cookie, id)).toMatchObject({
      tokens: null,
      grenze: 170_000,
      mitschriftAn: true,
      dokumente: [{ kurz: "D1", dateiname: "skript.txt", an: true, hinzugefuegt: false }],
      notizen: [],
    });

    await langesGespraech(u, id, 75_600);
    expect((await kontext(u, cookie, id)).tokens).toBe(75_600);
  });

  test("ein ausgeschaltetes Dokument fehlt, wieder an steht es an derselben Stelle", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-probe-1.sse", "schritt-probe-2.sse", "schritt-vermutung.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);
    await antworten(u, cookie, id, { text: "Den Kreislauf grob.", sicherheit: 50 });
    expect(anfrage(u, 1)).toContain("Z1 ACE-Hemmer senken die Nachlast.");
    const d1 = await erstesDokument(u, cookie, id);

    await schalten(u, cookie, id, { art: "dokument", id: d1.id, zustand: "aus" });
    expect((await kontext(u, cookie, id)).dokumente[0]?.an).toBe(false);
    await antworten(u, cookie, id, { text: "Die Nachlast.", sicherheit: 90 });
    expect(anfrage(u, 2)).not.toContain("Z1 ACE-Hemmer senken die Nachlast.");
    expect(anfrage(u, 2)).toContain("Den Kreislauf grob.");

    await schalten(u, cookie, id, { art: "dokument", id: d1.id, zustand: "an" });
    await antworten(u, cookie, id, { text: "Weiss ich nicht.", sicherheit: null });
    const material = anfrage(u, 3).indexOf("Z1 ACE-Hemmer senken die Nachlast.");
    expect(material).toBeGreaterThan(-1);
    expect(material).toBeLessThan(anfrage(u, 3).indexOf("Den Kreislauf grob."));
  });

  test("Dokument hinzufügen: Turny liest es ab dem nächsten Turn, Entfernen nimmt es heraus", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-probe-1.sse", "schritt-probe-2.sse", "schritt-vermutung.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);
    await antworten(u, cookie, id, { text: "Den Kreislauf grob.", sicherheit: 50 });
    const anderes = await themaAnlegen(u, cookie, "Niere");
    const hochgeladen = await hochladen(u, cookie, anderes, { name: "niere.txt", daten: "Die Niere filtert das Blut." });
    const neu = ((await hochgeladen.json()) as { id: string }).id;

    expect((await schalten(u, cookie, id, { art: "dokument", id: neu, zustand: "an" })).status).toBe(200);
    expect((await kontext(u, cookie, id)).dokumente).toMatchObject([
      { kurz: "D1", hinzugefuegt: false },
      { kurz: "D2", dateiname: "niere.txt", an: true, hinzugefuegt: true },
    ]);
    await antworten(u, cookie, id, { text: "Die Nachlast.", sicherheit: 90 });
    expect(anfrage(u, 2)).toContain("[D2 S. 1]");
    expect(anfrage(u, 2)).toContain("Die Niere filtert das Blut.");

    await schalten(u, cookie, id, { art: "dokument", id: neu, zustand: "entfernt" });
    expect((await kontext(u, cookie, id)).dokumente.map((d) => d.kurz)).toEqual(["D1"]);
    await antworten(u, cookie, id, { text: "Weiss ich nicht.", sicherheit: null });
    expect(anfrage(u, 3)).not.toContain("Die Niere filtert das Blut.");
    expect(anfrage(u, 3)).toContain("Z1 ACE-Hemmer senken die Nachlast.");
  });

  test("Ticket 255: Liegt ein Dokument im Papierkorb, behalten die anderen ihr Kürzel und damit Belege und Farbe", async () => {
    u = await umgebungErstellen(["plan.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);
    const anderes = await themaAnlegen(u, cookie, "Niere");
    const hochgeladen = await hochladen(u, cookie, anderes, { name: "niere.txt", daten: "Die Niere filtert das Blut." });
    const neu = ((await hochgeladen.json()) as { id: string }).id;
    await schalten(u, cookie, id, { art: "dokument", id: neu, zustand: "an" });
    const d1 = await erstesDokument(u, cookie, id);

    const geloescht = await u.anfrage(`/api/dokumente/${d1.id}`, { cookie, methode: "DELETE" });
    expect(geloescht.ok).toBe(true);

    expect((await kontext(u, cookie, id)).dokumente).toMatchObject([{ kurz: "D2", dateiname: "niere.txt" }]);
  });

  test("Ticket 275: Nach dem endgültigen Löschen behalten die übrigen Dokumente ihr Kürzel, ein neues bekommt ein nie vergebenes", async () => {
    u = await umgebungErstellen(["plan.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);
    const anderes = await themaAnlegen(u, cookie, "Niere");
    const dazu = async (name: string) => {
      const hochgeladen = await hochladen(u as Umgebung, cookie, anderes, { name, daten: `Inhalt von ${name}.` });
      const neu = ((await hochgeladen.json()) as { id: string }).id;
      expect((await schalten(u as Umgebung, cookie, id, { art: "dokument", id: neu, zustand: "an" })).ok).toBe(true);
      return neu;
    };
    const endgueltig = async (dokumentId: string) => {
      expect((await (u as Umgebung).anfrage(`/api/dokumente/${dokumentId}`, { cookie, methode: "DELETE" })).ok).toBe(true);
      expect((await (u as Umgebung).anfrage("/api/papierkorb", { cookie, methode: "DELETE" })).status).toBe(204);
    };
    const d1 = await erstesDokument(u, cookie, id);
    await dazu("niere.txt");
    const d3 = await dazu("leber.txt");

    await endgueltig(d1.id);
    expect((await kontext(u, cookie, id)).dokumente).toMatchObject([
      { kurz: "D2", dateiname: "niere.txt" },
      { kurz: "D3", dateiname: "leber.txt" },
    ]);

    // D3 ist weg. Ein Beleg [D3 S. 1] in einer alten Nachricht darf nicht auf das nächste Dokument zeigen.
    await endgueltig(d3);
    await dazu("milz.txt");
    expect((await kontext(u, cookie, id)).dokumente).toMatchObject([
      { kurz: "D2", dateiname: "niere.txt" },
      { kurz: "D4", dateiname: "milz.txt" },
    ]);
  });

  test("eine eigene Notiz liest Turny in der aktuellen Fassung, bis die Person sie ausschaltet", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-probe-1.sse", "schritt-probe-2.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);
    const notizId = randomUUID();
    await u.alsVerwaltung(
      `INSERT INTO notiz (id, person_id, titel, markdown) SELECT '${notizId}', person_id, 'Merkzettel', 'Nachlast heisst Afterload.' FROM session WHERE id = '${id}';`,
    );
    expect((await schalten(u, cookie, id, { art: "notiz", id: notizId, zustand: "an" })).status).toBe(200);
    expect((await kontext(u, cookie, id)).notizen).toEqual([{ id: notizId, titel: "Merkzettel", an: true }]);
    await antworten(u, cookie, id, { text: "Den Kreislauf grob.", sicherheit: 50 });
    expect(anfrage(u, 1)).toContain("<notizen>\\nNotiz: Merkzettel\\n\\nNachlast heisst Afterload.");

    await schalten(u, cookie, id, { art: "notiz", id: notizId, zustand: "aus" });
    await antworten(u, cookie, id, { text: "Die Nachlast.", sicherheit: 90 });
    expect(anfrage(u, 2)).not.toContain("Nachlast heisst Afterload.");
  });

  test("Turny liest die Mitschrift der Session, ausser ihr Schalter ist aus", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-probe-1.sse", "schritt-probe-2.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);
    await u.alsVerwaltung(
      `WITH m AS (INSERT INTO mitschrift (person_id, session_id) SELECT person_id, id FROM session WHERE id = '${id}' RETURNING id, person_id)
       INSERT INTO notiz (person_id, mitschrift_id, inhalt)
         SELECT person_id, id, '[{"id":"f","type":"mitschriftAbschnitt","props":{"abschnitt":"fakten"},"children":[]},
           {"id":"p","type":"paragraph","props":{},"content":[{"type":"text","text":"Die Vorlast ist die Füllung.","styles":{}}],"children":[]}]'::jsonb
         FROM m;`,
    );
    await antworten(u, cookie, id, { text: "Den Kreislauf grob.", sicherheit: 50 });
    expect(anfrage(u, 1)).toContain("<mitschriften>");
    expect(anfrage(u, 1)).toContain("Die Vorlast ist die Füllung.");

    await schalten(u, cookie, id, { art: "mitschrift", zustand: "aus" });
    expect((await kontext(u, cookie, id)).mitschriftAn).toBe(false);
    await antworten(u, cookie, id, { text: "Die Nachlast.", sicherheit: 90 });
    expect(anfrage(u, 2)).not.toContain("Die Vorlast ist die Füllung.");
  });

  test("ist der Rahmen aus, fehlen seine Felder, Thema und Materialtreue bleiben", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-probe-1.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);
    const { themaId } = sessionSchema.parse(await (await u.anfrage(`/api/sessions/${id}`, { cookie })).json());
    const geaendert = await u.anfrage(`/api/themen/${themaId ?? ""}`, {
      cookie,
      methode: "PATCH",
      body: { rahmen: { weglassen: "Keine Pharmakologie." }, rahmenAn: false },
    });
    expect(themaSchema.parse(await geaendert.json()).rahmenAn).toBe(false);

    await antworten(u, cookie, id, { text: "Den Kreislauf grob.", sicherheit: 50 });
    expect(anfrage(u, 1)).not.toContain("Keine Pharmakologie.");
    expect(anfrage(u, 1)).toContain("Thema: Herzinsuffizienz");
    expect(anfrage(u, 1)).toContain("Materialtreue: strikt");
  });

  test("Turny bekommt nur die Anleitungen der gewählten Fachzeichen, Formeln immer (Ticket 555)", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-probe-1.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);
    const { themaId } = sessionSchema.parse(await (await u.anfrage(`/api/sessions/${id}`, { cookie })).json());
    await u.anfrage(`/api/themen/${themaId ?? ""}`, { cookie, methode: "PATCH", body: { fachzeichen: ["noten"] } });

    await antworten(u, cookie, id, { text: "Den Kreislauf grob.", sicherheit: 50 });
    expect(anfrage(u, 1)).toContain("```math");
    expect(anfrage(u, 1)).toContain("```abc");
    expect(anfrage(u, 1)).not.toContain("```smiles");
  });

  test("einer fremden Session lässt sich nichts schalten", async () => {
    u = await umgebungErstellen(["plan.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);
    const d1 = await erstesDokument(u, cookie, id);
    const fremd = await personAnmelden(u, "mara");
    expect((await schalten(u, fremd, id, { art: "dokument", id: d1.id, zustand: "aus" })).status).toBe(404);
    expect((await kontext(u, cookie, id)).dokumente[0]?.an).toBe(true);
  });
});

describe("Mitschrift einer anderen Session (Ticket 200)", () => {
  /** Eine Session ohne Thema mit einer Mitschrift, wie die Person sie schreibt. Gibt Session und Mitschrift zurück. */
  async function andereSessionMitMitschrift(umgebung: Umgebung, cookie: string, markdown: string) {
    const hochgeladen = await hochladen(umgebung, cookie, null, { name: "vorlast.txt", daten: "Die Vorlast füllt den Ventrikel." });
    const dokument = ((await hochgeladen.json()) as { id: string }).id;
    const gestartet = await umgebung.anfrage("/api/sessions", { cookie, body: { themaId: null, schwerpunkt: "Vorlast", dokumentIds: [dokument] } });
    const { id } = sessionSchema.parse(await gestartet.json());
    expect((await umgebung.anfrage(`/api/sessions/${id}/mitschrift`, { cookie, methode: "PATCH", body: { markdown } })).ok).toBe(true);
    const mitschriften = inhaltEintragSchema.array().parse(await (await umgebung.anfrage("/api/inhalte/mitschriften", { cookie })).json());
    const mitschrift = mitschriften.find((m) => m.sessionId === id);
    if (!mitschrift) throw new Error("Mitschrift fehlt unter Inhalte");
    return { session: id, mitschrift: mitschrift.id };
  }

  const MITSCHRIFT = "## Konzepte\n\n### Vorlast\n- Füllung des Ventrikels am Ende der Diastole";

  test("behalten beim Löschen ihrer Session: hinzugefügt liest Turny sie, abgeschaltet nicht", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-probe-1.sse", "schritt-probe-2.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);
    const andere = await andereSessionMitMitschrift(u, cookie, MITSCHRIFT);
    expect((await u.anfrage(`/api/sessions/${andere.session}`, { cookie, methode: "DELETE", body: {} })).status).toBe(204);

    expect((await schalten(u, cookie, id, { art: "andere_mitschrift", id: andere.mitschrift, zustand: "an" })).status).toBe(200);
    expect((await kontext(u, cookie, id)).mitschriften).toEqual([{ id: andere.mitschrift, titel: "Vorlast", an: true }]);
    await antworten(u, cookie, id, { text: "Den Kreislauf grob.", sicherheit: 50 });
    expect(anfrage(u, 1)).toContain("Füllung des Ventrikels am Ende der Diastole");

    await schalten(u, cookie, id, { art: "andere_mitschrift", id: andere.mitschrift, zustand: "aus" });
    await antworten(u, cookie, id, { text: "Die Nachlast.", sicherheit: 90 });
    expect(anfrage(u, 2)).not.toContain("Füllung des Ventrikels am Ende der Diastole");
  });

  test("geht sie in den Papierkorb, fällt sie aus der Session, und hinzufügen lässt sie sich dann nicht", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-probe-1.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);
    const andere = await andereSessionMitMitschrift(u, cookie, MITSCHRIFT);
    await schalten(u, cookie, id, { art: "andere_mitschrift", id: andere.mitschrift, zustand: "an" });

    expect((await u.anfrage(`/api/sessions/${andere.session}`, { cookie, methode: "DELETE", body: { mitschrift: true } })).status).toBe(204);

    expect((await kontext(u, cookie, id)).mitschriften).toEqual([]);
    await antworten(u, cookie, id, { text: "Den Kreislauf grob.", sicherheit: 50 });
    expect(anfrage(u, 1)).not.toContain("Füllung des Ventrikels");
    expect((await schalten(u, cookie, id, { art: "andere_mitschrift", id: andere.mitschrift, zustand: "an" })).status).toBe(404);
  });
});
