import { afterEach, describe, expect, test } from "vitest";
import { entscheiderMitLehrmodell, REGELN_ENTSCHEIDER, type Einordnung, type Entscheider } from "../src/server/entscheider";
import type { Auftrag, Gateway } from "../src/server/gateway";
import { lernhandlungenLesen, wegDerEingabe } from "../src/server/lernhandlung";
import { KostenlimitErreicht, verbrauchLesen } from "../src/server/gateway";
import {
  gespraechSchema,
  lernzielListeSchema,
  sessionSchema,
  type Gespraech,
  type SchrittEingabe,
} from "../src/shared/schemas";
import { idAus, ANTWORT_MIT_BEGRUENDUNG, alleEreignisse, hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Der Entscheider leitet weiter, Ticket 19. Siehe 01-architektur.md, "Entscheider", 03-lernablauf.md, "Abweichung" und
// "Lernhandlung". Die Messages-API ist durch Aufnahmen ersetzt, der Entscheider meist durch eine feste Einordnung.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

const MOTIVATIONAL: Einordnung = {
  weiterleitung: "abweichung",
  eigenerVersuch: false,
  diagrammArt: null,
  lernhandlung: "kein_lernanliegen",
  art: "organisatorisches",
  konfidenz: null,
};

/** Die drei Aussagen zu den Absichten, keine trifft zu (Ticket 692). */
const KEINE_ABSICHT = { absicht_antwort: "nein", absicht_plan: "nein", absicht_motivation: "nein" };

const EINSCHAETZUNG = "Schreibe alles auf, was du über „Der Kreislauf“ weisst und wo du dich unsicher fühlst.";

/** Lena startet eine Session zu zwei Lernzielen mit einem Dokument, Turny plant sie mit plan.sse. */
async function sessionMitPlan(umgebung: Umgebung, cookie: string): Promise<string> {
  const themaId = await themaAnlegen(umgebung, cookie, "Herzinsuffizienz");
  const hochgeladen = await hochladen(umgebung, cookie, themaId, { name: "skript.txt", daten: "ACE-Hemmer senken die Nachlast." });
  const { id: dokumentId } = (await hochgeladen.json()) as { id: string };
  const lernziele = lernzielListeSchema.parse(
    await (
      await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, {
        cookie,
        body: {
          lernziele: [
            { wortlaut: "den Kreislauf beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] },
            { wortlaut: "erklären, wie ACE-Hemmer wirken", denkstufe: "understand", erkennbarAn: "", grundlagen: [0] },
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

async function gespraech(umgebung: Umgebung, cookie: string, id: string): Promise<Gespraech> {
  const antwort = await umgebung.anfrage(`/api/sessions/${id}/gespraech`, { cookie });
  expect(antwort.status).toBe(200);
  return gespraechSchema.parse(await antwort.json());
}

async function eingeben(umgebung: Umgebung, cookie: string, id: string, eingabe: SchrittEingabe) {
  const antwort = await umgebung.anfrage(`/api/sessions/${id}/turny`, { cookie, body: eingabe });
  expect(antwort.status).toBe(200);
  return alleEreignisse(antwort);
}

describe("Abweichung", () => {
  test("eine motivationale Abweichung zeigt die Grobfrage ohne Aufruf des Lehrmodells", async () => {
    u = await umgebungErstellen(["plan.sse"], undefined, { entscheider: MOTIVATIONAL });
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);

    const ereignisse = await eingeben(u, cookie, id, { text: "Wozu brauch ich das überhaupt?", sicherheit: null });

    // Nur der Plan rief das Modell.
    expect(u.api.anfragen).toHaveLength(1);
    const danach = await gespraech(u, cookie, id);
    const eigene = danach.nachrichten.at(-1);
    expect(eigene).toMatchObject({ rolle: "person", text: "Wozu brauch ich das überhaupt?" });
    expect(ereignisse).toEqual([{ art: "grobfrage", nachrichtId: eigene?.id }]);
    expect(danach.grobfragen).toEqual([{ nachrichtId: eigene?.id, gewaehlt: null, feinfrage: null, laeuft: false }]);
    // Die Abweichung beantwortet die Frage nicht, sie bleibt offen.
    expect(danach.offen).toEqual({ art: "einschaetzung", text: EINSCHAETZUNG });
  });
});

function personVon(umgebung: Umgebung, cookie: string): string {
  return idAus(cookie);
}

describe("Lernhandlung", () => {
  test("jede Eingabe bekommt die Lernhandlung des Entscheiders, gespeichert und nie angezeigt", async () => {
    const KURZ_BEGRUENDET = "Weniger Nachlast, Herz spart.";
    u = await umgebungErstellen(["plan.sse", "schritt-probe-1.sse", "schritt-probe-2.sse"], undefined, {
      entscheider: entscheiderNach({ "Die Nachlast.": { lernhandlung: "reaktiv", art: "antwort_ohne_begruendung" } }),
    });
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);

    const gesehen = [
      // Kurz und ohne Signalwort: Der Code überstimmt den Entscheider nicht.
      ...(await eingeben(u, cookie, id, { text: KURZ_BEGRUENDET, sicherheit: 50 })),
      ...(await eingeben(u, cookie, id, { text: "Die Nachlast.", sicherheit: 90 })),
    ];

    const nachrichten = (await gespraech(u, cookie, id)).nachrichten.filter((n) => n.rolle === "person");
    expect(await lernhandlungenLesen(u.db, personVon(u, cookie), id)).toEqual([
      { nachrichtId: nachrichten[0]?.id, versuchId: null, lernhandlung: "proaktiv", art: "antwort_mit_begruendung", eingeordnetVon: "entscheider", konfidenz: null },
      { nachrichtId: nachrichten[1]?.id, versuchId: null, lernhandlung: "reaktiv", art: "antwort_ohne_begruendung", eingeordnetVon: "entscheider", konfidenz: null },
    ]);
    // Weder die Person noch Turny bekommt sie zu sehen.
    const sichtbar = JSON.stringify(gesehen) + JSON.stringify(await gespraech(u, cookie, id)) + JSON.stringify(u.api.anfragen);
    for (const wort of ["proaktiv", "reaktiv", "antwort_mit_begruendung", "antwort_ohne_begruendung", "Lernhandlung"]) {
      expect(sichtbar).not.toContain(wort);
    }
  });
});

/** <sitzung> einer Anfrage an die API. */
function sitzungVon(umgebung: Umgebung, nr: number): string {
  const a = umgebung.api.anfragen[nr] as { messages: { content: { text: string }[] }[] };
  const zuletzt = a.messages.at(-1)?.content.map((t) => t.text).join("") ?? "";
  return /<sitzung>([^]*)<\/sitzung>/.exec(zuletzt)?.[1] ?? "";
}

/** Ein Entscheider für Tests: ordnet jede Eingabe nach der Tabelle ein, alles andere als begründete Antwort. */
function entscheiderNach(tabelle: Record<string, Partial<Einordnung>>): (gateway: Gateway) => Entscheider {
  return () => ({
    einordnen: (e) => Promise.resolve({ ...ANTWORT_MIT_BEGRUENDUNG, ...(tabelle[e.text] ?? {}) }),
  });
}

const NEBENFRAGE = "Was ist eigentlich die Nachlast?";

// 03-lernablauf.md, Tabelle "Weiterleitung", Ticket 121.
describe("Weiterleiten", () => {
  test("eine getippte Nebenfrage öffnet das Feld der Nebenfrage mit ihrem Text, ohne Turny und ohne Nachricht im Hauptchat", async () => {
    u = await umgebungErstellen(["plan.sse"], undefined, {
      entscheider: entscheiderNach({ [NEBENFRAGE]: { weiterleitung: "nebenfrage", lernhandlung: "proaktiv", art: "gezielte_frage" } }),
    });
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);
    const vorher = await gespraech(u, cookie, id);

    const ereignisse = await eingeben(u, cookie, id, { text: NEBENFRAGE, sicherheit: null });

    expect(ereignisse).toEqual([{ art: "turny_fragen", weg: "nebenfrage", text: NEBENFRAGE }]);
    expect(u.api.anfragen).toHaveLength(1);
    const danach = await gespraech(u, cookie, id);
    expect(danach.nachrichten).toEqual(vorher.nachrichten);
    expect(danach.offen).toEqual(vorher.offen);
  });

  test("die Bitte um ein Diagramm ohne Art öffnet die Auswahl mit dem Text der Eingabe, ohne Turny", async () => {
    const text = "Kannst du mir das aufmalen?";
    u = await umgebungErstellen(["plan.sse"], undefined, {
      entscheider: entscheiderNach({ [text]: { weiterleitung: "visualisierung", lernhandlung: "ki_denkt", art: "material_erstellen_lassen" } }),
    });
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);

    const ereignisse = await eingeben(u, cookie, id, { text, sicherheit: null });

    expect(ereignisse).toEqual([{ art: "turny_fragen", weg: "diagramm", text }]);
    expect(u.api.anfragen).toHaveLength(1);
    expect((await gespraech(u, cookie, id)).offen).toEqual({ art: "einschaetzung", text: EINSCHAETZUNG });
  });

  // Ticket 303, Option A vom 21.12.2026: Turny sucht nie selbst im Web, die Bitte öffnet den Reiter "Aus dem Web".
  test("die Bitte um eine Websuche öffnet das Fenster mit ihrem Text, ohne Turny und ohne Suche", async () => {
    const text = "Kannst du in PubMed nachschauen, was die Studien sagen?";
    u = await umgebungErstellen(["plan.sse"], undefined, {
      entscheider: entscheiderNach({ [text]: { weiterleitung: "websuche", lernhandlung: "ki_denkt", art: "material_erstellen_lassen" } }),
    });
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);
    const vorher = await gespraech(u, cookie, id);

    const ereignisse = await eingeben(u, cookie, id, { text, sicherheit: null });

    expect(ereignisse).toEqual([{ art: "websuche", text }]);
    expect(u.api.anfragen).toHaveLength(1);
    expect((await gespraech(u, cookie, id)).nachrichten).toEqual(vorher.nachrichten);
  });

  test("nennt die Bitte die Art, zeichnet Turny gleich diese Art, die Bitte steht im Wortlaut im Gespräch", async () => {
    const text = "Zeig mir das als Zeitstrahl.";
    u = await umgebungErstellen(["plan.sse", "schritt-diagramm.sse"], undefined, {
      entscheider: entscheiderNach({ [text]: { weiterleitung: "visualisierung", diagrammArt: "zeit", lernhandlung: "ki_denkt", art: "material_erstellen_lassen" } }),
    });
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);

    await eingeben(u, cookie, id, { text, sicherheit: null, machart: "hochwertig" });

    expect(sitzungVon(u, 1)).toContain("Vorgabe: Eingabe neben der Frage: die Bitte um ein Diagramm der Art Zeit und Zustände (");
    const danach = await gespraech(u, cookie, id);
    expect(danach.nachrichten.map((n) => [n.rolle, n.rolle === "person" ? n.text : ""])).toEqual([
      ["turny", ""],
      ["person", text],
      ["turny", ""],
    ]);
    expect(danach.offen).toEqual({ art: "einschaetzung", text: EINSCHAETZUNG });
  });

  // Ticket 604: Die Zeichnung zum Nachbearbeiten holt der Browser. Eine eigene Art steht nur im Text der Bitte.
  test.each([
    ["zeit", "zeit"],
    ["eigene", "automatisch"],
  ] as const)("in der Machart „Nachbearbeitbar“ öffnet eine Bitte mit der Art %s die Auswahl, die sofort zeichnet", async (diagrammArt, zeichnen) => {
    const text = "Zeig mir das als Zeitstrahl.";
    u = await umgebungErstellen(["plan.sse"], undefined, {
      entscheider: entscheiderNach({ [text]: { weiterleitung: "visualisierung", diagrammArt, lernhandlung: "ki_denkt", art: "material_erstellen_lassen" } }),
    });
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);

    expect(await eingeben(u, cookie, id, { text, sicherheit: null, machart: "nachbearbeitbar" })).toEqual([{ art: "turny_fragen", weg: "diagramm", text, zeichnen }]);
  });

  test("auf einen Gruss antwortet Turny kurz ohne Bewertung, die offene Frage bleibt", async () => {
    const text = "Hallo Turny!";
    u = await umgebungErstellen(["plan.sse", "schritt-nebenfrage.sse"], undefined, {
      entscheider: entscheiderNach({ [text]: { weiterleitung: "sonstiges", lernhandlung: "kein_lernanliegen", art: "gruss" } }),
    });
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);

    await eingeben(u, cookie, id, { text, sicherheit: null });

    expect(sitzungVon(u, 1)).toContain("Vorgabe: Eingabe neben der Frage: etwas anderes als eine Frage zum Stoff.");
    const danach = await gespraech(u, cookie, id);
    expect(danach.offen).toEqual({ art: "einschaetzung", text: EINSCHAETZUNG });
    expect(danach.nachrichten.map((n) => n.rolle)).toEqual(["turny", "person", "turny"]);
    expect(danach.bewertungen).toEqual([]);
  });

  test("ist die Frage unklar, stellt Turny sie neu, ohne Bewertung, und die neue Fassung ist die offene Frage", async () => {
    const text = "Was meinst du mit Unterthemen?";
    u = await umgebungErstellen(["plan.sse", "schritt-frage-unklar.sse"], undefined, {
      entscheider: entscheiderNach({ [text]: { weiterleitung: "frage_unklar", lernhandlung: "ki_denkt", art: "erklaerung_verlangen" } }),
    });
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);

    await eingeben(u, cookie, id, { text, sicherheit: null });

    expect(sitzungVon(u, 1)).toContain("Vorgabe: Eingabe neben der Frage: Die Person versteht die offene Frage nicht.");
    const danach = await gespraech(u, cookie, id);
    const neu = "Welche Teile vom Kreislauf kannst du schon gut erklären, und welche noch nicht?";
    expect(danach.offen).toEqual({ art: "einschaetzung", text: neu });
    expect(danach.nachrichten.at(-1)?.text).toBe(`Ich frage anders.\n\n<frage>${neu}</frage>`);
    expect(danach.bewertungen).toEqual([]);
  });
});

describe("Lehrmodell als Entscheider", () => {
  test("das Lehrmodell ordnet jede Eingabe vor Turny ein, bei einer motivationalen Abweichung ruft der Code Turny nicht", async () => {
    u = await umgebungErstellen(["plan.sse", "entscheider-antwort.sse", "schritt-probe-1.sse", "entscheider-abweichung.sse"], undefined, {
      entscheider: "lehrmodell",
    });
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);

    await eingeben(u, cookie, id, { text: "Den Kreislauf grob, ACE-Hemmer kaum, weil sie neu sind.", sicherheit: 50 });
    const ereignisse = await eingeben(u, cookie, id, { text: "Wozu brauch ich das überhaupt?", sicherheit: null });

    // Der Entscheider bekommt seine Regeln, die offene Frage und die Eingabe. Danach kommt Turny nur bei der Antwort.
    const einordnung = JSON.stringify(u.api.anfragen[1]);
    expect(einordnung).toContain("Auftrag: eine Eingabe einordnen.");
    expect(einordnung).toContain(`Turnys offene Frage:\\n${EINSCHAETZUNG}`);
    expect(einordnung).toContain("Eingabe der Person:\\nDen Kreislauf grob, ACE-Hemmer kaum, weil sie neu sind.");
    expect(JSON.stringify(u.api.anfragen[3])).toContain("Turnys offene Frage:\\nWas senkt ein ACE-Hemmer?");
    expect(u.api.anfragen).toHaveLength(4);
    expect(ereignisse.map((e) => e.art)).toEqual(["grobfrage"]);

    const lernhandlungen = await lernhandlungenLesen(u.db, personVon(u, cookie), id);
    expect(lernhandlungen.map((l) => [l.lernhandlung, l.art, l.eingeordnetVon])).toEqual([
      ["proaktiv", "antwort_mit_begruendung", "entscheider"],
      ["kein_lernanliegen", "organisatorisches", "entscheider"],
    ]);
    const verbrauch = await verbrauchLesen(u.db, personVon(u, cookie));
    expect(verbrauch.filter((v) => v.sessionId === id).map((v) => v.zweck)).toEqual(["entscheider", "gespraech", "entscheider"]);
  });
});


// 03-lernablauf.md, Tabelle "Lernhandlung": "Rest" fasst in "Kein Lernanliegen" Eingaben, die zu keiner anderen Art passen.
describe("Art Rest", () => {
  test("das Lehrmodell kennt die Art Rest unter Kein Lernanliegen und darf sie wählen", async () => {
    const auftraege: Auftrag[] = [];
    const gateway = {
      geformt: <T,>(a: Auftrag, schema: { parse: (wert: unknown) => T }) => {
        auftraege.push(a);
        return Promise.resolve(
          schema.parse({ weiterleitung: "sonstiges", versuch: "nein", diagrammart: "keine", lernhandlung: "kein_lernanliegen", art: "rest", ...KEINE_ABSICHT }),
        );
      },
    } as unknown as Gateway;

    const einordnung = await entscheiderMitLehrmodell(gateway).einordnen({
      personId: "lena",
      sessionId: crypto.randomUUID(),
      frage: EINSCHAETZUNG,
      text: "Mein Kaffee ist kalt.",
    });

    expect(einordnung).toEqual({
      weiterleitung: "sonstiges",
      eigenerVersuch: false,
      diagrammArt: null,
      lernhandlung: "kein_lernanliegen",
      art: "rest",
      konfidenz: null,
    });
    expect(auftraege[0]?.regeln).toMatch(/"kein_lernanliegen".*Arten:.*"rest"/);
  });
});

// 03-lernablauf.md, "Weiterleitung", Ticket 121: Das Lehrmodell meldet zur Weiterleitung, ob eine Antwort einen eigenen
// Versuch enthält und welche Art Diagramm eine Bitte um Visualisierung nennt.
describe("Lehrmodell: Versuch und Art des Diagramms", () => {
  async function einordnenMit(antwort: Record<string, string>) {
    const gateway = {
      geformt: <T,>(_a: Auftrag, schema: { parse: (wert: unknown) => T }) => Promise.resolve(schema.parse({ ...KEINE_ABSICHT, ...antwort })),
    } as unknown as Gateway;
    return entscheiderMitLehrmodell(gateway).einordnen({ personId: "lena", sessionId: crypto.randomUUID(), frage: EINSCHAETZUNG, text: "…" });
  }

  test("eine Antwort ohne eigenen Versuch und eine Bitte um eine Mindmap", async () => {
    expect(await einordnenMit({ weiterleitung: "antwort", versuch: "nein", diagrammart: "keine", lernhandlung: "ki_denkt", art: "erklaerung_verlangen" })).toEqual({
      weiterleitung: "antwort",
      eigenerVersuch: false,
      diagrammArt: null,
      lernhandlung: "ki_denkt",
      art: "erklaerung_verlangen",
      konfidenz: null,
    });
    expect(await einordnenMit({ weiterleitung: "visualisierung", versuch: "nein", diagrammart: "begriffe", lernhandlung: "ki_denkt", art: "material_erstellen_lassen" })).toMatchObject({
      weiterleitung: "visualisierung",
      diagrammArt: "begriffe",
    });
  });

  test("einen Versuch gibt es nur bei einer Antwort, eine Art nur bei einer Visualisierung", async () => {
    await expect(einordnenMit({ weiterleitung: "plan", versuch: "ja", diagrammart: "keine", lernhandlung: "kein_lernanliegen", art: "organisatorisches" })).rejects.toThrow();
    await expect(einordnenMit({ weiterleitung: "nebenfrage", versuch: "nein", diagrammart: "ablauf", lernhandlung: "proaktiv", art: "gezielte_frage" })).rejects.toThrow();
  });

  test("Ticket 692: eine Antwort mit Planwunsch und eine Pause ohne Lust, aus demselben Aufruf", async () => {
    const antwort = { weiterleitung: "antwort", versuch: "ja", diagrammart: "keine", lernhandlung: "reaktiv", art: "antwort_ohne_begruendung" };
    expect(await einordnenMit({ ...antwort, absicht_antwort: "ja", absicht_plan: "ja" })).toMatchObject({ weiterleitung: "antwort", eigenerVersuch: true, dazu: ["plan"] });
    const pause = { weiterleitung: "pause", versuch: "nein", diagrammart: "keine", lernhandlung: "kein_lernanliegen", art: "organisatorisches" };
    expect(await einordnenMit({ ...pause, absicht_motivation: "ja" })).toMatchObject({ weiterleitung: "pause" });
  });
});

// 03-lernablauf.md, "Lernhandlung": Begründet ist eine Antwort, wenn sie sagt, warum oder wie etwas zusammenhängt, auch
// wenn der Zusammenhang falsch ist. Das Kriterium steht im Prompt, Beispiele einer bestimmten Form nicht.
describe("Begründung im Prompt", () => {
  test("REGELN_ENTSCHEIDER nennt das Kriterium und keine Signalwörter", () => {
    expect(REGELN_ENTSCHEIDER).toContain("warum oder wie etwas zusammenhängt");
    expect(REGELN_ENTSCHEIDER).toContain("auch wenn der Zusammenhang falsch ist");
    for (const signalwort of ["weil", "denn", "deshalb", "daher", "darum", "because", "therefore"]) {
      expect(REGELN_ENTSCHEIDER).not.toMatch(new RegExp(`\\b${signalwort}\\b`, "i"));
    }
    expect(REGELN_ENTSCHEIDER).not.toMatch(/Zeichen/);
  });

  test("REGELN_ENTSCHEIDER nennt die Art Antwort ohne Begründung unter Reaktiv", () => {
    expect(REGELN_ENTSCHEIDER).toMatch(/"reaktiv".*Arten:.*"antwort_ohne_begruendung"/);
    expect(REGELN_ENTSCHEIDER).not.toContain("kurze_antwort");
  });
});

// 03-lernablauf.md, "Lernhandlung": Ob eine Antwort begründet ist, entscheidet der Entscheider am Inhalt, nicht an
// Länge oder Wortwahl (Ticket 111). Die Aufnahmen halten fest, wie das Lehrmodell die Fälle mit REGELN_ENTSCHEIDER
// einordnete. Die Fälle stehen nicht im Prompt.
const ENTLASTUNG = "Wie entlastet ein ACE-Hemmer das Herz?";

describe("Begründung erkennt der Entscheider", () => {
  test.each<[string, string, string, "antwort_mit_begruendung" | "antwort_ohne_begruendung"]>([
    ["kurz und begründet", "entscheider-kurz-begruendet.sse", "Gefässe weit, Nachlast sinkt.", "antwort_mit_begruendung"],
    ["kurz und unbegründet", "entscheider-kurz-unbegruendet.sse", "Die Nachlast.", "antwort_ohne_begruendung"],
    [
      "lang und unbegründet",
      "entscheider-lang-unbegruendet.sse",
      "ACE-Hemmer sind Medikamente wie Ramipril oder Enalapril. Man gibt sie bei Herzinsuffizienz und bei Bluthochdruck, sie stehen in den Leitlinien ganz vorne und werden sehr oft verschrieben.",
      "antwort_ohne_begruendung",
    ],
    [
      "lang und begründet",
      "entscheider-lang-begruendet.sse",
      "Wenn die Nachlast sinkt, muss der Ventrikel weniger Wandspannung aufbauen und verbraucht weniger Sauerstoff. Das senkt den Druck, gegen den er auswirft, und darum arbeitet er sparsamer.",
      "antwort_mit_begruendung",
    ],
    ["Signalwort ohne echten Zusammenhang", "entscheider-signalwort-ohne-zusammenhang.sse", "Es entlastet das Herz, weil das so im Skript steht.", "antwort_ohne_begruendung"],
    [
      "Zusammenhang ohne Signalwort",
      "entscheider-zusammenhang-ohne-signalwort.sse",
      "Sie hemmen die Bildung von Angiotensin II. Die Gefässe bleiben weit, das Herz pumpt gegen weniger Druck.",
      "antwort_mit_begruendung",
    ],
    [
      "falscher Zusammenhang zählt als begründet",
      "entscheider-falscher-zusammenhang.sse",
      "Sie erhöhen die Herzfrequenz, so muss jeder einzelne Schlag weniger Kraft aufbringen.",
      "antwort_mit_begruendung",
    ],
  ])("%s", async (_fall, aufnahme, text, art) => {
    u = await umgebungErstellen([aufnahme]);
    const cookie = await personAnmelden(u, "lena");

    const einordnung = await entscheiderMitLehrmodell(u.gateway).einordnen({
      personId: personVon(u, cookie),
      sessionId: crypto.randomUUID(),
      frage: ENTLASTUNG,
      text,
    });

    expect(einordnung).toEqual({
      weiterleitung: "antwort",
      eigenerVersuch: true,
      diagrammArt: null,
      lernhandlung: art === "antwort_mit_begruendung" ? "proaktiv" : "reaktiv",
      art,
      konfidenz: null,
    });
    // Das Lehrmodell bekam Frage und Eingabe, der Prompt kennt die Eingabe nicht.
    const anfrage = JSON.stringify(u.api.anfragen[0]);
    expect(anfrage).toContain(JSON.stringify(`Eingabe der Person:\n${text}`).slice(1, -1));
    expect(REGELN_ENTSCHEIDER).not.toContain(text);
  });
});

// Ticket 121, 03-lernablauf.md, Tabelle "Weiterleitung": eine Aufnahme pro Klasse. Die Aufnahmen halten fest, wie das
// Lehrmodell die Fälle mit REGELN_ENTSCHEIDER einordnete, jeden Fall für sich. Die Fälle stehen nicht im Prompt.
describe("Weiterleitung erkennt der Entscheider", () => {
  test.each<[string, string, Pick<Einordnung, "weiterleitung" | "eigenerVersuch" | "diagrammArt">, ReturnType<typeof wegDerEingabe>]>([
    ["entscheider-nebenfrage.sse", "Was genau ist eigentlich Angiotensin II?", { weiterleitung: "nebenfrage", eigenerVersuch: false, diagrammArt: null }, "nebenfrage_feld"],
    ["entscheider-visualisierung.sse", "Kannst du mir das aufmalen?", { weiterleitung: "visualisierung", eigenerVersuch: false, diagrammArt: null }, "auswahl"],
    [
      "entscheider-visualisierung-zeitstrahl.sse",
      "Mach mir dazu einen Zeitstrahl.",
      { weiterleitung: "visualisierung", eigenerVersuch: false, diagrammArt: "zeit" },
      "visualisierung",
    ],
    [
      "entscheider-frage-unklar.sse",
      "Wie meinst du das mit entlasten, worauf willst du hinaus?",
      { weiterleitung: "frage_unklar", eigenerVersuch: false, diagrammArt: null },
      "frage_unklar",
    ],
    ["entscheider-plan.sse", "Lieber zuerst Betablocker.", { weiterleitung: "plan", eigenerVersuch: false, diagrammArt: null }, "planwunsch"],
    ["entscheider-pause.sse", "Ich mach jetzt erst mal Schluss für heute.", { weiterleitung: "pause", eigenerVersuch: false, diagrammArt: null }, "pause"],
    ["entscheider-abweichung-witz.sse", "Erzähl einen Witz.", { weiterleitung: "abweichung", eigenerVersuch: false, diagrammArt: null }, "grobfrage"],
    ["entscheider-sonstiges.sse", "Hallo Turny!", { weiterleitung: "sonstiges", eigenerVersuch: false, diagrammArt: null }, "sonstiges"],
    ["entscheider-ohne-versuch.sse", "Weiss ich nicht, sag mir einfach die Lösung.", { weiterleitung: "antwort", eigenerVersuch: false, diagrammArt: null }, "antwort"],
    ["entscheider-mit-versuch.sse", "Vielleicht weil das Herz dann langsamer schlägt?", { weiterleitung: "antwort", eigenerVersuch: true, diagrammArt: null }, "antwort"],
  ])("%s", async (aufnahme, text, erwartet, weg) => {
    u = await umgebungErstellen([aufnahme]);
    const cookie = await personAnmelden(u, "lena");

    const einordnung = await entscheiderMitLehrmodell(u.gateway).einordnen({
      personId: personVon(u, cookie),
      sessionId: crypto.randomUUID(),
      frage: ENTLASTUNG,
      text,
    });

    expect(einordnung).toMatchObject(erwartet);
    expect(wegDerEingabe(einordnung)).toBe(weg);
    expect(REGELN_ENTSCHEIDER).not.toContain(text);
  });
});

// Ticket 458: Das Schema des Entscheiders wandelt die Antwort des Modells um. Die Schätzung der Eingabe und der zweite
// Versuch nach falscher Form brachen daran ab ("Transforms cannot be represented in JSON Schema").
describe("Lehrmodell mit dem umgewandelten Schema des Entscheiders", () => {
  async function einordnen(umgebung: Umgebung) {
    const cookie = await personAnmelden(umgebung, "lena");
    return entscheiderMitLehrmodell(umgebung.gateway).einordnen({
      personId: personVon(umgebung, cookie),
      sessionId: crypto.randomUUID(),
      frage: ENTLASTUNG,
      text: "Was genau ist eigentlich Angiotensin II?",
    });
  }

  test("mit strukturierter Ausgabe ordnet es eine Nebenfrage als Nebenfrage ein", async () => {
    u = await umgebungErstellen(["entscheider-nebenfrage.sse"], undefined, { katalog: { strukturiert: () => true } });

    expect(await einordnen(u)).toMatchObject({ weiterleitung: "nebenfrage", eigenerVersuch: false });
  });

  test("nach einer Antwort in falscher Form ordnet es im zweiten Versuch ein", async () => {
    u = await umgebungErstellen(["form-falsch.sse", "entscheider-nebenfrage.sse"]);

    expect(await einordnen(u)).toMatchObject({ weiterleitung: "nebenfrage", eigenerVersuch: false });
    expect(JSON.stringify(u.api.anfragen[1])).toContain("Antworte nur mit JSON nach diesem Schema");
  });
});

describe("Ticket 692: Das Lehrmodell prüft Turnys Antwort und Turnys Frage", () => {
  const WER = { personId: "lena", sessionId: "s" };
  const FALL = { ...WER, frage: "Was folgt?", antwort: "Die Nachlast sinkt.", offen: [{ wortlaut: "Das Herz braucht weniger Kraft", urteil: "fehlt" as const }], turny: "<hinweis>Die Folge fehlt.</hinweis>" };
  const gatewayMit = (geformt: (a: Auftrag) => unknown, auftraege: Auftrag[] = []) =>
    ({
      geformt: <T,>(a: Auftrag, schema: { parse: (wert: unknown) => T }) => {
        auftraege.push(a);
        return Promise.resolve().then(() => schema.parse(geformt(a)));
      },
    }) as unknown as Gateway;

  test("Lösung verraten: Es sieht die offenen Punkte und Turnys Text ohne Tags", async () => {
    const auftraege: Auftrag[] = [];
    const entscheider = entscheiderMitLehrmodell(gatewayMit(() => ({ urteil: "verraten" }), auftraege));

    expect(await entscheider.verratPruefen?.(FALL)).toEqual({ verraten: true, von: "lehrmodell", wahrscheinlichkeit: null });
    const lage = JSON.stringify(auftraege[0]?.verlauf);
    expect(lage).toContain("Das Herz braucht weniger Kraft (fehlt)");
    expect(lage).toContain("Die Folge fehlt.");
    expect(lage).not.toContain("<hinweis>");
  });

  test("Zahl im Zusammenhang: alle Punkte in einem Aufruf, ein Urteil je Punkt in ihrer Reihenfolge", async () => {
    const auftraege: Auftrag[] = [];
    const entscheider = entscheiderMitLehrmodell(gatewayMit(() => ({ urteile: ["nein", "ja"] }), auftraege));

    expect(await entscheider.zusammenhangVerlangt?.("Was gilt?", ["Punkt A", "Punkt B"], WER)).toEqual([false, true]);
    expect(auftraege).toHaveLength(1);
  });

  test("Ticket 706: Antwortet das Lehrmodell nicht rechtzeitig, läuft der Turn ohne die Prüfung weiter", async () => {
    const haengt = {
      geformt: ({ abbruch }: Auftrag) =>
        new Promise((_, ablehnen) => {
          abbruch?.addEventListener("abort", () => { ablehnen(new Error("abgebrochen")); });
        }),
    } as unknown as Gateway;
    const entscheider = entscheiderMitLehrmodell(haengt, 10);

    expect(await entscheider.verratPruefen?.(FALL)).toBeNull();
    expect(await entscheider.zusammenhangVerlangt?.("Was gilt?", ["Punkt A"], WER)).toEqual([true]);
  });

  test("scheitert das Lehrmodell, gibt es kein Urteil über den Verrat und keinen Mangel, am Kostenlimit stoppt der Turn", async () => {
    const kaputt = entscheiderMitLehrmodell(gatewayMit(() => ({ urteile: ["ja"] })));
    expect(await kaputt.verratPruefen?.(FALL)).toBeNull();
    expect(await kaputt.zusammenhangVerlangt?.("Was gilt?", ["Punkt A", "Punkt B"], WER)).toEqual([true, true]);

    const amLimit = entscheiderMitLehrmodell(
      gatewayMit(() => {
        throw new KostenlimitErreicht(new Date());
      }),
    );
    await expect(amLimit.verratPruefen?.(FALL)).rejects.toThrow(KostenlimitErreicht);
    await expect(amLimit.zusammenhangVerlangt?.("Was gilt?", ["Punkt A"], WER)).rejects.toThrow(KostenlimitErreicht);
  });
});
