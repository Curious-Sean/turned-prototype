import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { dokumentInhaltSchema, dokumentSchema, type DokumentInhalt } from "../src/shared/schemas";
import { SEITENREGELN } from "../src/server/dokumente/seitenumbruch";
import { zeilenTeilen } from "../src/shared/zeilenumbruch";
import { hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 62: Lange Zeilen brechen zwischen Wörtern um wie im Editor, nur ein Wort über 80 Zeichen wird geteilt.
// Siehe 02-datenmodell.md, "Dokumente in einer Session".

describe("Umbruch einer Zeile", () => {
  test("79 Zeichen Text und ein Wort über die 80. Stelle hinaus belegen zwei Zeilen, das Wort steht ganz in der zweiten", () => {
    // 79 Zeichen bis vor das Wort, das Wort beginnt an der 80. Stelle.
    const anfang = `${"Herz ".repeat(14)}Lunge`.padEnd(78, ".") + " ";
    expect(anfang).toHaveLength(79);

    expect(zeilenTeilen(`${anfang}Herzinsuffizienz`)).toEqual([anfang, "Herzinsuffizienz"]);
  });

  test("ein einzelnes Wort mit über 80 Zeichen wird geteilt", () => {
    const wort = "x".repeat(170);

    expect(zeilenTeilen(`Anfang ${wort}`)).toEqual(["Anfang ", "x".repeat(80), "x".repeat(80), "x".repeat(10)]);
  });

  test("eine Zeile bis 80 Zeichen bleibt eine Zeile, eine leere auch", () => {
    expect(zeilenTeilen("a".repeat(80))).toEqual(["a".repeat(80)]);
    expect(zeilenTeilen("")).toEqual([""]);
  });

  test("Leerzeichen am Umbruch bleiben am Ende der Zeile, die nächste beginnt mit dem Wort", () => {
    const zeile = `${"a".repeat(78)}    Wort`;

    expect(zeilenTeilen(zeile)).toEqual([`${"a".repeat(78)}    `, "Wort"]);
  });

  test("die Teile ergeben zusammen wieder die Zeile", () => {
    const zeile = `${"Herzinsuffizienz und Therapie ".repeat(9)}${"y".repeat(95)} Ende`;

    expect(zeilenTeilen(zeile).join("")).toBe(zeile);
    expect(zeilenTeilen(zeile).every((t) => t.trimEnd().length <= 80)).toBe(true);
  });
});

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

/** Lädt `daten` als Datei `name` in ein neues Thema einer neuen Person und gibt den eingelesenen Inhalt zurück. */
async function einlesen(person: string, name: string, daten: string): Promise<DokumentInhalt> {
  const { cookie, dokumentId } = await hochgeladen(person, name, daten);
  return inhalt(cookie, dokumentId);
}

/** Lädt `daten` als Datei `name` in ein neues Thema einer neuen Person hoch. */
async function hochgeladen(person: string, name: string, daten: string): Promise<{ cookie: string; dokumentId: string }> {
  const cookie = await personAnmelden(u, person);
  const themaId = await themaAnlegen(u, cookie);
  const antwort = await hochladen(u, cookie, themaId, { name, daten });
  expect(antwort.status).toBe(201);
  return { cookie, dokumentId: dokumentSchema.parse(await antwort.json()).id };
}

async function inhalt(cookie: string, dokumentId: string): Promise<DokumentInhalt> {
  const antwort = await u.anfrage(`/api/dokumente/${dokumentId}`, { cookie });
  expect(antwort.status).toBe(200);
  return dokumentInhaltSchema.parse(await antwort.json());
}

/**
 * Ersetzt die Seiten eines Dokuments in der Datenbank durch `seiten`, wie sie unter früheren Regeln dort standen.
 * `seitenregeln`: die Fassung der Regeln, die das Dokument danach trägt, ohne Angabe die vor Ticket 62.
 */
async function seitenSetzen(dokumentId: string, seiten: string[], seitenregeln: number | null = null) {
  const zeile = (text: string, i: number) =>
    `((SELECT person_id FROM dokument WHERE id = '${dokumentId}'), '${dokumentId}', ${String(i + 1)}, null, '${text}', ${String(text.length)}, 0, false)`;
  await u.alsVerwaltung(`
    DELETE FROM seite WHERE dokument_id = '${dokumentId}';
    INSERT INTO seite (person_id, dokument_id, nr, zeitmarke, text, zeichen, bilder, bildlastig) VALUES ${seiten.map(zeile).join(", ")};
    UPDATE dokument SET seitenzahl = ${String(seiten.length)}, seitenregeln = ${seitenregeln === null ? "null" : String(seitenregeln)}
    WHERE id = '${dokumentId}';`);
}

/** `n` kurze Zeilen, jede eine Zeile der Seite: "b1", "b2" ... */
const zeilen = (n: number) => Array.from({ length: n }, (_, i) => `b${String(i + 1)}`);

describe("Seitenzählung", () => {
  test("eine Zeile, die zwischen Wörtern in drei Zeilen umbricht, belegt drei Zeilen der Seite", async () => {
    // Nach genau 80 Zeichen geschnitten wären es zwei Zeilen: 152 Zeichen.
    const lang = `${"x".repeat(70)} ${"y".repeat(70)} ${"z".repeat(10)}`;
    expect(zeilenTeilen(lang)).toHaveLength(3);

    const passt = await einlesen("umbruch_passt", "notizen.txt", [lang, "", ...zeilen(41)].join("\n"));
    const zuViel = await einlesen("umbruch_zu_viel", "notizen.txt", [lang, "", ...zeilen(42)].join("\n"));

    expect(passt.seiten).toHaveLength(1);
    expect(zuViel.seiten.map((s) => s.text)).toEqual([lang, zeilen(42).join("\n")]);
  });
});

describe("Neue Seiten beim Start", () => {
  test("ein Text-Dokument mit Seiten nach alten Regeln hat nach dem nächsten Start die neuen Seiten", async () => {
    const lang = `${"x".repeat(70)} ${"y".repeat(70)} ${"z".repeat(10)}`;
    const datei = [lang, "", ...zeilen(42)].join("\n");
    const { cookie, dokumentId } = await hochgeladen("start_alt", "notizen.txt", datei);
    // So schnitt turned vor Ticket 62 nach genau 80 Zeichen: alles auf einer Seite.
    await seitenSetzen(dokumentId, [datei]);

    u = await u.neustarten();

    const danach = await inhalt(cookie, dokumentId);
    expect(danach.seiten.map((s) => s.text)).toEqual([lang, zeilen(42).join("\n")]);
    expect(danach.dokument.seitenzahl).toBe(2);
  });

  test("ein Dokument mit Seiten nach aktuellen Regeln liest turned beim Start nicht neu ein", async () => {
    const { cookie, dokumentId } = await hochgeladen("start_aktuell", "notizen.txt", zeilen(3).join("\n"));
    // Erkennbar anderer Text als in der Datei: Läse turned neu ein, stünde wieder die Datei da.
    await seitenSetzen(dokumentId, ["unverändert"], SEITENREGELN);

    u = await u.neustarten();

    expect((await inhalt(cookie, dokumentId)).seiten.map((s) => s.text)).toEqual(["unverändert"]);
  });

  test("ein frisch eingelesenes Dokument trägt die aktuellen Regeln und bleibt beim Start, wie es ist", async () => {
    const { cookie, dokumentId } = await hochgeladen("start_frisch", "notizen.txt", zeilen(3).join("\n"));
    await u.alsVerwaltung(`UPDATE seite SET text = 'unverändert' WHERE dokument_id = '${dokumentId}'`);

    u = await u.neustarten();

    expect((await inhalt(cookie, dokumentId)).seiten.map((s) => s.text)).toEqual(["unverändert"]);
  });
});
