import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, test } from "vitest";
import { alsPerson } from "../src/server/db/client";
import { ZEICHEN_GANZ } from "../src/server/material";
import { gespraechSchema, lernzielListeSchema, sessionSchema, type SchrittEingabe } from "../src/shared/schemas";
import { pdfBauen, type TestSeite } from "./pdf";
import { alleEreignisse, hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung, turnyFragen } from "./umgebung";

// Turny holt Material selbst, Ticket 14. Siehe ADR 0002 und ADR 0004, Ergänzungen vom 09.12.2026, und
// 01-architektur.md, "Material und Suche": Über der Grenze (Ticket 409: Zeichen statt Seiten) bekommt Turny das Inhaltsverzeichnis und die Werkzeuge
// "Suche" und "Seiten lesen". Die Messages-API ist durch Aufnahmen ersetzt.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

/** Was das günstige Modell in `bildseite-beschreibung.sse` antwortet. */
const FRANK_STARLING = "Schema des Frank-Starling-Mechanismus";

/** Eine dichte Skriptseite: 45 Zeilen zu je 100 Zeichen. */
const DICHT = Array.from({ length: 45 }, () => "Kreislauf und Herz. ".repeat(5).trim());

/**
 * Ein Skript mit 34 Seiten. `dicht`: 32 Seiten mit je 4500 Zeichen, zusammen mehr als `ZEICHEN_GANZ`. Sonst kurze Seiten
 * wie Folien. Digoxin steht nur auf Seite 33, Seite 34 ist ein Bild.
 */
function skript(dicht: boolean): TestSeite[] {
  return Array.from({ length: 34 }, (_, i): TestSeite => {
    const nr = i + 1;
    if (nr === 33) return { zeilen: ["Digitalis", "Digoxin hemmt die Na-K-ATPase."] };
    if (nr === 34) return { zeilen: ["EKG"], bild: true };
    return { zeilen: [`Kapitel ${String(nr)}`, ...(dicht ? DICHT : [`Kreislauf und Herz, Abschnitt ${String(nr)}.`])] };
  });
}
const SEITEN = skript(true);
const GLIEDERUNG = [
  { titel: "Grundlagen", seite: 1 },
  { titel: "Digitalis", seite: 33, kinder: [{ titel: "EKG unter Digoxin", seite: 34 }] },
];

/** Eine Person mit einer Session über ein Dokument. Turny plant sie mit plan.sse. */
async function sessionMit(umgebung: Umgebung, cookie: string, datei: { name: string; daten: Uint8Array | string }) {
  const themaId = await themaAnlegen(umgebung, cookie, "Herzinsuffizienz");
  const hochgeladen = await hochladen(umgebung, cookie, themaId, datei);
  const dokumentId = ((await hochgeladen.json()) as { id: string }).id;
  const lernziele = lernzielListeSchema.parse(
    await (
      await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, {
        cookie,
        body: {
          lernziele: [
            { wortlaut: "den Kreislauf beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] },
            { wortlaut: "erklären, wie Digoxin wirkt", denkstufe: "understand", erkennbarAn: "", grundlagen: [0] },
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

/** Der Inhalt aller Werkzeugergebnisse in einer Anfrage an die Messages-API. */
function werkzeugergebnisse(anfrage: unknown): string[] {
  const { messages } = anfrage as { messages: { content: { type: string; content?: unknown }[] }[] };
  return messages.flatMap((m) =>
    m.content.filter((c) => c.type === "tool_result").map((c) => (typeof c.content === "string" ? c.content : JSON.stringify(c.content))),
  );
}

describe(`Über ${String(ZEICHEN_GANZ)} Zeichen holt Turny das Material selbst`, () => {
  test("Inhaltsverzeichnis statt Seiten, Suche und Seiten lesen nur im eigenen Material, Ergebnisse bleiben im Verlauf", async () => {
    u = await umgebungErstellen([
      "bildseite-beschreibung.sse",
      "plan.sse",
      "werkzeug-suche.sse",
      "werkzeug-seiten.sse",
      "schritt-mit-werkzeugen.sse",
      "schritt-probe-2.sse",
    ]);
    // Eine andere Person hat ebenfalls Material über Digoxin.
    const max = await personAnmelden(u, "max");
    await hochladen(u, max, await themaAnlegen(u, max), {
      name: "max.pdf",
      daten: pdfBauen([{ zeilen: ["Digoxin vom Fingerhut, Notizen von Max"] }]),
    });
    const cookie = await personAnmelden(u, "lena");
    // Lena hat Digoxin auch unter "Nicht zugeordnet", im Text und im Namen. Turnys Suche bleibt in der Session (Ticket 82).
    await hochladen(u, cookie, null, { name: "Digoxin Vorrat.pdf", daten: pdfBauen([{ zeilen: ["Digoxin aus dem Vorrat"] }]) });
    const id = await sessionMit(u, cookie, { name: "skript.pdf", daten: pdfBauen(SEITEN, GLIEDERUNG) });
    // Kein Unteragent liest das PDF neu: Ab hier lässt die Ablage keine Datei mehr lesen.
    u.ablage.lesen = () => Promise.reject(new Error("Das PDF darf nach dem Upload niemand mehr lesen"));
    const vorher = u.api.anfragen.length;

    const ereignisse = await antworten(u, cookie, id, { text: "Digoxin kenne ich kaum.", sicherheit: 30 });

    expect(ereignisse.at(-1)).toMatchObject({
      art: "fertig",
      nachricht: { text: expect.stringContaining("Digoxin hemmt die Na-K-ATPase [D1 S. 33]") as unknown },
    });
    // Drei Runden: Suche, Seiten lesen, Antwort. Kein weiterer Aufruf eines Modells.
    expect(u.api.anfragen).toHaveLength(vorher + 3);
    const [erste, zweite, dritte] = u.api.anfragen.slice(vorher);

    // Im Material steht das Inhaltsverzeichnis, keine Seite. Turny darf die Werkzeuge nutzen.
    const material = JSON.stringify(erste);
    expect(material).toContain("Dokument D1: skript.pdf, 34 Seiten");
    expect(material).toContain("S. 33 Digitalis");
    expect(material).toContain("S. 34 EKG unter Digoxin");
    expect(material).not.toContain("Na-K-ATPase");
    expect(erste).toMatchObject({ tool_choice: { type: "auto" } });

    // Die Suche findet Seite 33 des eigenen Skripts, nichts von Max.
    const [suche] = werkzeugergebnisse(zweite);
    expect(suche).toContain("[D1 S. 33 Z2]");
    expect(suche).toContain("Digoxin hemmt die Na-K-ATPase.");
    expect(suche).not.toContain("Fingerhut");
    expect(suche).not.toContain("Vorrat");

    // Seiten lesen gibt den Text mit nummerierten Zeilen (Ticket 132), bei der Seite mit eigenem Bild die Bildbeschreibung dazu.
    const gelesen = werkzeugergebnisse(dritte)[1];
    expect(gelesen).toContain("[D1 S. 33]\nZ1 Digitalis\nZ2 Digoxin hemmt die Na-K-ATPase.");
    expect(gelesen).toContain("[D1 S. 34]\nZ1 EKG");
    expect(gelesen).toContain(`Bildbeschreibung: ${FRANK_STARLING}`);

    // Der nächste Turn hat die Ergebnisse im Verlauf, vor Turnys Antwort. Die Person sieht sie nicht als Nachricht.
    await antworten(u, cookie, id, { text: "Sie hemmt eine Pumpe.", sicherheit: 70 });
    const naechste = JSON.stringify(u.api.anfragen.at(-1));
    const stellen = ["<suchtreffer>\\nSuche nach", "<material>\\nGelesen: D1 S. 33 bis 34", "Digoxin hemmt die Na-K-ATPase [D1 S. 33]"].map(
      (t) => naechste.indexOf(t),
    );
    expect(stellen.every((s) => s > 0)).toBe(true);
    expect([...stellen].sort((a, b) => a - b)).toEqual(stellen);
    const gespraech = gespraechSchema.parse(await (await u.anfrage(`/api/sessions/${id}/gespraech`, { cookie })).json());
    expect(gespraech.nachrichten.map((n) => n.rolle)).toEqual(["turny", "person", "turny", "person", "turny"]);
  });

  test("Turnys Arbeitsschritte kommen im Stream und bleiben an seiner Antwort, Reasoning fehlt ohne Hinweis", async () => {
    // Ticket 77. Die Aufnahmen enthalten kein Reasoning, darum stehen nur Suche und Seiten lesen da.
    u = await umgebungErstellen(["bildseite-beschreibung.sse", "plan.sse", "werkzeug-suche.sse", "werkzeug-seiten.sse", "schritt-mit-werkzeugen.sse"]);
    const cookie = await personAnmelden(u, "theo");
    const id = await sessionMit(u, cookie, { name: "skript.pdf", daten: pdfBauen(SEITEN, GLIEDERUNG) });

    const ereignisse = await antworten(u, cookie, id, { text: "Digoxin kenne ich kaum.", sicherheit: 30 });

    const erwartet = [
      { art: "suche", anfrage: "Digoxin", treffer: 1 },
      { art: "seiten", dokument: "D1", von: 33, bis: 34 },
    ];
    expect(ereignisse.flatMap((e) => (e.art === "arbeitsschritt" ? [e.schritt] : []))).toEqual(erwartet);
    expect(ereignisse.at(-1)).toMatchObject({ art: "fertig", nachricht: { arbeitsschritte: erwartet } });
    const gespraech = gespraechSchema.parse(await (await u.anfrage(`/api/sessions/${id}/gespraech`, { cookie })).json());
    expect(gespraech.nachrichten.at(-1)).toMatchObject({ rolle: "turny", arbeitsschritte: erwartet });
  });

  test("Seiten lesen gibt einen Bereich kurzer Folien in einem Aufruf, ein unbekanntes Kürzel lehnt es ab", async () => {
    u = await umgebungErstellen(["bildseite-beschreibung.sse", "plan.sse", "werkzeug-seiten-viele.sse", "schritt-mit-werkzeugen.sse"]);
    const cookie = await personAnmelden(u, "mira");
    // Seiten 1 bis 20 sind kurze Folien. 30 dichte Seiten dahinter heben das Material über die Grenze.
    const kurz = skript(false);
    const gemischt = [...kurz.slice(0, 20), ...Array.from({ length: 30 }, (): TestSeite => ({ zeilen: DICHT })), ...kurz.slice(20)];
    const id = await sessionMit(u, cookie, { name: "skript.pdf", daten: pdfBauen(gemischt, GLIEDERUNG) });

    await antworten(u, cookie, id, { text: "Wenig.", sicherheit: 30 });

    const [viele, fremd] = werkzeugergebnisse(u.api.anfragen.at(-1));
    expect(viele).toContain("Gelesen: D1 S. 1 bis 20");
    expect(viele).toContain("[D1 S. 12]");
    expect(viele).toContain("[D1 S. 20]");
    expect(viele).not.toContain("Weiter ab");
    expect(fremd).toContain("D9");
    expect(u.api.anfragen.at(-1)).toMatchObject({
      messages: expect.arrayContaining([
        expect.objectContaining({
          role: "user",
          content: expect.arrayContaining([expect.objectContaining({ tool_use_id: "toolu_01Fremd", is_error: true })]) as unknown,
        }),
      ]) as unknown,
    });
  });

  test("Seiten lesen endet an einer Seitengrenze, wenn der Bereich das Zeichenbudget sprengt, und nennt die nächste Seite", async () => {
    u = await umgebungErstellen(["plan.sse", "werkzeug-seiten-viele.sse", "schritt-mit-werkzeugen.sse"]);
    const cookie = await personAnmelden(u, "nora");
    // Jede dichte Seite hat etwa 3 400 Zeichen mit Marke und Zeilennummern, sechs passen in 24 000, die siebte nicht mehr.
    // 40 Seiten liegen zusammen über `ZEICHEN_GANZ`.
    const dicht = Array.from({ length: 40 }, (): TestSeite => ({ zeilen: Array.from({ length: 48 }, (_, z) => `Zeile ${String(z)} Das Herz pumpt Blut durch den Kreislauf und versorgt die Organe.`) }));
    const id = await sessionMit(u, cookie, { name: "dicht.pdf", daten: pdfBauen(dicht, GLIEDERUNG) });

    await antworten(u, cookie, id, { text: "Wenig.", sicherheit: 30 });

    const [gelesen] = werkzeugergebnisse(u.api.anfragen.at(-1));
    expect(gelesen).toContain("Gelesen: D1 S. 1 bis 6");
    expect(gelesen).toContain("[D1 S. 6]");
    expect(gelesen).not.toContain("[D1 S. 7]");
    expect(gelesen).toContain("Weiter ab S. 7");
  });

});

describe("Ticket 400: Seiten für die Frage zum Zusammenhang", () => {
  test("vor der Frage holt der Code die Seite jedes Lernziels in den Verlauf und nennt sie unter Lernziele", async () => {
    u = await umgebungErstellen(["bildseite-beschreibung.sse", "plan.sse", "zusammenhang.sse", "zusammenhang.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMit(u, cookie, { name: "skript.pdf", daten: pdfBauen(SEITEN, GLIEDERUNG) });
    const vorher = u.api.anfragen.length;

    const antwort = await u.anfrage(`/api/sessions/${id}/zusammenhang`, { cookie, methode: "POST" });
    expect(antwort.status).toBe(200);
    await alleEreignisse(antwort);

    const erste = JSON.stringify(u.api.anfragen[vorher]);
    expect(erste).toContain("<material>\\nGelesen: D1 S. 33");
    expect(erste).toContain("Z2 Digoxin hemmt die Na-K-ATPase.");
    // Im JSON steht ein Zeilenumbruch als \\n. Die Seiten stehen in der Zeile des Lernziels.
    expect(erste).toMatch(/L2 \([^)]*\): erklären, wie Digoxin wirkt(?:(?!\\n).)*Seiten: D1 S\. 33/);
  });
});

describe("Kein Wissensgraph", () => {
  test("die Datenbank hat keine Tabelle für Knoten oder Kanten, Turny hat nur Suche und Seiten lesen", async () => {
    u = await umgebungErstellen(["hallo.sse"]);
    // Information_schema zeigt nur Tabellen, auf die die Rolle der App Rechte hat. Das sind alle, die sie nutzt.
    const tabellen = await alsPerson(u.db, randomUUID(), (tx) =>
      tx.execute<{ table_name: string }>(sql`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`),
    );

    expect(tabellen.rows.length).toBeGreaterThan(0);
    expect(tabellen.rows.filter((t) => /graph|knoten|kante|edge|node|relation/i.test(t.table_name))).toEqual([]);
    const cookie = await personAnmelden(u, "olaf");
    await alleEreignisse(await turnyFragen(u, cookie, "Hallo"));
    expect(u.api.anfragen[0]).toMatchObject({ tools: [{ name: "suche" }, { name: "seiten_lesen" }] });
    expect((u.api.anfragen[0] as { tools: unknown[] }).tools).toHaveLength(2);
  });
});

describe(`Bis ${String(ZEICHEN_GANZ)} Zeichen geht das Material ganz mit`, () => {
  test("34 Folien mit wenig Text gehen ganz mit, die Werkzeuge bleiben gesperrt", async () => {
    u = await umgebungErstellen(["bildseite-beschreibung.sse", "plan.sse", "schritt-probe-1.sse"]);
    const cookie = await personAnmelden(u, "ole");
    const id = await sessionMit(u, cookie, { name: "folien.pdf", daten: pdfBauen(skript(false), GLIEDERUNG) });

    await antworten(u, cookie, id, { text: "Wenig.", sicherheit: 30 });

    const anfrage = u.api.anfragen.at(-1);
    expect(JSON.stringify(anfrage)).toContain("[D1 S. 33]\\nZ1 Digitalis\\nZ2 Digoxin hemmt die Na-K-ATPase.");
    expect(anfrage).toMatchObject({ tool_choice: { type: "none" } });
  });

  test("ein Bild, das beim Start fehlt, steht als Vermerk und kommt vor der nächsten Antwort nach (Ticket 800)", async () => {
    // Das Lesen des Bildes auf Seite 34 scheitert beim Upload.
    u = await umgebungErstellen(["ueberlastet.sse", "plan.sse", "schritt-probe-1.sse", "schritt-probe-2.sse"]);
    const cookie = await personAnmelden(u, "ida");
    const id = await sessionMit(u, cookie, { name: "folien.pdf", daten: pdfBauen(skript(false), GLIEDERUNG) });

    await antworten(u, cookie, id, { text: "Wenig.", sicherheit: 30 });
    expect(JSON.stringify(u.api.anfragen.at(-1))).toContain("[D1 S. 34]\\nZ1 EKG\\nBildbeschreibung fehlt");

    const { dokumentId, personId } = u.auftraege.at(-1) ?? { dokumentId: "", personId: "" };
    await alsPerson(u.db, personId, (tx) =>
      tx.execute(sql`INSERT INTO bildbeschreibung (person_id, dokument_id, nr, art, text) VALUES (${personId}, ${dokumentId}, 34, 'beschreibung', ${FRANK_STARLING})`),
    );
    await antworten(u, cookie, id, { text: "Sie hemmt eine Pumpe.", sicherheit: 70 });
    const naechste = JSON.stringify(u.api.anfragen.at(-1));
    expect(naechste).toContain(`Jetzt gelesene Bilder: D1\\n\\n[D1 S. 34]\\nBildbeschreibung: ${FRANK_STARLING}`);
    expect(naechste.indexOf("Jetzt gelesene Bilder")).toBeLessThan(naechste.indexOf("Sie hemmt eine Pumpe."));
  });

  test("die Werkzeuge stehen in der Anfrage, gesperrt", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-probe-1.sse"]);
    const cookie = await personAnmelden(u, "nina");
    const id = await sessionMit(u, cookie, { name: "skript.txt", daten: "Digoxin hemmt die Na-K-ATPase." });

    await antworten(u, cookie, id, { text: "Wenig.", sicherheit: 30 });

    const anfrage = u.api.anfragen.at(-1);
    expect(JSON.stringify(anfrage)).toContain("[D1 S. 1]\\nZ1 Digoxin hemmt die Na-K-ATPase.");
    expect(anfrage).toMatchObject({ tool_choice: { type: "none" }, tools: [{ name: "suche" }, { name: "seiten_lesen" }] });
  });
});
