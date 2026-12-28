import { afterEach, describe, expect, test } from "vitest";
import type { Auftrag, Kompaktierbar, VerlaufsEintrag, Werkzeuge } from "../src/server/gateway";
import { kontoAnlegen } from "../src/server/konto";
import { ZUSAMMENFASSEN_AB_MAX } from "../src/shared/schemas";
import { umgebungErstellen, type Umgebung } from "./umgebung";

// Kompaktierung im Gateway, Ticket 34. Siehe 01-architektur.md, "Kompaktierung" und "Was der Code dem Modell mitgibt".
// Die API des Anbieters ist durch Aufnahmen ersetzt. Die Meldungen "Kontext zu lang" in test/aufnahmen/**/zu-lang.json
// sind von Hand geschrieben, nach den Beispielmeldungen je Anbieter in pi (github.com/badlogic/pi-mono,
// packages/ai/src/utils/overflow.ts, Commit e2e8a4f vom 30.11.2026).

let u: Umgebung;
afterEach(async () => {
  await u.schliessen();
});

const nichts = () => Promise.resolve();

/** Text mit ungefähr `tokens` Tokens in der Schätzung des Gateways, 4 Zeichen pro Token. */
function lang(tokens: number, wort = "Herz"): string {
  return `${wort} `.repeat(Math.ceil((tokens * 4) / (wort.length + 1))).slice(0, tokens * 4);
}

/** Was `speichern` bekam, in der Reihenfolge der Aufrufe. */
type Gespeichert = { ersetzt: number; durch: VerlaufsEintrag[] }[];

function kompaktierbar(zuletztGemeldet: number | null = null): Kompaktierbar & { gespeichert: Gespeichert } {
  const gespeichert: Gespeichert = [];
  return {
    ab: ZUSAMMENFASSEN_AB_MAX,
    zuletztGemeldet,
    gespeichert,
    speichern: (ersetzt, durch) => {
      gespeichert.push({ ersetzt, durch });
      return Promise.resolve();
    },
  };
}

async function auftragFuer(name: string, teile: Partial<Auftrag>): Promise<Auftrag> {
  const { personId } = await kontoAnlegen(u.auth, { benutzername: name, startpasswort: "start-passwort-k" });
  return { personId, zweck: "gespraech", regeln: "Regeln für alle", rahmen: "Rahmen der Person", verlauf: [], ...teile };
}

/** Ein langes altes Gespräch und eine kurze neue Frage der Person. Alt ist über 20 000 Tokens, also kompaktierbar. */
function gespraech(): VerlaufsEintrag[] {
  return [
    { rolle: "person", text: `Erklär mir die Vorlast. ${lang(25_000)}` },
    { rolle: "turny", text: "Die Vorlast ist die Füllung des Ventrikels am Ende der Diastole." },
    { rolle: "person", text: "Und die Nachlast?" },
  ];
}

/** Texte der Nachrichten einer Anfrage an die Messages-API, ohne Cache-Marken. */
function texte(anfrage: unknown): string[] {
  const { messages } = anfrage as { messages: { content: { type: string; text?: string }[] }[] };
  return messages.flatMap((m) => m.content.map((c) => c.text ?? `[${c.type}]`));
}

describe("Meldet der Anbieter 'Kontext zu lang'", () => {
  test("kompaktiert das Gateway, hält das Ergebnis fest und schickt die Anfrage einmal neu", async () => {
    u = await umgebungErstellen([{ datei: "zu-lang.json", status: 400 }, "zusammenfassung.sse", "hallo.sse"]);
    const k = kompaktierbar();
    const auftrag = await auftragFuer("kai", { verlauf: gespraech(), kompaktierung: k });

    const text = await u.gateway.antworten(auftrag, nichts);

    expect(text).toBe("Hallo, ich bin Turny. Was möchtest du lernen?");
    expect(u.api.anfragen).toHaveLength(3);
    const zusammenfassung = "Die Person hat die Vorlast als Füllung des Ventrikels erklärt. Offen ist die Nachlast.";
    expect(k.gespeichert).toEqual([{ ersetzt: 1, durch: [{ rolle: "zusammenfassung", text: zusammenfassung }] }]);
    expect(texte(u.api.anfragen[2])).toEqual([
      `<zusammenfassung>\n${zusammenfassung}\n</zusammenfassung>`,
      "Die Vorlast ist die Füllung des Ventrikels am Ende der Diastole.",
      "Und die Nachlast?",
    ]);
  });
});

describe.each([
  { wahl: { anbieter: "openai" as const, modell: "gpt-5.5" }, ordner: "openai/" },
  { wahl: { anbieter: "google" as const, modell: "gemini-flash-latest" }, ordner: "google/" },
  { wahl: { anbieter: "mistral" as const, modell: "mistral-medium-latest" }, ordner: "mistral/" },
  { wahl: { anbieter: "openrouter" as const, modell: "anthropic/claude-haiku-5.5" }, ordner: "openrouter/" },
])("Meldung 'Kontext zu lang' von $wahl.anbieter", ({ wahl, ordner }) => {
  test("das Gateway erkennt sie, kompaktiert und schickt die Anfrage einmal neu", async () => {
    // Die Zusammenfassung kommt hier aus hallo.sse: Es geht um den Ablauf, nicht um ihren Inhalt.
    u = await umgebungErstellen([{ datei: `${ordner}zu-lang.json`, status: 400 }, `${ordner}hallo.sse`, `${ordner}hallo.sse`], wahl);
    const k = kompaktierbar();
    const auftrag = await auftragFuer(`kai_${wahl.anbieter}`, { verlauf: gespraech(), kompaktierung: k });

    const text = await u.gateway.antworten(auftrag, nichts);

    expect(text).toContain("Hallo");
    expect(u.api.anfragen).toHaveLength(3);
    expect(k.gespeichert).toHaveLength(1);
    expect(k.gespeichert[0]?.ersetzt).toBe(1);
    expect(JSON.stringify(u.api.anfragen[2])).not.toContain(lang(100));
    expect(JSON.stringify(u.api.anfragen[2])).toContain("Und die Nachlast?");
  });
});

describe("Ohne Kompaktierung im Auftrag", () => {
  test("geht die Meldung 'Kontext zu lang' an den Aufrufer, ohne zweite Anfrage", async () => {
    u = await umgebungErstellen([{ datei: "zu-lang.json", status: 400 }]);
    const auftrag = await auftragFuer("kim", { verlauf: gespraech() });

    await expect(u.gateway.antworten(auftrag, nichts)).rejects.toThrow("prompt is too long");
    expect(u.api.anfragen).toHaveLength(1);
  });
});

describe("Grenze von 170 000 Tokens", () => {
  test("meldete der Anbieter zuletzt 170 000 Eingabe-Tokens, kompaktiert das Gateway vor dem Aufruf", async () => {
    u = await umgebungErstellen(["zusammenfassung.sse", "hallo.sse"]);
    const k = kompaktierbar(170_000);
    const auftrag = await auftragFuer("kurt", { verlauf: gespraech(), kompaktierung: k });

    await u.gateway.antworten(auftrag, nichts);

    expect(u.api.anfragen).toHaveLength(2);
    expect(k.gespeichert).toHaveLength(1);
    expect(texte(u.api.anfragen[1])[0]).toContain("<zusammenfassung>");
  });

  test("Ticket 634: stellt die Person den Wert tiefer, kompaktiert das Gateway schon dort", async () => {
    u = await umgebungErstellen(["zusammenfassung.sse", "hallo.sse"]);
    const k = { ...kompaktierbar(8000), ab: 8000 };
    const auftrag = await auftragFuer("kira", { verlauf: gespraech(), kompaktierung: k });

    await u.gateway.antworten(auftrag, nichts);

    expect(u.api.anfragen).toHaveLength(2);
    expect(k.gespeichert).toHaveLength(1);
  });

  test("bei 169 999 gemeldeten Tokens geht der Auftrag unverändert hinaus", async () => {
    u = await umgebungErstellen(["hallo.sse"]);
    const k = kompaktierbar(169_999);
    const auftrag = await auftragFuer("karla", { verlauf: gespraech(), kompaktierung: k });

    await u.gateway.antworten(auftrag, nichts);

    expect(u.api.anfragen).toHaveLength(1);
    expect(k.gespeichert).toEqual([]);
  });

  test("meldet der Anbieter nichts, gilt die Schätzung der Eingabe", async () => {
    u = await umgebungErstellen(["zusammenfassung.sse", "hallo.sse"]);
    const k = kompaktierbar(null);
    const verlauf: VerlaufsEintrag[] = [
      { rolle: "person", text: lang(90_000) },
      { rolle: "turny", text: lang(90_000, "Vorlast") },
      { rolle: "person", text: "Weiter?" },
    ];
    const auftrag = await auftragFuer("knut", { verlauf, kompaktierung: k });

    await u.gateway.antworten(auftrag, nichts);

    expect(u.api.anfragen).toHaveLength(2);
    expect(k.gespeichert[0]?.ersetzt).toBe(2);
  });
});

/** Die Werkzeuge einer Session über der Zeichengrenze. Die Tests rufen sie nie auf. */
const werkzeuge: Werkzeuge = {
  suche: () => Promise.resolve({ text: "", schritt: { art: "suche", anfrage: "", treffer: 0 } }),
  seitenLesen: () => Promise.resolve({ text: "", schritt: { art: "seiten", dokument: "D1", von: 1, bis: 1 } }),
};

describe("Was die Kompaktierung mit dem älteren Verlauf macht", () => {
  test("altes Material und alte Suchtreffer werden Verweise auf Dokument und Seite, nicht zusammengefasst", async () => {
    u = await umgebungErstellen(["zusammenfassung.sse", "hallo.sse"]);
    const k = kompaktierbar(170_000);
    const auftrag = await auftragFuer("mara", {
      werkzeuge,
      verlauf: [
        { rolle: "material", text: "Dokument D1: Skript.pdf, 80 Seiten\nInhaltsverzeichnis:\n- S. 12 Vorlast" },
        { rolle: "suchtreffer", text: "Suche nach „Afterload“: keine Treffer." },
        { rolle: "person", text: `Erklär die Vorlast. ${lang(1_000)}` },
        { rolle: "material", text: `Gelesen: D1 S. 12 bis 13\n\n[D1 S. 12]\nZ1 ${lang(9_000, "Seitentext")}\n\n[D1 S. 13]\nZ1 Füllung` },
        { rolle: "suchtreffer", text: `Suche nach „Nachlast“:\n[D1 S. 33] ${lang(9_000, "Treffertext")}\n[D1 S. 12] Vorlast` },
        { rolle: "turny", text: "Die Vorlast ist die Füllung." },
        { rolle: "person", text: lang(19_000) },
      ],
      kompaktierung: k,
    });

    await u.gateway.antworten(auftrag, nichts);

    expect(k.gespeichert[0]?.durch).toEqual([
      { rolle: "material", text: "Dokument D1: Skript.pdf, 80 Seiten\nInhaltsverzeichnis:\n- S. 12 Vorlast" },
      { rolle: "suchtreffer", text: "Suche nach „Afterload“: keine Treffer." },
      { rolle: "zusammenfassung", text: expect.stringContaining("Vorlast") as string },
      {
        rolle: "material",
        text: "Hier stand früher der Text dieser Seiten, jetzt nur als Verweis: [D1 S. 12] [D1 S. 13]\nHole den Text bei Bedarf mit seiten_lesen.",
      },
      {
        rolle: "suchtreffer",
        text: "Hier stand früher Suchtreffer auf diesen Seiten, jetzt nur als Verweis: [D1 S. 33] [D1 S. 12]\nHole den Text bei Bedarf mit seiten_lesen.",
      },
    ]);
    // Das Lehrmodell bekommt vom Material nur die Verweise, also nichts zum Zusammenfassen.
    expect(JSON.stringify(u.api.anfragen[0])).not.toContain("Seitentext");
    expect(JSON.stringify(u.api.anfragen[0])).not.toContain("Treffertext");
  });

  test("ohne Werkzeuge, also unter der Zeichengrenze, bleibt das Material ganz: Turny könnte es nicht zurückholen", async () => {
    u = await umgebungErstellen(["zusammenfassung.sse", "hallo.sse"]);
    const k = kompaktierbar(170_000);
    const material = `Dokument D1: Skript.pdf\n\n[D1 S. 1]\nZ1 ${lang(5_000)}`;
    const auftrag = await auftragFuer("milo", {
      verlauf: [{ rolle: "material", text: material }, ...gespraech()],
      kompaktierung: k,
    });

    await u.gateway.antworten(auftrag, nichts);

    expect(k.gespeichert[0]?.durch[0]).toEqual({ rolle: "material", text: material });
  });

  test("falsche Antworten, Fehlvorstellungen und abgelehnte Werkzeugaufrufe bleiben im Wortlaut", async () => {
    u = await umgebungErstellen(["zusammenfassung.sse", "hallo.sse"]);
    const k = kompaktierbar(170_000);
    const frage: VerlaufsEintrag = { rolle: "turny", text: "<frage>Was erhöht die Vorlast?</frage>", wortlaut: true };
    const falsch: VerlaufsEintrag = { rolle: "person", text: "Die Nachlast, weil der Druck sinkt.", wortlaut: true };
    const abgelehnt: VerlaufsEintrag = {
      rolle: "abgelehnt",
      text: "seiten_lesen D9 S. 1 bis 3: Kein Dokument D9 in dieser Session. Die Kürzel sind D1.",
    };
    const auftrag = await auftragFuer("mia", {
      werkzeuge,
      verlauf: [
        { rolle: "person", text: lang(10_000) },
        frage,
        falsch,
        abgelehnt,
        { rolle: "turny", text: lang(10_000, "Vorlast") },
        // Die letzte Nachricht füllt das unveränderte Ende allein.
        { rolle: "person", text: lang(20_000) },
      ],
      kompaktierung: k,
    });

    await u.gateway.antworten(auftrag, nichts);

    expect(k.gespeichert[0]?.durch).toEqual([
      { rolle: "zusammenfassung", text: expect.any(String) as string },
      frage,
      falsch,
      abgelehnt,
    ]);
    // Das Lehrmodell sieht sie als erhalten markiert, damit es sie nicht nacherzählt.
    expect(JSON.stringify(u.api.anfragen[0])).toContain("[Person, bleibt im Wortlaut]\\nDie Nachlast, weil der Druck sinkt.");
    expect(texte(u.api.anfragen[1])).toContain(`<abgelehnt>\n${abgelehnt.text}\n</abgelehnt>`);
  });
});

describe("Caching nach der Kompaktierung", () => {
  test("Regeln, Rahmen und der unveränderte Anfang des Verlaufs bleiben vorn, mit denselben Cache-Marken", async () => {
    u = await umgebungErstellen(["hallo.sse", "zusammenfassung.sse", "hallo.sse", "weiter.sse"]);
    const material = `Dokument D1: Skript.pdf\n\n[D1 S. 1]\nZ1 Vorlast`;
    const vorher = await auftragFuer("nele", { verlauf: [{ rolle: "material", text: material }, ...gespraech()] });
    await u.gateway.antworten(vorher, nichts);

    const k = kompaktierbar(170_000);
    const auftrag: Auftrag = { ...vorher, kompaktierung: k };
    await u.gateway.antworten(auftrag, nichts);
    // Der nächste Turn: Der Aufrufer hat den kompaktierten Anfang gespeichert und hängt neue Nachrichten an.
    const gespeichert = k.gespeichert[0];
    if (!gespeichert) throw new Error("nichts gespeichert");
    const naechster: Auftrag = {
      ...vorher,
      verlauf: [
        ...gespeichert.durch,
        ...gespraech().slice(gespeichert.ersetzt - 1),
        { rolle: "turny", text: "Hallo, ich bin Turny. Was möchtest du lernen?" },
        { rolle: "person", text: "Die Nachlast." },
      ],
      kompaktierung: kompaktierbar(30_000),
    };
    await u.gateway.antworten(naechster, nichts);

    const [vor, , nach, danach] = u.api.anfragen as { system: unknown; messages: { content: unknown[] }[] }[];
    expect(nach?.system).toEqual(vor?.system);
    expect(nach?.messages[0]?.content[0]).toEqual(vor?.messages[0]?.content[0]);
    expect(JSON.stringify(nach).split('"cache_control"').length - 1).toBe(3);
    // Der nächste Turn beginnt Byte für Byte wie die Anfrage nach der Kompaktierung, bis zu ihrer letzten Nachricht.
    const ohneMarken = (x: unknown) => JSON.parse(JSON.stringify(x).replaceAll(/,"cache_control":\{"type":"ephemeral"\}/g, "")) as unknown;
    const anzahl = nach?.messages.length ?? 0;
    expect(ohneMarken(danach?.messages.slice(0, anzahl - 1))).toEqual(ohneMarken(nach?.messages.slice(0, anzahl - 1)));
    expect(ohneMarken(danach?.system)).toEqual(ohneMarken(nach?.system));
  });

  test("ein zweiter Anlauf mit demselben Gespräch beginnt mit dem kompaktierten Verlauf, ohne neue Kompaktierung", async () => {
    u = await umgebungErstellen(["zusammenfassung.sse", "hallo.sse", "weiter.sse"]);
    const k = kompaktierbar(170_000);
    const auftrag = await auftragFuer("noah", { verlauf: gespraech(), kompaktierung: k });

    await u.gateway.antworten(auftrag, nichts);
    await u.gateway.antworten({ ...auftrag, wechselnd: { sitzung: "Zweiter Anlauf" } }, nichts);

    expect(u.api.anfragen).toHaveLength(3);
    expect(k.gespeichert).toHaveLength(1);
    expect(texte(u.api.anfragen[2])[0]).toContain("<zusammenfassung>");
  });
});
