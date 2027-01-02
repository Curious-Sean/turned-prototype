import { describe, expect, test } from "vitest";
import { alsVerweis, bilderAlsText, dokumenteAlsText, fehlendeBilderIm, dokumenteIm, gelesenAlsText, gelesenIm, nurDokumenteIm, suchtrefferAlsText } from "../src/server/materialtext";

// Was das Modul schreibt, muss es selbst wieder lesen. Die Texte hier entstehen darum mit dem Modul, nicht von Hand.

const nur = (...an: string[]) => new Set(an);

const suche = suchtrefferAlsText("Digoxin", [
  { kurz: "D1", seite: 3, zeilen: { von: 2, bis: 4 }, text: "Z1 davor\nZ2 Digoxin" },
  { kurz: "D2", seite: 5, zeilen: { von: 1, bis: 1 }, text: "Z1 Digoxin aus D2" },
  { kurz: "D3", seite: 1, zeilen: null, text: "Digoxin im Transkript" },
]);

describe("Suchtreffer", () => {
  test("ein Treffer eines ausgeschalteten Dokuments fällt samt Text weg, die anderen bleiben unverändert", () => {
    expect(nurDokumenteIm(suche, nur("D1", "D2", "D3"))).toBe(suche);
    expect(nurDokumenteIm(suche, nur("D1", "D3"))).toBe(
      "Suche nach „Digoxin“:\n[D1 S. 3 Z2-4]\nZ1 davor\nZ2 Digoxin\n[D3 S. 1] Digoxin im Transkript",
    );
    expect(nurDokumenteIm(suche, nur())).toBeNull();
  });

  test("die Schreibweise vor Ticket 410 in gespeicherten Verläufen gilt weiter", () => {
    const alt = "Suche nach „Digoxin“:\n[D1 S. 3] aus D1\n[D2 S. 5] aus D2";
    expect(nurDokumenteIm(alt, nur("D2"))).toBe("Suche nach „Digoxin“:\n[D2 S. 5] aus D2");
    expect(alsVerweis("suchtreffer", alt)).toContain("[D1 S. 3] [D2 S. 5]");
  });

  test("ohne Treffer bleibt die Meldung und es gibt keinen Verweis", () => {
    const leer = suchtrefferAlsText("Digoxin", []);
    expect(nurDokumenteIm(leer, nur())).toBe(leer);
    expect(alsVerweis("suchtreffer", leer)).toBeNull();
  });
});

describe("Verweis der Kompaktierung", () => {
  test("nennt jede Seite einmal und ohne Zeilen, ein zweiter Durchgang ergibt denselben Text", () => {
    const verweis = alsVerweis("suchtreffer", `${suche}\n[D1 S. 3 Z9]\nZ9 noch einmal`) ?? "";
    expect(verweis).toContain("jetzt nur als Verweis: [D1 S. 3] [D2 S. 5] [D3 S. 1]\n");
    expect(alsVerweis("suchtreffer", verweis)).toBe(verweis);
    expect(nurDokumenteIm(verweis, nur("D2"))).toContain("Verweis: [D2 S. 5] ");
    expect(nurDokumenteIm(verweis, nur())).toBeNull();
  });
});

test("Dokumente und gelesene Seiten liest das Modul so zurück, wie es sie schrieb", () => {
  const seiten = [{ nr: 1, text: "Inhalt", zeitmarken: [], bild: null }];
  const text = dokumenteAlsText([
    { kurz: "D1", dateiname: "a.pdf", art: "pdf", seiten },
    { kurz: "D2", dateiname: "b.pdf", art: "pdf", seiten },
  ]);
  expect(dokumenteIm(text)).toEqual(["D1", "D2"]);
  expect(nurDokumenteIm(text, nur("D2"))).toBe("Dokument D2: b.pdf\n\n[D2 S. 1]\nZ1 Inhalt");
  const gelesen = gelesenAlsText({ kurz: "D2", von: 3, bis: 4 }, ["[D2 S. 3]\nZ1 x"]);
  expect(gelesenIm(gelesen)).toEqual({ kurz: "D2", von: 3, bis: 4 });
  expect(nurDokumenteIm(gelesen, nur("D1"))).toBeNull();
});

test("ein ungelesenes Bild steht als Vermerk, bis eine spätere Nachricht seine Beschreibung bringt (Ticket 800)", () => {
  const seiten = [
    { nr: 1, text: "Vorlast", zeitmarken: [], bild: null, bildFehlt: true },
    { nr: 2, text: "Nachlast", zeitmarken: [], bild: null, bildFehlt: true },
  ];
  const text = dokumenteAlsText([{ kurz: "D1", dateiname: "a.pdf", art: "pdf", seiten }]);
  expect(text).toContain("[D1 S. 1]\nZ1 Vorlast\nBildbeschreibung fehlt: Dieses Bild ist noch nicht gelesen.");
  expect(fehlendeBilderIm([text])).toEqual(new Map([["D1", new Set([1, 2])]]));
  const nachtrag = bilderAlsText("D1", [{ nr: 2, text: "Schema" }]);
  expect(fehlendeBilderIm([text, nachtrag])).toEqual(new Map([["D1", new Set([1])]]));
  expect(nurDokumenteIm(nachtrag, nur("D1"))).toBe(nachtrag);
  expect(nurDokumenteIm(nachtrag, nur("D2"))).toBeNull();
});
