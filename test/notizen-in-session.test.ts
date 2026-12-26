import { afterEach, describe, expect, test } from "vitest";
import { lernzielListeSchema, notizSchema, sessionSchema, type SchrittEingabe } from "../src/shared/schemas";
import { pdfBauen, type TestSeite } from "./pdf";
import { alleEreignisse, hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 103: eigene Notizen in der Session. Siehe 02-datenmodell.md, "Zugriffsregeln": Eigene Notizen liest Turny nur,
// wenn die Person sie im Gespräch schickt. Die Messages-API ist durch Aufnahmen ersetzt.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

/** Eine dichte Skriptseite: 45 Zeilen zu je 100 Zeichen. */
const DICHT = Array.from({ length: 45 }, () => "Kreislauf und Herz. ".repeat(5).trim());

/**
 * Ein Skript mit 34 dichten Seiten, mehr als `ZEICHEN_GANZ`, so holt Turny das Material mit "Suche" und "Seiten lesen".
 * Digoxin steht auf Seite 33.
 */
const SEITEN: TestSeite[] = Array.from({ length: 34 }, (_, i): TestSeite => {
  const nr = i + 1;
  if (nr === 33) return { zeilen: ["Digitalis", "Digoxin hemmt die Na-K-ATPase."] };
  return { zeilen: [`Kapitel ${String(nr)}`, ...DICHT] };
});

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

function absatz(id: string, text: string) {
  return { id, type: "paragraph", props: {}, content: [{ type: "text", text, styles: {} }], children: [] };
}

/** Legt eine eigene Notiz über die API an und schreibt Titel und Text wie der Editor. */
async function notizSchreiben(umgebung: Umgebung, cookie: string, titel: string, text: string) {
  const notiz = notizSchema.parse(await (await umgebung.anfrage("/api/notizen", { cookie, body: {} })).json());
  const gespeichert = await umgebung.anfrage(`/api/notizen/${notiz.id}`, {
    cookie,
    methode: "PATCH",
    body: { titel, inhalt: [absatz("a", text)] },
  });
  expect(gespeichert.ok).toBe(true);
  return notiz.id;
}

async function antworten(umgebung: Umgebung, cookie: string, id: string, eingabe: SchrittEingabe) {
  const antwort = await umgebung.anfrage(`/api/sessions/${id}/turny`, { cookie, body: eingabe });
  expect(antwort.status).toBe(200);
  return alleEreignisse(antwort);
}

describe("Eigene Notizen in der Session", () => {
  test("ohne Schicken sieht Turny keine eigene Notiz, weder im Auftrag noch über die Suche", async () => {
    u = await umgebungErstellen(["plan.sse", "werkzeug-suche.sse", "werkzeug-seiten.sse", "schritt-mit-werkzeugen.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMit(u, cookie, { name: "skript.pdf", daten: pdfBauen(SEITEN) });
    // Turnys Suche in der Aufnahme fragt nach "Digoxin", die Notiz enthält das Wort in Titel und Text.
    await notizSchreiben(u, cookie, "Digoxin Merkzettel", "Digoxin aus meiner Notiz: Fingerhut");
    const vorher = u.api.anfragen.length;

    await antworten(u, cookie, id, { text: "Digoxin kenne ich kaum.", sicherheit: 30 });

    const anfragen = u.api.anfragen.slice(vorher);
    expect(anfragen).toHaveLength(3);
    // Die Suche lief und fand das Skript, also hätte sie auch die Notiz finden können.
    expect(JSON.stringify(anfragen[1])).toContain("[D1 S. 33]");
    for (const a of anfragen) {
      expect(JSON.stringify(a)).not.toContain("Fingerhut");
      expect(JSON.stringify(a)).not.toContain("Merkzettel");
    }
  });

  test("ändert die Person eine geschickte Notiz, liest Turny ab dem nächsten Turn die neue Fassung als Markdown", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-probe-1.sse", "schritt-probe-2.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMit(u, cookie, { name: "skript.txt", daten: "Digoxin hemmt die Na-K-ATPase." });
    const notizId = await notizSchreiben(u, cookie, "Merkzettel", "Digoxin kommt aus dem Fingerhut.");
    const geschickt = await u.anfrage(`/api/sessions/${id}/kontext`, {
      cookie,
      methode: "PUT",
      body: { art: "notiz", id: notizId, zustand: "an" },
    });
    expect(geschickt.status).toBe(200);

    await antworten(u, cookie, id, { text: "Digoxin kenne ich kaum.", sicherheit: 30 });
    expect(JSON.stringify(u.api.anfragen.at(-1))).toContain("Notiz: Merkzettel\\n\\nDigoxin kommt aus dem Fingerhut.");

    const geaendert = await u.anfrage(`/api/notizen/${notizId}`, {
      cookie,
      methode: "PATCH",
      body: { inhalt: [{ ...absatz("a", "Digoxin hemmt die Pumpe."), type: "heading", props: { level: 2 } }] },
    });
    expect(geaendert.ok).toBe(true);
    await antworten(u, cookie, id, { text: "Sie hemmt eine Pumpe.", sicherheit: 70 });
    const naechste = JSON.stringify(u.api.anfragen.at(-1));
    expect(naechste).toContain("Notiz: Merkzettel\\n\\n## Digoxin hemmt die Pumpe.");
    expect(naechste).not.toContain("Fingerhut");
  });
});
