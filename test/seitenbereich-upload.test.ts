import { afterEach, describe, expect, test } from "vitest";
import { seitenLesen } from "../src/server/dokumente/seiten";
import { pdfSchneiden } from "../src/shared/pdf-schneiden";
import { dokumentInhaltSchema, dokumentSchema, fehlerSchema, suchergebnisSchema } from "../src/shared/schemas";
import { materialWerkzeuge } from "../src/server/material-werkzeuge";
import { pdfBauen } from "./pdf";
import { hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 66: Upload eines Seitenbereichs. Der Browser schickt die geschnittene Datei mit der ersten Seite im Original
// und den Seiten mit eigenem Bild. Siehe 02-datenmodell.md, "Dokumente in einer Session".

let u: Umgebung;
afterEach(async () => {
  await u.schliessen();
});

/** Was das günstige Modell in `bildseite-beschreibung.sse` als Beschreibung antwortet. */
const FRANK_STARLING = "Schema des Frank-Starling-Mechanismus: Mehr Vorlast dehnt die Kammer, das Schlagvolumen steigt.";

/** Seiten 22 bis 24 eines Skripts mit 40 Seiten, auf Seite n steht "Kapitel n, Herz und Kreislauf", Seite 23 hat ein eigenes Bild. */
async function seiten22bis24(): Promise<Uint8Array> {
  const ganz = pdfBauen(Array.from({ length: 40 }, (_, i) => ({ zeilen: [`Kapitel ${String(i + 1)}, Herz und Kreislauf`], ...(i === 22 ? { bild: true } : {}) })));
  return pdfSchneiden(ganz, [22, 23, 24]);
}

describe("Seitenbereich hochladen", () => {
  test("das Dokument speichert die erste Seite im Original, Seiten und Inhaltsverzeichnis zählen wie das Original", async () => {
    u = await umgebungErstellen(["bildseite-beschreibung.sse"]);
    const cookie = await personAnmelden(u, "bereich");
    const themaId = await themaAnlegen(u, cookie);

    const antwort = await hochladen(u, cookie, themaId, { name: "skript.pdf", daten: await seiten22bis24() }, true, {
      ersteSeite: "22",
      bildseiten: "[23]",
    });
    expect(antwort.status).toBe(201);
    const d = dokumentSchema.parse(await antwort.json());
    expect([d.seitenzahl, d.ersteSeite]).toEqual([3, 22]);

    const inhalt = dokumentInhaltSchema.parse(await (await u.anfrage(`/api/dokumente/${d.id}`, { cookie })).json());
    expect(inhalt.dokument.ersteSeite).toBe(22);
    expect(inhalt.seiten.map((s) => [s.nr, s.text, s.bildlastig])).toEqual([
      [22, "Kapitel 22, Herz und Kreislauf", false],
      [23, "Kapitel 23, Herz und Kreislauf", true],
      [24, "Kapitel 24, Herz und Kreislauf", false],
    ]);
    expect(inhalt.inhaltsverzeichnis.map((e) => [e.titel, e.seite])).toEqual([
      ["Kapitel 22, Herz und Kreislauf", 22],
      ["Kapitel 23, Herz und Kreislauf", 23],
      ["Kapitel 24, Herz und Kreislauf", 24],
    ]);

    // Die Bildbeschreibung gehört zu Seite 23 im Original, das Modell sah das Bild der zweiten Seite der Datei.
    const personId = u.auftraege.at(-1)?.personId ?? "";
    const gelesen = await seitenLesen(u.db, personId, d.id, [22, 23, 24]);
    expect(gelesen.map((s) => [s.nr, s.bildbeschreibung?.text ?? null])).toEqual([
      [22, null],
      [23, FRANK_STARLING],
      [24, null],
    ]);
    expect(JSON.stringify(u.api.anfragen[0])).toContain("Kapitel 23");
  });

  // Ticket 629
  test("einzelne Seiten mit Lücken zählen überall wie im Original", async () => {
    u = await umgebungErstellen(["bildseite-beschreibung.sse"]);
    const cookie = await personAnmelden(u, "luecken");
    const themaId = await themaAnlegen(u, cookie);
    const ganz = pdfBauen(Array.from({ length: 12 }, (_, i) => ({ zeilen: [`Kapitel ${String(i + 1)}, Herz und Kreislauf`], ...(i === 6 ? { bild: true } : {}) })));
    const antwort = await hochladen(u, cookie, themaId, { name: "skript.pdf", daten: await pdfSchneiden(ganz, [3, 7, 12]) }, true, {
      ersteSeite: "3",
      originalseiten: "[3,7,12]",
      bildseiten: "[7]",
    });
    expect(antwort.status).toBe(201);
    const d = dokumentSchema.parse(await antwort.json());
    expect([d.seitenzahl, d.ersteSeite, d.originalseiten]).toEqual([3, 3, [3, 7, 12]]);

    const personId = u.auftraege.at(-1)?.personId ?? "";
    const gelesen = await seitenLesen(u.db, personId, d.id, [3, 4, 7, 12]);
    expect(gelesen.map((s) => [s.nr, s.text, s.bildbeschreibung?.text ?? null])).toEqual([
      [3, "Kapitel 3, Herz und Kreislauf", null],
      [7, "Kapitel 7, Herz und Kreislauf", FRANK_STARLING],
      [12, "Kapitel 12, Herz und Kreislauf", null],
    ]);
    expect(JSON.stringify(u.api.anfragen[0])).toContain("Kapitel 7");
  });

  test("ohne Angabe ist die erste Seite 1", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "ganz");
    const themaId = await themaAnlegen(u, cookie);
    const antwort = await hochladen(u, cookie, themaId, { name: "skript.pdf", daten: pdfBauen([{ zeilen: ["Eins"] }]) });
    expect(dokumentSchema.parse(await antwort.json()).ersteSeite).toBe(1);
  });

  test("eine ungültige erste Seite oder Bildseiten ausserhalb des Bereichs lehnt der Server ab", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "ungueltig");
    const themaId = await themaAnlegen(u, cookie);
    const datei = { name: "skript.pdf", daten: await seiten22bis24() };
    const ungueltig: Record<string, string>[] = [
      { ersteSeite: "0" },
      { ersteSeite: "2.5" },
      { ersteSeite: "22", bildseiten: "[25]" },
      { ersteSeite: "22", bildseiten: "kein json" },
      // Ticket 629: zu wenige Seiten, nicht aufsteigend, andere erste Seite, Bildseite in einer Lücke.
      { ersteSeite: "22", originalseiten: "[22,30]" },
      { ersteSeite: "22", originalseiten: "[22,31,30]" },
      { ersteSeite: "22", originalseiten: "[23,30,31]" },
      { ersteSeite: "22", originalseiten: "[22,30,31]", bildseiten: "[23]" },
    ];
    for (const felder of ungueltig) {
      const antwort = await hochladen(u, cookie, themaId, datei, true, felder);
      expect(antwort.status).toBe(400);
      expect(fehlerSchema.parse(await antwort.json()).code).toBe("ungueltige_eingabe");
    }
    const text = await hochladen(u, cookie, themaId, { name: "notiz.txt", daten: "Notiz" }, true, { ersteSeite: "3" });
    expect(text.status).toBe(400);
  });

  test("Suche und Seiten lesen nennen die Seiten des Originals, ein Treffer im Namen zeigt auf die erste Seite", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "fundstellen");
    const themaId = await themaAnlegen(u, cookie);
    const antwort = await hochladen(u, cookie, themaId, { name: "skript.pdf", daten: await seiten22bis24() }, true, {
      ersteSeite: "22",
      bildseiten: "[]",
    });
    const d = dokumentSchema.parse(await antwort.json());
    const personId = u.auftraege.at(-1)?.personId ?? "";

    const suche = async (q: string) =>
      suchergebnisSchema.parse(await (await u.anfrage(`/api/suche?${new URLSearchParams({ q }).toString()}`, { cookie })).json())
        .treffer;
    expect((await suche("Kapitel 23")).find((t) => t.fundort === "inhalt")?.seite).toBe(23);
    expect((await suche("skript")).find((t) => t.fundort === "name")?.seite).toBe(22);

    const werkzeuge = materialWerkzeuge(u.db, personId, [{ kurz: "D1", id: d.id, art: "pdf" }], null, { wo: "in dieser Session" });
    const { text } = await werkzeuge.seitenLesen({ dokument: "D1", von: 23, bis: 24 });
    expect(text).toContain("Gelesen: D1 S. 23 bis 24");
    expect(text).toContain("[D1 S. 23]");
  });
});

