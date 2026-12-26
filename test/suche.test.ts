import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { TREFFER_HOECHSTENS } from "../src/server/suche";
import { dokumentInhaltSchema, dokumentSchema, suchergebnisSchema, type Suchtreffer } from "../src/shared/schemas";
import { pdfBauen, type TestSeite } from "./pdf";
import { hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Suche im Material auf dem Server, Ticket 14. Siehe 01-architektur.md, "Material und Suche", und ADR 0004,
// Ergänzung vom 09.12.2026: BM25 und Teilwörter in Postgres, noch ohne Embeddings. Jeder Treffer kommt mit Dokument,
// Seite und Zeichenbereich zurück. Dieselbe Suche nutzt Turny als Werkzeug, siehe material-holen.test.ts.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

/** Lädt ein PDF ins Thema und gibt seine ID zurück. Der Worker liest sofort ein. */
async function pdfHochladen(cookie: string, themaId: string, name: string, seiten: TestSeite[]): Promise<string> {
  const antwort = await hochladen(u, cookie, themaId, { name, daten: pdfBauen(seiten) });
  expect(antwort.status).toBe(201);
  return dokumentSchema.parse(await antwort.json()).id;
}

async function suchen(cookie: string, anfrage: string, dokumentId?: string): Promise<Suchtreffer[]> {
  const parameter = new URLSearchParams({ q: anfrage, ...(dokumentId ? { dokumentId } : {}) });
  const antwort = await u.anfrage(`/api/suche?${parameter.toString()}`, { cookie });
  expect(antwort.status).toBe(200);
  return suchergebnisSchema.parse(await antwort.json()).treffer;
}

/** Der Seitentext, wie GET /api/dokumente/:id ihn liefert. */
async function seitentext(cookie: string, dokumentId: string, nr: number): Promise<string> {
  const antwort = await u.anfrage(`/api/dokumente/${dokumentId}`, { cookie });
  const inhalt = dokumentInhaltSchema.parse(await antwort.json());
  return inhalt.seiten.find((s) => s.nr === nr)?.text ?? "";
}

describe("Treffer mit Dokument, Seite und Zeichenbereich", () => {
  test("ein Teilwort findet das ganze Wort, der Zeichenbereich zeigt im Seitentext auf dieses Wort", async () => {
    const cookie = await personAnmelden(u, "lena");
    const themaId = await themaAnlegen(u, cookie);
    const id = await pdfHochladen(cookie, themaId, "skript.pdf", [
      { zeilen: ["Einleitung", "Kreislauf und Herz"] },
      { zeilen: ["Krankheitsbilder", "Die Herzinsuffizienz ist eine Pumpschwaeche."] },
    ]);

    const treffer = await suchen(cookie, "insuffizienz");

    expect(treffer).toHaveLength(1);
    const [t] = treffer;
    expect(t).toMatchObject({ dokumentId: id, dateiname: "skript.pdf", themaId, seite: 2 });
    const text = await seitentext(cookie, id, 2);
    expect(text.slice(t?.von, t?.bis)).toBe("Herzinsuffizienz");
    expect(t?.ausschnitt.treffer).toBe("Herzinsuffizienz");
    expect(`${t?.ausschnitt.vor ?? ""}${t?.ausschnitt.treffer ?? ""}${t?.ausschnitt.nach ?? ""}`).toBe(
      "Krankheitsbilder Die Herzinsuffizienz ist eine Pumpschwaeche.",
    );
  });
});

describe("BM25 und Teilwörter", () => {
  test("ein seltenes Wort zählt mehr als ein häufiges, ein wiederholtes mehr als ein einzelnes", async () => {
    const cookie = await personAnmelden(u, "mara");
    const themaId = await themaAnlegen(u, cookie);
    const id = await pdfHochladen(cookie, themaId, "kreislauf.pdf", [
      { zeilen: ["Herz Lunge Niere"] },
      { zeilen: ["Herz Herz Lunge"] },
      { zeilen: ["Herz und Digoxin"] },
      { zeilen: ["Herz Leber Milz"] },
    ]);

    expect((await suchen(cookie, "Herz Digoxin")).map((t) => t.seite)[0]).toBe(3);
    const nurHerz = (await suchen(cookie, "Herz")).map((t) => [t.dokumentId, t.seite]);
    expect(nurHerz[0]).toEqual([id, 2]);
  });

  test("eine andere Wortform findet das Wort über den Wortstamm, auch wenn sie kein Teil davon ist", async () => {
    const cookie = await personAnmelden(u, "nils");
    const themaId = await themaAnlegen(u, cookie);
    const id = await pdfHochladen(cookie, themaId, "kreislauf.pdf", [{ zeilen: ["Das Herz pumpt Blut."] }, { zeilen: ["Lunge"] }]);

    const [t, ...rest] = await suchen(cookie, "Herzens");

    expect(rest).toEqual([]);
    expect(t).toMatchObject({ dokumentId: id, seite: 1 });
    expect((await seitentext(cookie, id, 1)).slice(t?.von, t?.bis)).toBe("Herz");
  });

  test("die Zahl der Treffer ist begrenzt", async () => {
    const cookie = await personAnmelden(u, "olga");
    const themaId = await themaAnlegen(u, cookie);
    await pdfHochladen(
      cookie,
      themaId,
      "viele.pdf",
      Array.from({ length: TREFFER_HOECHSTENS + 5 }, (_, i) => ({ zeilen: [`Diuretika Seite ${String(i + 1)}`] })),
    );

    expect(await suchen(cookie, "Diuretika")).toHaveLength(TREFFER_HOECHSTENS);
  });
});

describe("Freitext und Wortfolgen in Anführungszeichen (Ticket 323)", () => {
  test("eine Wortfolge in Anführungszeichen lässt nur Seiten zu, auf denen sie Zeichen für Zeichen steht (Ticket 363)", async () => {
    const cookie = await personAnmelden(u, "ines");
    const themaId = await themaAnlegen(u, cookie);
    const id = await pdfHochladen(cookie, themaId, "herz.pdf", [
      { zeilen: ["Herzinsuffizienz Einteilung nach NYHA II"] },
      { zeilen: ["Herzinsuffizienz Einteilung nach NYHA III mit Dyspnoe in Ruhe"] },
      { zeilen: ["Herzinsuffizienz Einteilung nach NYHA IIIb"] },
    ]);

    expect((await suchen(cookie, "Herzinsuffizienz")).map((t) => t.seite).sort()).toEqual([1, 2, 3]);
    // Auch mitten im Wort: "NYHA III" steckt in "NYHA IIIb".
    expect((await suchen(cookie, 'Herzinsuffizienz "NYHA III"')).map((t) => t.seite).sort()).toEqual([2, 3]);
    // Gross- und Kleinschreibung zählt.
    expect(await suchen(cookie, 'Herzinsuffizienz "nyha iii"')).toEqual([]);
    // Das Leerzeichen am Ende zählt mit.
    const treffer = await suchen(cookie, 'Herzinsuffizienz "NYHA III "');
    expect(treffer.map((t) => [t.dokumentId, t.seite])).toEqual([[id, 2]]);
    expect(treffer[0]?.ausschnitt.treffer).toBe("NYHA III ");
  });

  test("ein ganzer Satz findet die Seite über seine tragenden Wörter", async () => {
    const cookie = await personAnmelden(u, "jonas");
    const themaId = await themaAnlegen(u, cookie);
    const id = await pdfHochladen(cookie, themaId, "niere.pdf", [{ zeilen: ["Die Henle-Schleife konzentriert den Harn"] }, { zeilen: ["Leber"] }]);

    expect((await suchen(cookie, "Ich möchte lernen, wie die Henle-Schleife funktioniert")).map((t) => [t.dokumentId, t.seite])).toEqual([[id, 1]]);
  });
});

describe("Nur Material der Person", () => {
  test("die Suche findet nichts im Material einer anderen Person, ihr Dokument als Bereich gibt 404", async () => {
    const max = await personAnmelden(u, "max");
    const fremdesDokument = await pdfHochladen(max, await themaAnlegen(u, max), "max.pdf", [{ zeilen: ["Amiodaron"] }]);
    const lena = await personAnmelden(u, "lena_fremd");
    await pdfHochladen(lena, await themaAnlegen(u, lena), "lena.pdf", [{ zeilen: ["Betablocker"] }]);

    expect(await suchen(lena, "Amiodaron")).toEqual([]);
    const antwort = await u.anfrage(`/api/suche?q=Amiodaron&dokumentId=${fremdesDokument}`, { cookie: lena });
    expect(antwort.status).toBe(404);
    expect((await suchen(max, "Amiodaron")).map((t) => t.dateiname)).toEqual(["max.pdf"]);
  });

  test("mit einem Dokument als Bereich sucht sie in allen Dokumenten seines Themas und nur dort", async () => {
    const cookie = await personAnmelden(u, "pia");
    const kardio = await themaAnlegen(u, cookie, "Kardiologie");
    const skript = await pdfHochladen(cookie, kardio, "skript.pdf", [{ zeilen: ["Einleitung"] }]);
    await pdfHochladen(cookie, kardio, "folien.pdf", [{ zeilen: ["Spironolacton senkt"] }]);
    await pdfHochladen(cookie, await themaAnlegen(u, cookie, "Nephrologie"), "niere.pdf", [{ zeilen: ["Spironolacton spart"] }]);

    expect((await suchen(cookie, "Spironolacton", skript)).map((t) => t.dateiname)).toEqual(["folien.pdf"]);
    expect((await suchen(cookie, "Spironolacton")).map((t) => t.dateiname).sort()).toEqual(["folien.pdf", "niere.pdf"]);
  });

  test("ein Dokument ohne Thema findet sie auch, mit ihm als Bereich nur in ihm selbst", async () => {
    const cookie = await personAnmelden(u, "ole");
    const antwort = await hochladen(u, cookie, null, { name: "vorrat.pdf", daten: pdfBauen([{ zeilen: ["Torasemid wirkt lange"] }]) });
    expect(antwort.status).toBe(201);
    const vorrat = dokumentSchema.parse(await antwort.json()).id;
    await pdfHochladen(cookie, await themaAnlegen(u, cookie), "skript.pdf", [{ zeilen: ["Torasemid und Furosemid"] }]);

    const ueberall = await suchen(cookie, "Torasemid");
    expect(ueberall.map((t) => [t.dateiname, t.themaId === null]).sort()).toEqual([
      ["skript.pdf", false],
      ["vorrat.pdf", true],
    ]);
    expect((await suchen(cookie, "Torasemid", vorrat)).map((t) => t.dateiname)).toEqual(["vorrat.pdf"]);
  });

  test('ein Treffer unter "Nicht zugeordnet" ist so gekennzeichnet, einer aus einer Session ohne Thema nicht (Ticket 82)', async () => {
    const cookie = await personAnmelden(u, "uwe");
    const ohneThema = async (name: string) =>
      dokumentSchema.parse(await (await hochladen(u, cookie, null, { name, daten: pdfBauen([{ zeilen: ["Xipamid senkt den Druck"] }]) })).json()).id;
    await ohneThema("vorrat.pdf");
    const inSession = await ohneThema("session.pdf");
    const start = await u.anfrage("/api/sessions", { cookie, body: { themaId: null, schwerpunkt: "Diuretika", dokumentIds: [inSession] } });
    expect(start.status).toBe(201);
    await pdfHochladen(cookie, await themaAnlegen(u, cookie), "skript.pdf", [{ zeilen: ["Xipamid und Furosemid"] }]);

    const treffer = await suchen(cookie, "Xipamid");

    expect(treffer.map((t) => [t.dateiname, t.nichtZugeordnet]).sort()).toEqual([
      ["session.pdf", false],
      ["skript.pdf", false],
      ["vorrat.pdf", true],
    ]);
  });

  test('mit dem Filter "Nicht zugeordnet" nur Treffer aus Dokumenten ohne Thema, Session und Ordner, im Text und im Namen (Ticket 207)', async () => {
    const cookie = await personAnmelden(u, "ute");
    const ohneThema = async (name: string) =>
      dokumentSchema.parse(await (await hochladen(u, cookie, null, { name, daten: pdfBauen([{ zeilen: ["Xipamid senkt den Druck"] }]) })).json()).id;
    const vorrat = await ohneThema("vorrat.pdf");
    const inSession = await ohneThema("xipamid-session.pdf");
    const start = await u.anfrage("/api/sessions", { cookie, body: { themaId: null, schwerpunkt: "Diuretika", dokumentIds: [inSession] } });
    expect(start.status).toBe(201);
    await pdfHochladen(cookie, await themaAnlegen(u, cookie), "xipamid-skript.pdf", [{ zeilen: ["Xipamid und Furosemid"] }]);

    const parameter = new URLSearchParams({ q: "Xipamid", filter: "nicht_zugeordnet" });
    const antwort = await u.anfrage(`/api/suche?${parameter.toString()}`, { cookie });
    expect(antwort.status).toBe(200);
    const treffer = suchergebnisSchema.parse(await antwort.json()).treffer;

    expect(treffer.map((t) => [t.dokumentId, t.fundort])).toEqual([[vorrat, "inhalt"]]);
  });

  test("der Dateiname findet das Dokument auch ohne das Wort im Text, als ein Treffer vor den Seiten (Ticket 82)", async () => {
    const cookie = await personAnmelden(u, "vera");
    const vorrat = dokumentSchema.parse(
      await (
        await hochladen(u, cookie, null, { name: "Nephrologie Vorrat.pdf", daten: pdfBauen([{ zeilen: ["Glomerulum"] }, { zeilen: ["Tubulus"] }]) })
      ).json(),
    ).id;
    const skript = await pdfHochladen(cookie, await themaAnlegen(u, cookie), "nephrologie-skript.pdf", [{ zeilen: ["Nephrologie"] }]);

    const [erster] = await suchen(cookie, "nephrologie vorrat");
    expect(erster).toMatchObject({ dokumentId: vorrat, fundort: "name", nichtZugeordnet: true, seite: 1, seitenzahl: 2 });

    const beide = await suchen(cookie, "Nephrologie");
    expect(beide.slice(0, 2).map((t) => t.fundort)).toEqual(["name", "name"]);
    expect(beide.slice(2).map((t) => [t.dokumentId, t.fundort])).toEqual([[skript, "inhalt"]]);
    // Mit einem Dokument als Bereich, im Viewer, sucht sie nur im Inhalt.
    expect((await suchen(cookie, "Nephrologie", skript)).map((t) => t.fundort)).toEqual(["inhalt"]);
  });
});
