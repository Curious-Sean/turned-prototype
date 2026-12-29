import { afterEach, describe, expect, test } from "vitest";
import { ankiImportAntwortSchema, karteikarteListeSchema, karteikarteSchema, lernzielListeSchema, papierkorbEintragSchema } from "../src/shared/schemas";
import { hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Karteikarten, Ticket 25. Siehe 03-lernablauf.md ("Karteikarten"), 02-datenmodell.md ("karteikarte") und das Mockup,
// Dialog "Karten erstellen". Die Messages-API ist durch Aufnahmen ersetzt.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

const SKRIPT = { name: "skript.txt", daten: "Herzinsuffizienz hat viele Ursachen. ACE-Hemmer senken die Nachlast." };

/** Ein Thema mit Skript und den Lernzielen L1 und L2. Gibt Thema und die IDs der Lernziele zurück. */
async function themaMitLernzielen(umgebung: Umgebung, cookie: string): Promise<{ themaId: string; ziele: string[] }> {
  const themaId = await themaAnlegen(umgebung, cookie, "Herzinsuffizienz");
  await hochladen(umgebung, cookie, themaId, SKRIPT);
  const antwort = await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, {
    cookie,
    body: {
      lernziele: [
        { wortlaut: "die Ursachen der Herzinsuffizienz nennen", denkstufe: "remember", erkennbarAn: "" },
        { wortlaut: "erklären, warum ACE-Hemmer helfen", denkstufe: "understand", erkennbarAn: "" },
      ],
    },
  });
  const ziele = lernzielListeSchema.parse(await antwort.json()).map((l) => l.id);
  return { themaId, ziele };
}

describe("Turny schreibt Karteikarten auf Wunsch", () => {
  test("eine Karte pro gewähltem Lernziel, mit Frage und Antwort, sofort fällig und gesperrt", async () => {
    u = await umgebungErstellen(["karteikarten-schreiben.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { themaId, ziele } = await themaMitLernzielen(u, cookie);
    const vorher = Date.now();

    const antwort = await u.anfrage(`/api/themen/${themaId}/karten`, { cookie, body: { lernzielIds: ziele } });

    expect(antwort.status).toBe(201);
    const karten = karteikarteListeSchema.parse(await antwort.json());
    expect(karten.map((k) => [k.kurznummer, k.frage, k.antwort])).toEqual([
      [
        "L1",
        "Welche Ursachen einer Herzinsuffizienz kennst du, und woran unterscheidest du sie in der Anamnese?",
        "Koronare Herzkrankheit, Hypertonie, Kardiomyopathie. Hinweise: Angina pectoris, langjähriger Hochdruck, Familienanamnese.",
      ],
      ["L2", "Warum entlastet ein ACE-Hemmer das insuffiziente Herz?", "Er senkt die Nachlast,\ndas Herz pumpt gegen weniger Widerstand."],
    ]);
    for (const k of karten) {
      expect(k).toMatchObject({ unklar: false, gesperrt: true, booster: false });
      expect(new Date(k.faellig).getTime()).toBeGreaterThanOrEqual(vorher - 1000);
      expect(new Date(k.faellig).getTime()).toBeLessThanOrEqual(Date.now());
    }
    const liste = karteikarteListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/karten`, { cookie })).json());
    expect(liste.map((k) => k.id).sort()).toEqual(karten.map((k) => k.id).sort());
  });

  test("Turny sieht Material, Lernziele mit Wortlaut und den Wunsch der Person", async () => {
    u = await umgebungErstellen(["karteikarten-schreiben.sse"]);
    const cookie = await personAnmelden(u, "mara");
    const { themaId, ziele } = await themaMitLernzielen(u, cookie);

    await u.anfrage(`/api/themen/${themaId}/karten`, { cookie, body: { lernzielIds: ziele, wunsch: "kurze Antworten" } });

    const anfrage = JSON.stringify(u.api.anfragen[0]);
    expect(anfrage).toContain("[S. 1]");
    expect(anfrage).toContain("L2: erklären, warum ACE-Hemmer helfen");
    expect(anfrage).toContain("kurze Antworten");
  });

  test("Ticket 657: Schwerpunkt, Tiefe und Fragearten stehen im Auftrag, die Regler verteilen die Denkstufen", async () => {
    u = await umgebungErstellen(["karteikarten-schreiben.sse"]);
    const cookie = await personAnmelden(u, "tim");
    const { themaId, ziele } = await themaMitLernzielen(u, cookie);
    const regler = { remember: "aus", understand: "aus", apply: "maximal", analyse: "maximal", evaluate: "aus", create: "aus", integrativ: "aus", transfer: "viel", freieAntwort: "maximal" };

    await u.anfrage(`/api/themen/${themaId}/karten`, { cookie, body: { lernzielIds: ziele, schwerpunkt: "ACE-Hemmer", tiefe: "detail", regler } });

    const anfrage = JSON.stringify(u.api.anfragen[0]);
    expect(anfrage).toContain("Schwerpunkt: ACE-Hemmer");
    expect(anfrage).toContain("Tiefe: detail");
    expect(anfrage).toContain("Fragearten: integrativ aus, Transfer viel");
    expect(anfrage).toContain("die Ursachen der Herzinsuffizienz nennen (Denkstufe apply)");
    expect(anfrage).toContain("erklären, warum ACE-Hemmer helfen (Denkstufe analyse)");
  });

  test("Ticket 419: Die Regeln zu Zahlen stehen im Auftrag, bis die Person sie in den Einstellungen ausschaltet", async () => {
    u = await umgebungErstellen(["karteikarten-schreiben.sse", "karteikarten-schreiben.sse"]);
    const cookie = await personAnmelden(u, "nora");
    const { themaId, ziele } = await themaMitLernzielen(u, cookie);
    const schreiben = () => u?.anfrage(`/api/themen/${themaId}/karten`, { cookie, body: { lernzielIds: ziele } });

    await schreiben();
    await u.anfrage("/api/ich", { cookie, methode: "PATCH", body: { zahlenImZusammenhang: false } });
    expect((await schreiben())?.status).toBe(201);

    const [an, aus] = u.api.anfragen.map((a) => JSON.stringify(a));
    expect(an).toContain("Für sich allein fragst du nur eine Zahl ab, die im Rahmen unter Exakt-Werte steht.");
    expect(aus).toContain("Auftrag: Karteikarten schreiben.");
    expect(aus).not.toContain("Für sich allein fragst du");
    expect(aus).not.toContain('unter \\"Zahlen\\"');
  });

  test("auch eine Karte, die ohne Angabe zur Sperre in die Datenbank kommt, ist gesperrt", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "lena");
    const { themaId, ziele } = await themaMitLernzielen(u, cookie);

    await u.alsVerwaltung(
      `INSERT INTO karteikarte (person_id, lernziel_id, frage, antwort, faellig, fsrs)
       SELECT person_id, id, 'Frage', 'Antwort', now(), '{}' FROM lernziel WHERE id = '${ziele[0] ?? ""}'`,
    );

    const liste = karteikarteListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/karten`, { cookie })).json());
    expect(liste).toMatchObject([{ frage: "Frage", gesperrt: true }]);
  });
});

/** Lässt Turny die Karten zu L1 und L2 schreiben und gibt sie zurück, L1 zuerst. */
async function kartenSchreiben(umgebung: Umgebung, cookie: string) {
  const { themaId, ziele } = await themaMitLernzielen(umgebung, cookie);
  const antwort = await umgebung.anfrage(`/api/themen/${themaId}/karten`, { cookie, body: { lernzielIds: ziele } });
  return { themaId, karten: karteikarteListeSchema.parse(await antwort.json()) };
}

describe("Die Person bearbeitet ihre Karten", () => {
  test("ändert Frage und Antwort, markiert mit ?, setzt Booster und hebt die Sperre auf", async () => {
    u = await umgebungErstellen(["karteikarten-schreiben.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { themaId, karten } = await kartenSchreiben(u, cookie);
    const [l1] = karten;
    if (!l1) throw new Error("Keine Karte");

    const antwort = await u.anfrage(`/api/karten/${l1.id}`, {
      cookie,
      methode: "PATCH",
      body: { frage: "Woran erkennst du eine ischämische Ursache?", antwort: "Angina pectoris", unklar: true, booster: true, gesperrt: false },
    });

    expect(antwort.status).toBe(200);
    expect(karteikarteSchema.parse(await antwort.json())).toMatchObject({
      frage: "Woran erkennst du eine ischämische Ursache?",
      antwort: "Angina pectoris",
      unklar: true,
      booster: true,
      gesperrt: false,
    });
    const liste = karteikarteListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/karten`, { cookie })).json());
    expect(liste.find((k) => k.id === l1.id)).toMatchObject({ unklar: true, booster: true, gesperrt: false });
  });

  test("eine Karte mit Booster steht in der Liste vorn", async () => {
    u = await umgebungErstellen(["karteikarten-schreiben.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { themaId, karten } = await kartenSchreiben(u, cookie);
    const l2 = karten.find((k) => k.kurznummer === "L2");
    if (!l2) throw new Error("Keine Karte");

    await u.anfrage(`/api/karten/${l2.id}`, { cookie, methode: "PATCH", body: { booster: true } });

    const liste = karteikarteListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/karten`, { cookie })).json());
    expect(liste.map((k) => k.kurznummer)).toEqual(["L2", "L1"]);
  });

  test("eine fremde Karte gibt es für die Person nicht, eine leere Frage nimmt der Server nicht an", async () => {
    u = await umgebungErstellen(["karteikarten-schreiben.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { karten } = await kartenSchreiben(u, cookie);
    const id = karten[0]?.id ?? "";
    const fremd = await personAnmelden(u, "mara");

    expect((await u.anfrage(`/api/karten/${id}`, { cookie: fremd, methode: "PATCH", body: { unklar: true } })).status).toBe(404);
    expect((await u.anfrage(`/api/karten/${id}`, { cookie, methode: "PATCH", body: { frage: "  " } })).status).toBe(400);
  });
});

describe("Die Person löscht ihre Karten", () => {
  test("eine gelöschte Karte fehlt danach in der Liste und liegt im Papierkorb, die übrigen bleiben", async () => {
    u = await umgebungErstellen(["karteikarten-schreiben.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { themaId, karten } = await kartenSchreiben(u, cookie);
    const l1 = karten.find((k) => k.kurznummer === "L1");
    if (!l1) throw new Error("Keine Karte");

    const antwort = await u.anfrage(`/api/karten/${l1.id}`, { cookie, methode: "DELETE" });

    expect(antwort.status).toBe(204);
    const liste = karteikarteListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/karten`, { cookie })).json());
    expect(liste.map((k) => k.kurznummer)).toEqual(["L2"]);
    expect((await u.anfrage(`/api/karten/${l1.id}`, { cookie, methode: "DELETE" })).status).toBe(404);
    // Ticket 99: Sie liegt im Papierkorb, mit der Frage als Titel.
    const papierkorb = papierkorbEintragSchema.array().parse(await (await u.anfrage("/api/papierkorb", { cookie })).json());
    expect(papierkorb).toEqual([{ art: "karteikarte", id: l1.id, titel: l1.frage, text: expect.any(String) as string, geloeschtAm: expect.any(String) as string }]);
  });

  test("eine fremde Karte kann die Person nicht löschen, sie bleibt", async () => {
    u = await umgebungErstellen(["karteikarten-schreiben.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { themaId, karten } = await kartenSchreiben(u, cookie);
    const id = karten[0]?.id ?? "";
    const fremd = await personAnmelden(u, "mara");

    expect((await u.anfrage(`/api/karten/${id}`, { cookie: fremd, methode: "DELETE" })).status).toBe(404);

    const liste = karteikarteListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/karten`, { cookie })).json());
    expect(liste).toHaveLength(2);
  });
});

describe("Turny formuliert die Frage zur Wiederholung um, ausser die Karte ist gesperrt", () => {
  test("entsperrt: Turny stellt dieselbe Frage mit anderen Worten, die Karte selbst bleibt", async () => {
    u = await umgebungErstellen(["karteikarten-schreiben.sse", "karteikarte-umformulieren.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { themaId, karten } = await kartenSchreiben(u, cookie);
    const l2 = karten.find((k) => k.kurznummer === "L2");
    if (!l2) throw new Error("Keine Karte");
    await u.anfrage(`/api/karten/${l2.id}`, { cookie, methode: "PATCH", body: { gesperrt: false } });

    const antwort = await u.anfrage(`/api/karten/${l2.id}/frage`, { cookie, body: {} });

    expect(antwort.status).toBe(200);
    expect(await antwort.json()).toEqual({ frage: "Wodurch entlasten ACE-Hemmer ein schwaches Herz?", umformuliert: true });
    const anfrage = JSON.stringify(u.api.anfragen[1]);
    expect(anfrage).toContain("Warum entlastet ein ACE-Hemmer das insuffiziente Herz?");
    expect(anfrage).toContain("Er senkt die Nachlast");
    const liste = karteikarteListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/karten`, { cookie })).json());
    expect(liste.find((k) => k.id === l2.id)?.frage).toBe("Warum entlastet ein ACE-Hemmer das insuffiziente Herz?");
  });

  test("gesperrt, wie jede neue Karte: die Frage kommt wörtlich, ohne Aufruf an das Modell", async () => {
    u = await umgebungErstellen(["karteikarten-schreiben.sse", "karteikarte-umformulieren.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { karten } = await kartenSchreiben(u, cookie);
    const l2 = karten.find((k) => k.kurznummer === "L2");
    if (!l2) throw new Error("Keine Karte");

    const antwort = await u.anfrage(`/api/karten/${l2.id}/frage`, { cookie, body: {} });

    expect(antwort.status).toBe(200);
    expect(await antwort.json()).toEqual({ frage: "Warum entlastet ein ACE-Hemmer das insuffiziente Herz?", umformuliert: false });
    expect(u.api.anfragen).toHaveLength(1);
  });

  test("ist das Kostenlimit erreicht, kommt die Frage wörtlich", async () => {
    u = await umgebungErstellen(["karteikarten-schreiben.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { karten } = await kartenSchreiben(u, cookie);
    const id = karten[0]?.id ?? "";
    await u.anfrage(`/api/karten/${id}`, { cookie, methode: "PATCH", body: { gesperrt: false } });
    await u.alsVerwaltung("UPDATE person SET kostenlimit_dollar = 0");

    const antwort = await u.anfrage(`/api/karten/${id}/frage`, { cookie, body: {} });

    expect(antwort.status).toBe(200);
    expect(await antwort.json()).toMatchObject({ frage: karten[0]?.frage, umformuliert: false });
    expect(u.api.anfragen).toHaveLength(1);
  });
});

const MINUTE = 60_000;
const TAG = 24 * 60 * MINUTE;

describe("Fälligkeit nach FSRS", () => {
  // Erwartete Abstände aus den Standardwerten von FSRS-6: Lernschritte 1 und 10 Minuten für neue Karten. Richtig ist
  // "gut", falsch ist "nochmal" (Ticket 156).
  test.each([
    ["richtig", 10 * MINUTE],
    ["falsch", 1 * MINUTE],
  ] as const)("eine neue Karte, selbst bewertet als %s, ist danach im Abstand nach FSRS fällig, gespeichert", async (ergebnis, abstand) => {
    u = await umgebungErstellen(["karteikarten-schreiben.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { themaId, karten } = await kartenSchreiben(u, cookie);
    const id = karten[0]?.id ?? "";
    const vorher = Date.now();

    const antwort = await u.anfrage(`/api/karten/${id}/wiederholung`, { cookie, body: { ergebnis, sicherheit: 50 } });

    expect(antwort.status).toBe(200);
    const nachher = Date.now();
    const liste = karteikarteListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/karten`, { cookie })).json());
    const faellig = new Date(liste.find((k) => k.id === id)?.faellig ?? 0).getTime();
    expect(faellig).toBeGreaterThanOrEqual(vorher + abstand);
    expect(faellig).toBeLessThanOrEqual(nachher + abstand);
  });

  test("der Abstand wächst: zweimal richtig nacheinander, beim zweiten Mal erst nach dem Lernschritt", async () => {
    u = await umgebungErstellen(["karteikarten-schreiben.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { karten } = await kartenSchreiben(u, cookie);
    const id = karten[0]?.id ?? "";

    await u.anfrage(`/api/karten/${id}/wiederholung`, { cookie, body: { ergebnis: "richtig", sicherheit: 90 } });
    const zweite = karteikarteSchema.parse(
      await (await u.anfrage(`/api/karten/${id}/wiederholung`, { cookie, body: { ergebnis: "richtig", sicherheit: 90 } })).json(),
    );

    // Nach dem letzten Lernschritt wechselt die Karte in die Wiederholung, der Abstand misst dann ganze Tage.
    expect(new Date(zweite.faellig).getTime() - Date.now()).toBeGreaterThan(TAG - MINUTE);
  });

  test("ein unbekanntes Ergebnis nimmt der Server nicht an", async () => {
    u = await umgebungErstellen(["karteikarten-schreiben.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { karten } = await kartenSchreiben(u, cookie);

    const antwort = await u.anfrage(`/api/karten/${karten[0]?.id ?? ""}/wiederholung`, { cookie, body: { ergebnis: "super", sicherheit: 90 } });

    expect(antwort.status).toBe(400);
  });
});

describe("Export nach Anki", () => {
  // Format nach der Anleitung von Anki, "Importing > Text Files": UTF-8, Kopfzeilen #schlüssel:wert, Felder mit
  // Trennzeichen, Zeilenumbruch oder Anführungszeichen in Anführungszeichen, darin " verdoppelt.
  test("eine Textdatei mit Vorder- und Rückseite pro Karte, die Anki über Datei, Importieren liest", async () => {
    u = await umgebungErstellen(["karteikarten-schreiben.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { themaId, karten } = await kartenSchreiben(u, cookie);
    const l1 = karten.find((k) => k.kurznummer === "L1");
    await u.anfrage(`/api/karten/${l1?.id ?? ""}`, {
      cookie,
      methode: "PATCH",
      body: { frage: '#1 Was heisst "Nachlast"?', antwort: "Widerstand\tgegen den Auswurf" },
    });

    const antwort = await u.anfrage(`/api/themen/${themaId}/karten/anki`, { cookie });

    expect(antwort.status).toBe(200);
    expect(antwort.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(antwort.headers.get("content-disposition")).toBe(
      `attachment; filename="karteikarten.txt"; filename*=UTF-8''Herzinsuffizienz%20-%20Karteikarten.txt`,
    );
    expect(await antwort.text()).toBe(
      [
        "#separator:tab",
        "#html:false",
        "#guid column:1",
        "#columns:ID\tVorderseite\tRückseite",
        `${l1?.id ?? ""}\t"#1 Was heisst ""Nachlast""?"\t"Widerstand\tgegen den Auswurf"`,
        `${karten.find((k) => k.kurznummer === "L2")?.id ?? ""}\tWarum entlastet ein ACE-Hemmer das insuffiziente Herz?\t"Er senkt die Nachlast,\ndas Herz pumpt gegen weniger Widerstand."`,
        "",
      ].join("\n"),
    );
  });

  test("fremde Themen gibt es nicht", async () => {
    u = await umgebungErstellen(["karteikarten-schreiben.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { themaId } = await kartenSchreiben(u, cookie);
    const fremd = await personAnmelden(u, "mara");

    expect((await u.anfrage(`/api/themen/${themaId}/karten/anki`, { cookie: fremd })).status).toBe(404);
  });
});

describe("Import aus Anki (Ticket 673)", () => {
  const DATEI = [
    "#separator:tab",
    "#html:true",
    "#guid column:1",
    "#notetype column:2",
    "#deck column:3",
    "#tags column:6",
    'a1\tEinfach\tMedizin::Herz\tWas heisst Vorlast?\t"Füllung,<br>am Ende der ""Diastole"""\tkreislauf',
    'a2\tEinfach\tMedizin::Herz\tWas ist Nachlast?\t"<div>Widerstand</div>\n<img src=""x.png"">"\t',
    "a3\tEinfach\tMedizin::Herz\tWas ist Nachlast?\tdoppelt\t",
    'a4\tEinfach\tMedizin::Herz\t"<img src=""y.png"">"\tein Bild\t',
    "",
  ].join("\n");
  const importieren = (umgebung: Umgebung, cookie: string, themaId: string, body: object) =>
    umgebung.anfrage(`/api/themen/${themaId}/karten/anki`, { cookie, body: { text: DATEI, dateiname: "Notizen", ...body } });

  test("zuerst eine Vorschau, dann gesperrte Karten unter einem Lernziel, beim zweiten Mal keine", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "anki673");
    const themaId = await themaAnlegen(u, cookie, "Herz");
    const umgebung = u;
    const lernziele = async () => lernzielListeSchema.parse(await (await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json());

    const vorschau = ankiImportAntwortSchema.parse(await (await importieren(u, cookie, themaId, {})).json());
    expect(vorschau).toMatchObject({ name: "Herz", anzahl: 2, doppelt: 1, ohneText: 1, mitMedien: 1, karten: [] });
    expect(await lernziele()).toEqual([]);

    const antwort = await importieren(u, cookie, themaId, { name: "Kreislauf", uebernehmen: true });
    expect(antwort.status).toBe(201);
    const { karten } = ankiImportAntwortSchema.parse(await antwort.json());
    expect(karten.map((k) => [k.kurznummer, k.frage, k.antwort, k.gesperrt])).toEqual([
      ["L1", 'Was heisst Vorlast?', 'Füllung,\nam Ende der "Diastole"', true],
      ["L1", "Was ist Nachlast?", "Widerstand", true],
    ]);
    expect((await lernziele()).map((l) => l.wortlaut)).toEqual(["Kreislauf"]);

    const nochmals = await importieren(u, cookie, themaId, { name: "Kreislauf", uebernehmen: true });
    expect(ankiImportAntwortSchema.parse(await nochmals.json())).toMatchObject({ anzahl: 0, doppelt: 3 });
    expect(await lernziele()).toHaveLength(1);
    expect(u.api.anfragen).toHaveLength(0);
  });

  test("eine falsche oder zu grosse Datei und ein fremdes Thema lehnt der Server ab", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "anki674");
    const themaId = await themaAnlegen(u, cookie, "Herz");
    const paket = await importieren(u, cookie, themaId, { text: "PK\u0003\u0004collection" });
    expect(paket.status).toBe(400);
    expect(await paket.json()).toMatchObject({ code: "format_unbekannt" });
    const text = Array.from({ length: 2001 }, (_, i) => `Frage ${String(i)}\tAntwort`).join("\n");
    expect((await importieren(u, cookie, themaId, { text })).status).toBe(413);
    const fremd = await personAnmelden(u, "anki675");
    expect((await importieren(u, fremd, themaId, {})).status).toBe(404);
  });
});

describe("Eigene Karteikarte (Ticket 490)", () => {
  const schreiben = (umgebung: Umgebung, cookie: string, themaId: string, lernziel: object) =>
    umgebung.anfrage(`/api/themen/${themaId}/karten/eigene`, { cookie, body: { frage: "Was hemmt Aspirin?", antwort: "Die COX, irreversibel.", lernziel } });

  test("zu einem Lernziel des Themas, sofort fällig, gesperrt und ohne Modellaufruf", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "ben490");
    const { themaId, ziele } = await themaMitLernzielen(u, cookie);
    const antwort = await schreiben(u, cookie, themaId, { id: ziele[1] });
    expect(antwort.status).toBe(201);
    expect(karteikarteSchema.parse(await antwort.json())).toMatchObject({ kurznummer: "L2", frage: "Was hemmt Aspirin?", gesperrt: true });
    expect(u.api.anfragen).toHaveLength(0);
  });

  test("mit neuem Lernziel, das im Thema und in seinem Plan steht", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "ben491");
    const themaId = await themaAnlegen(u, cookie, "Schmerz");
    const karte = karteikarteSchema.parse(await (await schreiben(u, cookie, themaId, { neu: "die Wirkung von Aspirin erklären" })).json());
    expect(karte.kurznummer).toBe("L1");
    const ziele = lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json());
    expect(ziele.map((l) => [l.wortlaut, l.stand])).toEqual([["die Wirkung von Aspirin erklären", "open"]]);
    expect(await (await u.anfrage(`/api/themen/${themaId}/lernzielplan`, { cookie })).text()).toContain(ziele[0]?.id);
  });

  test("ein Lernziel aus einem anderen Thema und ein fremdes Thema gehen nicht, und nichts entsteht", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "ben492");
    const fremd = await personAnmelden(u, "eva492");
    const { themaId, ziele } = await themaMitLernzielen(u, cookie);
    const anderes = await themaAnlegen(u, cookie, "Schmerz");
    expect((await schreiben(u, cookie, anderes, { id: ziele[0] })).status).toBe(404);
    expect((await schreiben(u, fremd, themaId, { neu: "Fremdes" })).status).toBe(404);
    expect(lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json())).toHaveLength(2);
  });
});
