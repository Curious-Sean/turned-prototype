import { afterEach, describe, expect, test } from "vitest";
import { verbrauchLesen } from "../src/server/gateway";
import { alsPerson } from "../src/server/db/client";
import { ZEICHEN_GANZ } from "../src/server/material";
import { lageLesen } from "../src/server/plan";
import { REGELN_FUER_ALLE } from "../src/server/turny";
import {
  fehlerSchema,
  lernzielListeSchema,
  lernzielSchema,
  lernzielVorschlagListeSchema,
  themaSchema,
  themenplanSchema,
} from "../src/shared/schemas";
import { pdfBauen, type TestSeite } from "./pdf";
import { idAus, hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Lernziele vorschlagen, Ticket 11. Siehe 03-lernablauf.md ("Thema anlegen", Schritt 4), 02-datenmodell.md ("Lernziel")
// und 01-architektur.md ("Was der Code dem Modell mitgibt"). Die Messages-API ist durch Aufnahmen ersetzt.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

/** Die ID der Person hinter dem Cookie. */
function personVon(umgebung: Umgebung, cookie: string): string {
  return idAus(cookie);
}

/** Die Blöcke vor dem Verlauf: Regeln, dann Rahmen der Person (Reihenfolge aus Ticket 44). */
function systemBloecke(anfrage: unknown): string[] {
  return (anfrage as { system: { text: string }[] }).system.map((b) => b.text);
}

const SKRIPT = { name: "skript.txt", daten: "Herzinsuffizienz hat viele Ursachen. ACE-Hemmer senken die Nachlast." };

describe("Turny schlägt Lernziele vor", () => {
  test("schlägt mit den Lernzielen Fachzeichen fürs Thema vor, die Wahl der Person geht vor (Ticket 555)", async () => {
    u = await umgebungErstellen(["lernziele-vorschlag-fachzeichen.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const themaId = await themaAnlegen(u, cookie, "Organische Chemie");
    expect((await u.anfrage(`/api/themen/${themaId}/lernziele/vorschlag`, { cookie, body: {} })).status).toBe(200);
    const thema = async () => themaSchema.parse(await (await u?.anfrage(`/api/themen/${themaId}`, { cookie }))?.json());
    expect((await thema()).fachzeichen).toEqual(["strukturformeln"]);

    await u.anfrage(`/api/themen/${themaId}`, { cookie, methode: "PATCH", body: { fachzeichen: [] } });
    expect((await thema()).fachzeichen).toEqual([]);
  });

  test("aus dem Material, jedes mit Denkstufe, woran man es erkennt und Fundstelle", async () => {
    u = await umgebungErstellen(["lernziele-vorschlag.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const themaId = await themaAnlegen(u, cookie, "Herzinsuffizienz");
    const { id: dokumentId } = (await (await hochladen(u, cookie, themaId, SKRIPT)).json()) as { id: string };

    const antwort = await u.anfrage(`/api/themen/${themaId}/lernziele/vorschlag`, { cookie, body: {} });

    expect(antwort.status).toBe(200);
    const vorschlag = lernzielVorschlagListeSchema.parse(await antwort.json());
    // Ticket 705: Das einzige Dokument steht an jedem Vorschlag, auch ohne Fundstelle.
    expect(vorschlag).toEqual([
      {
        wortlaut: "die Ursachen der Herzinsuffizienz nennen",
        denkstufe: "remember",
        erkennbarAn: "Du zählst ohne Hilfe mindestens drei Ursachen auf.",
        fundstelle: "S. 1",
        dokumentId,
        grundlagen: [],
      },
      {
        wortlaut: "erklären, warum ACE-Hemmer bei Herzinsuffizienz helfen",
        denkstufe: "understand",
        erkennbarAn: "Du beschreibst die Senkung der Nachlast in eigenen Worten.",
        fundstelle: "S. 2",
        dokumentId,
        grundlagen: [0],
      },
      // Turny nennt das Lernziel selbst als Grundlage. Der Code lässt nur Grundlagen weiter oben gelten.
      {
        wortlaut: "für einen Fall die passende Therapie wählen",
        denkstufe: "apply",
        erkennbarAn: "Du wählst bei einem neuen Fall ein Medikament und begründest es.",
        fundstelle: null,
        dokumentId,
        grundlagen: [1],
      },
    ]);
  });

  test("Turny sieht das Material mit Seitenmarken und den Rahmen des Themas, der Aufruf zählt mit Zweck lernziele", async () => {
    u = await umgebungErstellen(["lernziele-vorschlag.sse"]);
    const cookie = await personAnmelden(u, "mara");
    const angelegt = await u.anfrage("/api/themen", {
      cookie,
      body: { name: "Herzinsuffizienz", zweck: "pruefung", rahmen: { weglassen: "Kinderkardiologie" } },
    });
    const themaId = themaSchema.parse(await angelegt.json()).id;
    await hochladen(u, cookie, themaId, SKRIPT);

    await u.anfrage(`/api/themen/${themaId}/lernziele/vorschlag`, { cookie, body: {} });

    const anfrage = JSON.stringify(u.api.anfragen[0]);
    expect(anfrage).toContain(JSON.stringify(`<material>\nDokument D1: skript.txt\n\n[S. 1]\n${SKRIPT.daten}\n</material>`).slice(1, -1));
    expect(anfrage).toContain("Thema: Herzinsuffizienz");
    expect(anfrage).toContain("Zweck: vor allem für eine Prüfung");
    expect(anfrage).toContain("Weglassen: Kinderkardiologie");
    // Unter der Grenze steht das Material ganz im Auftrag, die Werkzeuge sind gesperrt (Ticket 55).
    expect(u.api.anfragen[0]).toMatchObject({ tool_choice: { type: "none" } });
    const verbrauch = await verbrauchLesen(u.db, personVon(u, cookie));
    expect(verbrauch.map((v) => v.zweck)).toEqual(["lernziele"]);
  });

  test("die Regeln stehen zuerst und gleich für alle Personen, die Form der Antwort bleibt, Ticket 54", async () => {
    u = await umgebungErstellen(["lernziele-vorschlag.sse", "lernziele-vorschlag.sse"]);
    for (const [name, weglassen] of [["rosa", "Kinderkardiologie"], ["rudi", "Pharmakologie"]] as const) {
      const cookie = await personAnmelden(u, name);
      const angelegt = await u.anfrage("/api/themen", {
        cookie,
        body: { name: `Herz ${name}`, zweck: "praxis", rahmen: { weglassen } },
      });
      const themaId = themaSchema.parse(await angelegt.json()).id;
      await hochladen(u, cookie, themaId, SKRIPT);
      await u.anfrage(`/api/themen/${themaId}/lernziele/vorschlag`, { cookie, body: {} });
    }

    const [regelnRosa, rahmenRosa] = systemBloecke(u.api.anfragen[0]);
    const [regelnRudi, rahmenRudi] = systemBloecke(u.api.anfragen[1]);
    expect(regelnRudi).toBe(regelnRosa);
    expect(regelnRosa?.startsWith(`${REGELN_FUER_ALLE}\n\n`)).toBe(true);
    expect(regelnRosa).toContain("Schlage 3 bis 12 Lernziele vor");
    expect(regelnRosa).toContain(
      '{"lernziele":[{"wortlaut":"...","denkstufe":"understand","erkennbarAn":"...","fundstelle":"D1 S. 3","grundlagen":[1],"gruppe":"..."}],"fachzeichen":[]}',
    );
    expect(regelnRosa).toContain("Fertig ist der Vorschlag");
    expect(rahmenRosa).toContain("Weglassen: Kinderkardiologie");
    expect(rahmenRudi).toContain("Weglassen: Pharmakologie");
  });

  test("eine Bildbeschreibung steht bei ihrer Seite, weil Turny das Bild selbst nicht sieht", async () => {
    u = await umgebungErstellen(["lernziele-vorschlag.sse"]);
    const cookie = await personAnmelden(u, "mira");
    const themaId = await themaAnlegen(u, cookie, "Herzinsuffizienz");
    await hochladen(u, cookie, themaId, SKRIPT);
    await u.alsVerwaltung(
      `INSERT INTO bildbeschreibung (person_id, dokument_id, nr, text)
       SELECT person_id, dokument_id, nr, 'Schema des Frank-Starling-Mechanismus' FROM seite
       WHERE dokument_id IN (SELECT id FROM dokument WHERE thema_id = '${themaId}') AND nr = 1`,
    );

    await u.anfrage(`/api/themen/${themaId}/lernziele/vorschlag`, { cookie, body: {} });

    expect(JSON.stringify(u.api.anfragen[0])).toContain("Bildbeschreibung: Schema des Frank-Starling-Mechanismus");
  });

  test("ohne Material schlägt Turny allgemeine Lernziele aus dem Namen vor, ohne Fundstelle", async () => {
    u = await umgebungErstellen(["lernziele-allgemein.sse"]);
    const cookie = await personAnmelden(u, "nils");
    const themaId = await themaAnlegen(u, cookie, "Statistik");

    const antwort = await u.anfrage(`/api/themen/${themaId}/lernziele/vorschlag`, { cookie, body: {} });

    expect(antwort.status).toBe(200);
    expect(lernzielVorschlagListeSchema.parse(await antwort.json())).toEqual([
      {
        wortlaut: "die Grundbegriffe der Statistik in eigenen Worten erklären",
        denkstufe: "understand",
        erkennbarAn: "Du erklärst Mittelwert und Streuung an einem Beispiel.",
        fundstelle: null,
        grundlagen: [],
        // Ticket 710: Der Name der Gruppe kommt bis in die Auswahl, von dort speichert ihn die Person mit.
        gruppe: "Streuung verstehen",
      },
    ]);
    // Die Regeln nennen den Tag, die Nachrichten tragen ohne Material keinen.
    expect(JSON.stringify((u.api.anfragen[0] as { messages: unknown }).messages)).not.toContain("<material>");
  });

  test("zwei Dokumente: die Fundstelle verliert ihr Kürzel und nennt die Stelle ihres Dokuments, Ticket 196", async () => {
    u = await umgebungErstellen(["lernziele-zwei-dokumente.sse"]);
    const cookie = await personAnmelden(u, "petra");
    const themaId = await themaAnlegen(u, cookie, "Herzinsuffizienz");
    await hochladen(u, cookie, themaId, SKRIPT);
    await hochladen(u, cookie, themaId, { name: "digitalis.txt", daten: "Digoxin hemmt die Na-K-ATPase." });

    const antwort = await u.anfrage(`/api/themen/${themaId}/lernziele/vorschlag`, { cookie, body: {} });

    expect(JSON.stringify(u.api.anfragen[0])).toContain("Dokument D2: digitalis.txt");
    const vorschlag = lernzielVorschlagListeSchema.parse(await antwort.json());
    expect(vorschlag[0]?.dokumentId).not.toBe(vorschlag[1]?.dokumentId);
    expect(vorschlag.map((l) => l.dokumentId === undefined)).toEqual([false, false, true]);
    expect(vorschlag.map((l) => [l.fundstelle, l.dokument])).toEqual([
      ["S. 1", 0],
      ["S. 1", 1],
      [null, undefined],
    ]);
  });

  test("solange ein Dokument eingelesen wird, wartet der Vorschlag und ruft Turny nicht", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "olga");
    const themaId = await themaAnlegen(u, cookie);
    await hochladen(u, cookie, themaId, SKRIPT);
    await u.alsVerwaltung(`UPDATE dokument SET status = 'wird_eingelesen' WHERE thema_id = '${themaId}'`);

    const antwort = await u.anfrage(`/api/themen/${themaId}/lernziele/vorschlag`, { cookie, body: {} });

    expect(antwort.status).toBe(409);
    expect(fehlerSchema.parse(await antwort.json()).code).toBe("material_wird_eingelesen");
    expect(u.api.anfragen).toHaveLength(0);
  });

  test("für das Thema einer anderen Person gibt es keinen Vorschlag", async () => {
    u = await umgebungErstellen();
    const themaId = await themaAnlegen(u, await personAnmelden(u, "paul"));

    const antwort = await u.anfrage(`/api/themen/${themaId}/lernziele/vorschlag`, {
      cookie: await personAnmelden(u, "quentin"),
      body: {},
    });

    expect(antwort.status).toBe(404);
    expect(u.api.anfragen).toHaveLength(0);
  });
});

/** 20 Zeilen zu je 100 Zeichen: 78 solche Seiten haben zusammen mehr als `ZEICHEN_GANZ` Zeichen. */
const ZEILEN = Array.from({ length: 20 }, () => "Kreislauf und Herz. ".repeat(5).trim());

/**
 * Ein Skript mit 80 Seiten in drei Teilen. `dicht`: zusammen mehr als `ZEICHEN_GANZ` Zeichen, sonst kurze Seiten wie
 * Folien. Digoxin steht nur auf Seite 33, Amiodaron nur auf Seite 78.
 */
function achtzig(dicht: boolean): TestSeite[] {
  return Array.from({ length: 80 }, (_, i): TestSeite => {
    const nr = i + 1;
    if (nr === 33) return { zeilen: ["Digitalis", "Digoxin hemmt die Na-K-ATPase."] };
    if (nr === 78) return { zeilen: ["Antiarrhythmika", "Amiodaron verlängert das Aktionspotential."] };
    return { zeilen: [`Kapitel ${String(nr)}`, ...(dicht ? ZEILEN : [`Kreislauf und Herz, Abschnitt ${String(nr)}.`])] };
  });
}
const ACHTZIG = achtzig(true);
const ACHTZIG_GLIEDERUNG = [
  { titel: "Grundlagen", seite: 1 },
  { titel: "Digitalis", seite: 31 },
  { titel: "Rhythmusstörungen", seite: 61 },
];

/** Der Inhalt aller Werkzeugergebnisse in einer Anfrage an die Messages-API. */
function werkzeugergebnisse(anfrage: unknown): string[] {
  const { messages } = anfrage as { messages: { content: string | { type: string; content?: unknown }[] }[] };
  return messages.flatMap((m) =>
    typeof m.content === "string"
      ? []
      : m.content
          .filter((c) => c.type === "tool_result")
          .map((c) => (typeof c.content === "string" ? c.content : JSON.stringify(c.content))),
  );
}

describe("Turny schlägt weitere Lernziele vor, Ticket 274", () => {
  const VORHANDEN = {
    wortlaut: "Die Ursachen der Herzinsuffizienz nennen.",
    denkstufe: "remember",
    erkennbarAn: "Du zählst drei Ursachen auf.",
    grundlagen: [],
  };

  test("Turny sieht die vorhandenen Lernziele, und ein Vorschlag mit dem Wortlaut eines vorhandenen erscheint nicht", async () => {
    u = await umgebungErstellen(["lernziele-vorschlag.sse"]);
    const cookie = await personAnmelden(u, "wanda");
    const themaId = await themaAnlegen(u, cookie, "Herzinsuffizienz");
    await hochladen(u, cookie, themaId, SKRIPT);
    await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie, body: { lernziele: [VORHANDEN] } });

    const antwort = await u.anfrage(`/api/themen/${themaId}/lernziele/vorschlag`, { cookie, body: {} });

    expect(antwort.status).toBe(200);
    const vorschlag = lernzielVorschlagListeSchema.parse(await antwort.json());
    // Die Aufnahme nennt das vorhandene Lernziel an erster Stelle. Die Grundlagen zählen danach unter den übrigen.
    expect(vorschlag.map((v) => [v.wortlaut, v.grundlagen])).toEqual([
      ["erklären, warum ACE-Hemmer bei Herzinsuffizienz helfen", []],
      ["für einen Fall die passende Therapie wählen", [0]],
    ]);
    const anfrage = JSON.stringify(u.api.anfragen[0]);
    expect(anfrage).toContain("<vorhandene_lernziele>\\n- Die Ursachen der Herzinsuffizienz nennen.\\n</vorhandene_lernziele>");
  });

  test("die Lernziele, die im Dialog Neues Thema erst als Entwurf stehen, schlägt Turny nicht noch einmal vor (Ticket 561)", async () => {
    u = await umgebungErstellen(["lernziele-vorschlag.sse"]);
    const cookie = await personAnmelden(u, "wera");
    const themaId = await themaAnlegen(u, cookie, "Herzinsuffizienz");
    await hochladen(u, cookie, themaId, SKRIPT);

    const antwort = await u.anfrage(`/api/themen/${themaId}/lernziele/vorschlag`, {
      cookie,
      body: { entwuerfe: ["die Ursachen der Herzinsuffizienz nennen"] },
    });

    const vorschlag = lernzielVorschlagListeSchema.parse(await antwort.json());
    expect(vorschlag.map((v) => v.wortlaut)).toEqual([
      "erklären, warum ACE-Hemmer bei Herzinsuffizienz helfen",
      "für einen Fall die passende Therapie wählen",
    ]);
    expect(JSON.stringify(u.api.anfragen[0])).toContain("<vorhandene_lernziele>\\n- die Ursachen der Herzinsuffizienz nennen\\n</vorhandene_lernziele>");
  });

  test("findet Turny nichts Weiteres, ist der Vorschlag leer und kein Fehler", async () => {
    u = await umgebungErstellen(["lernziele-keine-weiteren.sse"]);
    const cookie = await personAnmelden(u, "willi");
    const themaId = await themaAnlegen(u, cookie, "Herzinsuffizienz");
    await hochladen(u, cookie, themaId, SKRIPT);
    await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie, body: { lernziele: [VORHANDEN] } });

    const antwort = await u.anfrage(`/api/themen/${themaId}/lernziele/vorschlag`, { cookie, body: {} });

    expect(antwort.status).toBe(200);
    expect(await antwort.json()).toEqual([]);
  });
});

describe(`Bis ${String(ZEICHEN_GANZ)} Zeichen steht das Material für den Vorschlag ganz im Auftrag, Ticket 409`, () => {
  test("80 Folien mit wenig Text: alle Seiten im Auftrag, die Werkzeuge gesperrt", async () => {
    u = await umgebungErstellen(["lernziele-vorschlag.sse"]);
    const cookie = await personAnmelden(u, "frieda");
    const themaId = await themaAnlegen(u, cookie, "Herzinsuffizienz");
    await hochladen(u, cookie, themaId, { name: "folien.pdf", daten: pdfBauen(achtzig(false), ACHTZIG_GLIEDERUNG) });

    await u.anfrage(`/api/themen/${themaId}/lernziele/vorschlag`, { cookie, body: {} });

    const auftrag = JSON.stringify(u.api.anfragen[0]);
    expect(auftrag).toContain("[S. 78]\\nAntiarrhythmika\\nAmiodaron verlängert das Aktionspotential.");
    expect(u.api.anfragen[0]).toMatchObject({ tool_choice: { type: "none" } });
  });
});

describe(`Über ${String(ZEICHEN_GANZ)} Zeichen holt Turny die Seiten für den Vorschlag selbst, Ticket 55`, () => {
  test("80 Seiten: Inhaltsverzeichnis statt Seiten, Lernziele nach Seite 30 belegen gelesene Seiten", async () => {
    u = await umgebungErstellen(["lernziele-seiten-lesen.sse", "lernziele-nach-lesen.sse"]);
    const cookie = await personAnmelden(u, "vera");
    const themaId = await themaAnlegen(u, cookie, "Herzinsuffizienz");
    await hochladen(u, cookie, themaId, { name: "skript.pdf", daten: pdfBauen(ACHTZIG, ACHTZIG_GLIEDERUNG) });

    const antwort = await u.anfrage(`/api/themen/${themaId}/lernziele/vorschlag`, { cookie, body: {} });

    expect(antwort.status).toBe(200);
    const [erste, zweite] = u.api.anfragen;
    // Im Auftrag steht das ganze Inhaltsverzeichnis, keine Seite, und nichts fehlt. Turny darf die Werkzeuge nutzen.
    const auftrag = JSON.stringify(erste);
    expect(auftrag).toContain("Dokument D1: skript.pdf, 80 Seiten");
    expect(auftrag).toContain("S. 31 Digitalis");
    expect(auftrag).toContain("S. 61 Rhythmusstörungen");
    expect(auftrag).not.toContain("Kreislauf und Herz");
    expect(auftrag).not.toContain("fehlen hier");
    expect(erste).toMatchObject({ tool_choice: { type: "auto" } });
    // Seiten lesen gibt Seiten nach Seite 30 zurück.
    const gelesen = werkzeugergebnisse(zweite).join("\n");
    expect(gelesen).toContain("Digoxin hemmt die Na-K-ATPase.");
    expect(gelesen).toContain("Amiodaron verlängert das Aktionspotential.");
    // Fundstellen auf gelesenen Seiten bleiben. Seite 50 hat Turny nicht gelesen: Die Fundstelle fällt weg.
    const vorschlag = lernzielVorschlagListeSchema.parse(await antwort.json());
    expect(vorschlag.map((l) => l.fundstelle)).toEqual(["S. 33", "S. 78", null]);
    // Beide Runden zählen mit Zweck lernziele.
    const verbrauch = await verbrauchLesen(u.db, personVon(u, cookie));
    expect(verbrauch.map((v) => v.zweck)).toEqual(["lernziele", "lernziele"]);
  });
});

describe("Lernziele speichern", () => {
  const ZWEI = [
    { wortlaut: "die Ursachen nennen", denkstufe: "remember", erkennbarAn: "Du zählst drei Ursachen auf.", grundlagen: [] },
    { wortlaut: "die Therapie begründen", denkstufe: "understand", erkennbarAn: "Du erklärst die Nachlast.", grundlagen: [0] },
  ];

  async function themaMitZweck(umgebung: Umgebung, cookie: string, zweck: string): Promise<string> {
    const antwort = await umgebung.anfrage("/api/themen", { cookie, body: { name: "Kardiologie", zweck } });
    return themaSchema.parse(await antwort.json()).id;
  }

  test("mit Kurznummer, Denkstufe, erkennbar an, Grundlagen, Stand offen und Priorität normal", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "rita");
    const themaId = await themaMitZweck(u, cookie, "pruefung");

    const antwort = await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie, body: { lernziele: ZWEI } });

    expect(antwort.status).toBe(201);
    const gespeichert = lernzielListeSchema.parse(await antwort.json());
    const [erstes, zweites] = gespeichert;
    expect(erstes).toMatchObject({
      kurznummer: "L1",
      wortlaut: "die Ursachen nennen",
      denkstufe: "remember",
      erkennbarAn: "Du zählst drei Ursachen auf.",
      prioritaet: "normal",
      stand: "open",
      ausKontextEntfernt: false,
      grundlagen: [],
    });
    expect(zweites).toMatchObject({ kurznummer: "L2", grundlagen: [erstes?.id] });
    const gelesen = await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie });
    expect(lernzielListeSchema.parse(await gelesen.json())).toEqual(gespeichert);
  });

  test("der Zweck setzt keine Priorität: vorgeschlagene und eigene Lernziele starten mit normal", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "sven");
    const EIGENES = { wortlaut: "ein EKG selbst befunden", denkstufe: "understand", erkennbarAn: "", grundlagen: [] };
    for (const zweck of ["pruefung", "praxis", "beides"]) {
      const themaId = await themaMitZweck(u, cookie, zweck);
      const antwort = await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie, body: { lernziele: [...ZWEI, EIGENES] } });
      expect(lernzielListeSchema.parse(await antwort.json()).map((l) => l.prioritaet)).toEqual(["normal", "normal", "normal"]);
    }
  });

  test("die Datenbank nimmt als Priorität nur niedrig, normal oder hoch an", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "uwe");
    const themaId = await themaAnlegen(u, cookie);
    await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie, body: { lernziele: ZWEI } });

    await u.alsVerwaltung(`UPDATE lernziel SET prioritaet = 'hoch' WHERE nr = 1`);
    await expect(u.alsVerwaltung(`UPDATE lernziel SET prioritaet = 'sehr hoch' WHERE nr = 2`)).rejects.toThrow(
      /lernziel_prioritaet/,
    );

    const gelesen = await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie });
    expect(lernzielListeSchema.parse(await gelesen.json()).map((l) => l.prioritaet)).toEqual(["hoch", "normal"]);
  });

  test("weitere Lernziele zählen die Kurznummer weiter", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "tina");
    const themaId = await themaAnlegen(u, cookie);
    await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie, body: { lernziele: ZWEI } });

    const antwort = await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie, body: { lernziele: ZWEI.slice(0, 1) } });

    expect(lernzielListeSchema.parse(await antwort.json()).map((l) => l.kurznummer)).toEqual(["L1", "L2", "L3"]);
  });

  test("eine Grundlage muss weiter oben stehen, sonst speichert der Server nichts", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "uwe");
    const themaId = await themaAnlegen(u, cookie);
    const kreis = [{ ...ZWEI[0], grundlagen: [1] }, ZWEI[1]];

    const antwort = await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie, body: { lernziele: kreis } });

    expect(antwort.status).toBe(400);
    const gelesen = await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie });
    expect(await gelesen.json()).toEqual([]);
  });

  test("ins Thema einer anderen Person speichert niemand", async () => {
    u = await umgebungErstellen();
    const themaId = await themaAnlegen(u, await personAnmelden(u, "vera"));
    const fremd = await personAnmelden(u, "walter");

    const antwort = await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie: fremd, body: { lernziele: ZWEI } });

    expect(antwort.status).toBe(404);
    expect((await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie: fremd })).status).toBe(404);
  });
});

describe("Priorität ändern und selbst abhaken, Ticket 35", () => {
  const EINS = [{ wortlaut: "die Ursachen nennen", denkstufe: "remember", erkennbarAn: "", grundlagen: [] }];

  async function einLernziel(umgebung: Umgebung, cookie: string): Promise<{ themaId: string; id: string }> {
    const themaId = await themaAnlegen(umgebung, cookie);
    const antwort = await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, { cookie, body: { lernziele: EINS } });
    const [l] = lernzielListeSchema.parse(await antwort.json());
    if (!l) throw new Error("Kein Lernziel");
    return { themaId, id: l.id };
  }

  test("die Person setzt niedrig, normal oder hoch, die Themenseite liest den neuen Wert", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "nora");
    const { themaId, id } = await einLernziel(u, cookie);

    for (const prioritaet of ["hoch", "niedrig", "normal"]) {
      const antwort = await u.anfrage(`/api/lernziele/${id}`, { methode: "PATCH", cookie, body: { prioritaet } });
      expect(antwort.status).toBe(200);
      expect(lernzielSchema.parse(await antwort.json())).toMatchObject({ id, prioritaet, kurznummer: "L1" });
      const gelesen = await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie });
      expect(lernzielListeSchema.parse(await gelesen.json()).map((l) => l.prioritaet)).toEqual([prioritaet]);
    }
  });

  test("andere Stufen und andere Felder nimmt der Server nicht an", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "otto");
    const { themaId, id } = await einLernziel(u, cookie);

    for (const body of [{ prioritaet: "sehr hoch" }, { stand: "unaided" }, {}]) {
      const antwort = await u.anfrage(`/api/lernziele/${id}`, { methode: "PATCH", cookie, body });
      expect(antwort.status).toBe(400);
      expect(fehlerSchema.parse(await antwort.json()).code).toBe("ungueltige_eingabe");
    }
    const gelesen = await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie });
    expect(lernzielListeSchema.parse(await gelesen.json())).toMatchObject([{ prioritaet: "normal", stand: "open" }]);
  });

  test("Selbst abhaken: der Haken setzt den Stand selbst, Abhaken stellt den Stand davor wieder her", async () => {
    const umgebung = await umgebungErstellen();
    u = umgebung;
    const cookie = await personAnmelden(u, "rosa");
    const { themaId, id } = await einLernziel(u, cookie);
    await u.alsVerwaltung(`UPDATE lernziel SET stand = 'hinted' WHERE id = '${id}'`);
    const stand = async () =>
      lernzielListeSchema.parse(await (await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json())[0]?.stand;

    const gesetzt = await u.anfrage(`/api/lernziele/${id}`, { methode: "PATCH", cookie, body: { selbst: true } });
    expect(gesetzt.status).toBe(200);
    expect(lernzielSchema.parse(await gesetzt.json()).stand).toBe("selbst");
    // Ein zweiter Haken vergisst den Stand davor nicht.
    await u.anfrage(`/api/lernziele/${id}`, { methode: "PATCH", cookie, body: { selbst: true } });
    expect(await stand()).toBe("selbst");

    const zurueck = await u.anfrage(`/api/lernziele/${id}`, { methode: "PATCH", cookie, body: { selbst: false } });
    expect(zurueck.status).toBe(200);
    expect(lernzielSchema.parse(await zurueck.json()).stand).toBe("hinted");
    expect(await stand()).toBe("hinted");
  });

  test("Selbst abhaken: den Haken entfernen ohne Haken ändert nichts, ohne gemerkten Stand wird es offen", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "sami");
    const { id } = await einLernziel(u, cookie);
    await u.alsVerwaltung(`UPDATE lernziel SET stand = 'wrong' WHERE id = '${id}'`);

    const ohneHaken = await u.anfrage(`/api/lernziele/${id}`, { methode: "PATCH", cookie, body: { selbst: false } });
    expect(lernzielSchema.parse(await ohneHaken.json()).stand).toBe("wrong");

    await u.alsVerwaltung(`UPDATE lernziel SET stand = 'selbst' WHERE id = '${id}'`);
    const zurueck = await u.anfrage(`/api/lernziele/${id}`, { methode: "PATCH", cookie, body: { selbst: false } });
    expect(lernzielSchema.parse(await zurueck.json()).stand).toBe("open");
  });

  test("das Lernziel einer anderen Person bleibt, wie es ist", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "paula");
    const { themaId, id } = await einLernziel(u, cookie);
    const fremd = await personAnmelden(u, "quirin");

    const antwort = await u.anfrage(`/api/lernziele/${id}`, { methode: "PATCH", cookie: fremd, body: { prioritaet: "hoch" } });

    expect(antwort.status).toBe(404);
    const gelesen = await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie });
    expect(lernzielListeSchema.parse(await gelesen.json()).map((l) => l.prioritaet)).toEqual(["normal"]);
  });
});

describe("Kurzbeschreibung", () => {
  test("Turny schreibt sie aus Thema und Lernzielen, das Thema behält sie", async () => {
    u = await umgebungErstellen(["kurzbeschreibung.sse"]);
    const cookie = await personAnmelden(u, "xaver");
    const themaId = await themaAnlegen(u, cookie, "Herzinsuffizienz");
    await u.anfrage(`/api/themen/${themaId}/lernziele`, {
      cookie,
      body: {
        lernziele: [
          { wortlaut: "die Ursachen nennen", denkstufe: "remember", erkennbarAn: "Du zählst drei auf.", grundlagen: [] },
        ],
      },
    });

    const antwort = await u.anfrage(`/api/themen/${themaId}/kurzbeschreibung`, { cookie, body: {} });

    expect(antwort.status).toBe(200);
    const text = "Ursachen und Therapie der Herzinsuffizienz, vom Verständnis bis zur Wahl der Medikamente.";
    expect(themaSchema.parse(await antwort.json()).kurzbeschreibung).toBe(text);
    const gelesen = await u.anfrage(`/api/themen/${themaId}`, { cookie });
    expect(themaSchema.parse(await gelesen.json()).kurzbeschreibung).toBe(text);
    expect(JSON.stringify(u.api.anfragen[0])).toContain("L1: die Ursachen nennen");
    const verbrauch = await verbrauchLesen(u.db, personVon(u, cookie));
    expect(verbrauch.map((v) => v.zweck)).toEqual(["kurzbeschreibung"]);
  });

  test("die Regeln für alle stehen zuerst, dahinter der Auftrag mit höchstens 25 Wörtern, der Rahmen folgt, Ticket 54", async () => {
    u = await umgebungErstellen(["kurzbeschreibung.sse"]);
    const cookie = await personAnmelden(u, "zora");
    const themaId = await themaAnlegen(u, cookie, "Herzinsuffizienz");

    await u.anfrage(`/api/themen/${themaId}/kurzbeschreibung`, { cookie, body: {} });

    const [regeln, rahmen] = systemBloecke(u.api.anfragen[0]);
    expect(regeln?.startsWith(`${REGELN_FUER_ALLE}\n\n`)).toBe(true);
    expect(regeln).toContain("höchstens 25 Wörtern");
    expect(regeln).toContain("Fertig ist der Satz");
    expect(rahmen).toContain("Thema: Herzinsuffizienz");
  });

  test("ein neues Thema hat noch keine", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "yvonne");
    const antwort = await u.anfrage("/api/themen", { cookie, body: { name: "Lunge", zweck: "beides" } });
    expect(themaSchema.parse(await antwort.json()).kurzbeschreibung).toBe("");
  });
});

describe("Plan der Lernziele bearbeiten, Tickets 168 und 218", () => {
  const DREI = [
    { wortlaut: "die Ursachen nennen", denkstufe: "remember", erkennbarAn: "", grundlagen: [] },
    { wortlaut: "die Therapie begründen", denkstufe: "understand", erkennbarAn: "", grundlagen: [0] },
    { wortlaut: "einen Fall lösen", denkstufe: "apply", erkennbarAn: "", grundlagen: [1] },
  ];

  async function dreiLernziele(umgebung: Umgebung, cookie: string): Promise<{ themaId: string; ids: string[] }> {
    const themaId = await themaAnlegen(umgebung, cookie);
    const antwort = await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, { cookie, body: { lernziele: DREI } });
    return { themaId, ids: lernzielListeSchema.parse(await antwort.json()).map((l) => l.id) };
  }

  async function planLesen(umgebung: Umgebung, cookie: string, themaId: string): Promise<unknown> {
    const antwort = await umgebung.anfrage(`/api/themen/${themaId}/lernzielplan`, { cookie });
    expect(antwort.status).toBe(200);
    return antwort.json();
  }

  /** Turnys Vorschlag für DREI: die Reihenfolge aus den Grundlagen. */
  function vorschlag(ids: string[]) {
    const [a = "", b = "", c = ""] = ids;
    return { schritte: { [a]: 1, [b]: 2, [c]: 3 }, pfeile: [{ von: a, nach: b }, { von: b, nach: c }], gruppen: [], wieVorschlag: true };
  }

  // Ticket 298: Turny bildet beim Vorschlag die Lernzielgruppen, getrennt vom Pfad. Die Person ordnet sie auf der
  // Themenseite um, "Vorschlag von Turny" stellt Turnys Gruppen wieder her.
  test("Turny bildet Lernzielgruppen, die Person ändert sie, \"Vorschlag von Turny\" stellt sie wieder her", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "selma");
    const themaId = await themaAnlegen(u, cookie);
    const mitGruppe = DREI.map((l, i) => ({ ...l, gruppe: i < 2 ? "Krankheit verstehen" : "Anwenden" }));
    const antwort = await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie, body: { lernziele: mitGruppe } });
    const [a = "", b = "", c = ""] = lernzielListeSchema.parse(await antwort.json()).map((l) => l.id);

    const turny = themenplanSchema.parse(await planLesen(u, cookie, themaId));
    expect(turny.gruppen.map((g) => [g.name, g.lernziele])).toEqual([
      ["Krankheit verstehen", [a, b]],
      ["Anwenden", [c]],
    ]);

    const [erste] = turny.gruppen;
    const plan = { schritte: turny.schritte, pfeile: turny.pfeile, gruppen: [{ id: erste?.id ?? "", name: "Alles", lernziele: [c, a] }] };
    expect((await u.anfrage(`/api/themen/${themaId}/lernzielplan`, { methode: "PUT", cookie, body: plan })).status).toBe(200);
    expect(await planLesen(u, cookie, themaId)).toEqual({ ...plan, wieVorschlag: false });

    await u.anfrage(`/api/themen/${themaId}/lernzielplan`, { methode: "DELETE", cookie });
    expect(await planLesen(u, cookie, themaId)).toEqual(turny);
  });

  test("die Person speichert Schritte und Pfeile, \"Vorschlag von Turny\" setzt auf Turnys Vorschlag zurück", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "selma");
    const { themaId, ids } = await dreiLernziele(u, cookie);
    const [a = "", b = "", c = ""] = ids;
    expect(await planLesen(u, cookie, themaId)).toEqual(vorschlag(ids));

    const plan = { schritte: { [a]: 2, [b]: 1, [c]: null }, pfeile: [{ von: b, nach: a }], gruppen: [] };
    const gespeichert = await u.anfrage(`/api/themen/${themaId}/lernzielplan`, { methode: "PUT", cookie, body: plan });

    expect(gespeichert.status).toBe(200);
    expect(await planLesen(u, cookie, themaId)).toEqual({ ...plan, wieVorschlag: false });

    const zurueck = await u.anfrage(`/api/themen/${themaId}/lernzielplan`, { methode: "DELETE", cookie });
    expect(zurueck.status).toBe(200);
    expect(await planLesen(u, cookie, themaId)).toEqual(vorschlag(ids));
  });

  // Ticket 218: Es gibt eine einzige Quelle für den Plan. Die Grundlagen der Lernziele sind die Pfeile der Person.
  test("die Lernziele des Themas haben als Grundlagen die Pfeile, die die Person gesetzt hat", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "selma");
    const { themaId, ids } = await dreiLernziele(u, cookie);
    const [a = "", b = "", c = ""] = ids;

    await u.anfrage(`/api/themen/${themaId}/lernzielplan`, {
      methode: "PUT",
      cookie,
      body: { schritte: { [a]: 1, [b]: 2, [c]: 3 }, pfeile: [{ von: a, nach: c }] },
    });

    const lernziele = lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json());
    expect(lernziele.map((l) => l.grundlagen)).toEqual([[], [], [a]]);
  });

  test("ein Lernziel aus einem anderen Thema nimmt der Server nicht an", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "timo");
    const { themaId, ids } = await dreiLernziele(u, cookie);
    const { ids: andere } = await dreiLernziele(u, cookie);

    const antwort = await u.anfrage(`/api/themen/${themaId}/lernzielplan`, {
      methode: "PUT",
      cookie,
      body: { schritte: { [ids[0] ?? ""]: 1 }, pfeile: [{ von: ids[0], nach: andere[0] }] },
    });

    expect(antwort.status).toBe(400);
    expect(await planLesen(u, cookie, themaId)).toEqual(vorschlag(ids));
  });

  test("den Plan im Thema einer anderen Person sieht und ändert niemand", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "ulla");
    const { themaId, ids } = await dreiLernziele(u, cookie);
    const fremd = await personAnmelden(u, "veit");
    const pfad = `/api/themen/${themaId}/lernzielplan`;

    expect((await u.anfrage(pfad, { cookie: fremd })).status).toBe(404);
    expect((await u.anfrage(pfad, { methode: "PUT", cookie: fremd, body: { schritte: { [ids[0] ?? ""]: 1 }, pfeile: [] } })).status).toBe(404);
    expect((await u.anfrage(pfad, { methode: "DELETE", cookie: fremd })).status).toBe(404);
    expect(await planLesen(u, cookie, themaId)).toEqual(vorschlag(ids));
  });
});

describe("Lernziele nur aus gewählten Dokumenten, Ticket 704", () => {
  test("Turny sieht nur die gewählten, ein anderes darf noch eingelesen werden, ein fremdes lehnt der Server ab", async () => {
    u = await umgebungErstellen(["lernziele-vorschlag.sse"]);
    const cookie = await personAnmelden(u, "rita");
    const themaId = await themaAnlegen(u, cookie, "Herzinsuffizienz");
    const id = async (antwort: Response) => ((await antwort.json()) as { id: string }).id;
    const skript = await id(await hochladen(u, cookie, themaId, SKRIPT));
    const digitalis = await id(await hochladen(u, cookie, themaId, { name: "digitalis.txt", daten: "Digoxin hemmt die Na-K-ATPase." }));
    await u.alsVerwaltung(`UPDATE dokument SET status = 'wird_eingelesen' WHERE id = '${digitalis}'`);
    const vorschlag = async (dokumentIds: string[]) => u?.anfrage(`/api/themen/${themaId}/lernziele/vorschlag`, { cookie, body: { dokumentIds } });

    expect((await vorschlag([skript, digitalis]))?.status).toBe(409);
    expect((await vorschlag([skript]))?.status).toBe(200);
    expect(JSON.stringify(u.api.anfragen[0])).not.toContain("digitalis.txt");

    const andere = await personAnmelden(u, "ruth");
    const fremd = await id(await hochladen(u, andere, await themaAnlegen(u, andere, "Niere"), SKRIPT));
    expect((await vorschlag([fremd]))?.status).toBe(404);

    await u.alsVerwaltung(`UPDATE dokument SET status = 'fehlgeschlagen' WHERE id = '${digitalis}'`);
    const ohneText = await vorschlag([digitalis]);
    expect(ohneText?.status).toBe(409);
    expect(fehlerSchema.parse(await ohneText?.json()).code).toBe("datei_unlesbar");
    expect(u.api.anfragen).toHaveLength(1);
  });
});

describe("Fundstelle am Lernziel, Ticket 705", () => {
  test("bleibt nach dem Speichern, Turny sieht sie in der Session, ein fremdes Dokument fällt weg", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "sina");
    const themaId = await themaAnlegen(u, cookie, "Herzinsuffizienz");
    const id = async (antwort: Response) => ((await antwort.json()) as { id: string }).id;
    const skript = await id(await hochladen(u, cookie, themaId, SKRIPT));
    const andere = await personAnmelden(u, "sven");
    const fremd = await id(await hochladen(u, andere, await themaAnlegen(u, andere, "Niere"), SKRIPT));
    const ziel = (wortlaut: string, dokumentId: string) => ({ wortlaut, denkstufe: "understand", erkennbarAn: "", dokumentId, fundstelle: "S. 1" });

    const antwort = await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie, body: { lernziele: [ziel("die Ursachen erklären", skript), ziel("die Niere erklären", fremd)] } });

    const ziele = lernzielListeSchema.parse(await antwort.json());
    expect(ziele.map((l) => [l.dokumentId, l.fundstelle])).toEqual([
      [skript, "S. 1"],
      [undefined, undefined],
    ]);

    const gestartet = await u.anfrage("/api/sessions", {
      cookie,
      body: { themaId, dokumentIds: [skript], lernzielIds: ziele.map((l) => l.id), vorwissen: "erstes_lernen", fokus: "verstehen", tiefe: "standard" },
    });
    expect(gestartet.status).toBe(201);
    const sessionId = await id(gestartet);
    const personId = personVon(u, cookie);
    const lage = await alsPerson(u.db, personId, (tx) => lageLesen(tx, personId, sessionId));
    expect([...(lage?.fundstellen ?? [])]).toEqual([[ziele[0]?.id, "D1 S. 1"]]);
  });
});
