import { afterEach, describe, expect, test } from "vitest";
import { belegeLesen } from "../src/shared/antwort";
import { dokumentSchema } from "../src/shared/schemas";
import { trefferZeilen } from "../src/shared/seitentext";
import { materialWerkzeuge } from "../src/server/material-werkzeuge";
import { pdfBauen } from "./pdf";
import { hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 410: Ein Suchtreffer nennt die Zeilen, in denen er steht, wie "Seiten lesen" sie nummeriert.

let u: Umgebung;
afterEach(async () => {
  await (u as Umgebung | undefined)?.schliessen();
  u = undefined as unknown as Umgebung;
});

describe("trefferZeilen", () => {
  const text = "Erste\nZweite Zeile\n\nVierte mit Digoxin\nFuenfte\nSechste";

  test("Trefferzeile mit je einer Nachbarzeile davor und danach, eine leere Nachbarzeile zählt mit und fällt weg", () => {
    const von = text.indexOf("Digoxin");
    const r = trefferZeilen(text, von, von + "Digoxin".length);
    expect(r.zeilen).toEqual({ von: 4, bis: 4 });
    expect(r.text).toBe("Z4 Vierte mit Digoxin\nZ5 Fuenfte");
  });

  test("ein Treffer über zwei Zeilen nennt beide, am Seitenrand fehlt die Nachbarzeile", () => {
    const r = trefferZeilen(text, 0, text.indexOf("Zweite") + 3);
    expect(r.zeilen).toEqual({ von: 1, bis: 2 });
    expect(r.text).toBe("Z1 Erste\nZ2 Zweite Zeile");
  });
});

describe("Suche als Werkzeug", () => {
  test("ein PDF-Treffer nennt Seite und Zeilen wie Seiten lesen, die Marke ist eine gültige Fundstelle", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "trefferzeilen");
    const themaId = await themaAnlegen(u, cookie);
    const pdf = pdfBauen([
      { zeilen: ["Einleitung"] },
      { zeilen: ["Vorspann", "Allgemeines", "Digoxin hemmt die Na-K-ATPase", "Folgezeile", "Ende"] },
    ]);
    const antwort = await hochladen(u, cookie, themaId, { name: "skript.pdf", daten: pdf });
    const d = dokumentSchema.parse(await antwort.json());
    const personId = u.auftraege.at(-1)?.personId ?? "";
    const gelesen: [string, number[]][] = [];
    const werkzeuge = materialWerkzeuge(u.db, personId, [{ kurz: "D1", id: d.id, art: "pdf" }], null, {
      wo: "in dieser Session",
      gelesen: (x, nummern) => gelesen.push([x.kurz, nummern]),
    });

    const { text } = await werkzeuge.suche("Digoxin");
    const marke = /^\[D1 S\. 2 [^\]]+\]/m.exec(text)?.[0] ?? "";
    expect(marke).not.toBe("");
    expect(belegeLesen(marke)?.[0]?.zeilen).toEqual({ von: 3, bis: 3 });
    expect(text).toContain("Z2 Allgemeines\nZ3 Digoxin hemmt die Na-K-ATPase\nZ4 Folgezeile");

    const seite = (await werkzeuge.seitenLesen({ dokument: "D1", von: 2, bis: 2 })).text;
    expect(seite).toContain("Z3 Digoxin hemmt die Na-K-ATPase");
    // Ein Treffer gilt als gelesen, auch für die Lernziele (Ticket 55).
    expect(gelesen[0]).toEqual(["D1", [2]]);
  });

  test("ein Transkript bleibt wie heute: Marke mit Seite und Ausschnitt ohne Zeilen", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "transkript410");
    const themaId = await themaAnlegen(u, cookie);
    const vtt = "WEBVTT\n\n1\n00:00:01.000 --> 00:00:05.000\nHeute sprechen wir über Digoxin und seine Wirkung.\n";
    const antwort = await hochladen(u, cookie, themaId, { name: "v.vtt", daten: vtt });
    const d = dokumentSchema.parse(await antwort.json());
    const personId = u.auftraege.at(-1)?.personId ?? "";
    const werkzeuge = materialWerkzeuge(u.db, personId, [{ kurz: "D1", id: d.id, art: d.art }], null, { wo: "in dieser Session" });
    const { text } = await werkzeuge.suche("Digoxin");
    expect(text).toMatch(/\[D1 S\. 1\] .*Digoxin/);
    expect(text).not.toContain(" Z1");
  });
});
