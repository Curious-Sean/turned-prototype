import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  eLearningAuswahlSchema,
  eLearningEintragSchema,
  eLearningErstelltSchema,
  eLearningNeuerungSchema,
  eLearningVorgabeSchema,
  eLearningGeoeffnetSchema,
  dokumentSchema,
  karteikarteListeSchema,
  lernzielListeSchema,
  notizBildSchema,
  notizKurzSchema,
  notizSchema,
  themaSchema,
  themenkarteSchema,
  type ELearningErstellen,
} from "../src/shared/schemas";
import { nachFehlversuch, type Passwortbremse } from "../src/server/e-learning";
import { pngBauen } from "./png";
import { hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 42: E-Learning erstellen, öffnen und löschen, 03-lernablauf.md, "E-Learning erstellen", Tabelle "Was gebaut
// wird". Wer öffnet, bekommt eine Kopie der eingefrorenen Fassung als eigenes Thema.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

/** Ein Thema mit drei Lernzielen; das dritte baut auf dem ersten auf. */
async function themaMitLernzielen(cookie: string) {
  const themaId = await themaAnlegen(u, cookie, "Herz");
  const antwort = await u.anfrage(`/api/themen/${themaId}/lernziele`, {
    cookie,
    body: {
      lernziele: [
        { wortlaut: "den Kreislauf beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] },
        { wortlaut: "Herztöne zuordnen", denkstufe: "understand", erkennbarAn: "", grundlagen: [] },
        { wortlaut: "ACE-Hemmer erklären", denkstufe: "understand", erkennbarAn: "", grundlagen: [0] },
      ],
    },
  });
  const lernziele = lernzielListeSchema.parse(await antwort.json());
  return { themaId, lernziele };
}

async function erstellen(cookie: string, eingabe: ELearningErstellen) {
  const antwort = await u.anfrage("/api/e-learnings", { cookie, body: eingabe });
  expect(antwort.status).toBe(201);
  return eLearningErstelltSchema.parse(await antwort.json());
}

function oeffnen(cookie: string, token: string, passwort?: string) {
  return u.anfrage("/api/e-learnings/oeffnen", { cookie, body: { token, passwort } });
}

async function lernzieleDes(cookie: string, themaId: string) {
  return lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json());
}

describe("E-Learning öffnen", () => {
  test("wer den Link öffnet, bekommt ein eigenes Thema mit den gewählten Lernzielen, Grundlagen vorn", async () => {
    const ersteller = await personAnmelden(u, "ersteller1");
    const lernende = await personAnmelden(u, "lernende1");
    const { themaId, lernziele } = await themaMitLernzielen(ersteller);
    const [kreislauf, herztoene, ace] = lernziele.map((l) => l.id);
    if (!kreislauf || !herztoene || !ace) throw new Error("Lernziele fehlen");

    // ACE baut auf dem Kreislauf auf, steht in der Wahl aber davor; Herztöne bleibt weg.
    const { token } = await erstellen(ersteller, { titel: "Herz für Einsteiger", themaId, lernziele: [ace, kreislauf] });
    const antwort = await oeffnen(lernende, token);

    expect(antwort.status).toBe(201);
    const { themaId: kopie } = eLearningGeoeffnetSchema.parse(await antwort.json());
    const t = themaSchema.parse(await (await u.anfrage(`/api/themen/${kopie}`, { cookie: lernende })).json());
    expect(t.name).toBe("Herz für Einsteiger");
    // Ticket 494: Der Hinweis "E-Learning teilen" erscheint nur bei eigenen Themen.
    const karten = themenkarteSchema.array().parse(await (await u.anfrage("/api/themenkarten", { cookie: lernende })).json());
    expect(karten.map((k) => [k.id, k.kopie])).toEqual([[kopie, true]]);
    expect((await lernzieleDes(lernende, kopie)).map((l) => [l.kurznummer, l.wortlaut])).toEqual([
      ["L1", "den Kreislauf beschreiben"],
      ["L2", "ACE-Hemmer erklären"],
    ]);
  });

  test("jedes Öffnen gibt eine neue Kopie, und die Person, die erstellt hat, sieht davon nichts", async () => {
    const ersteller = await personAnmelden(u, "ersteller2");
    const lernende = await personAnmelden(u, "lernende2");
    const { themaId, lernziele } = await themaMitLernzielen(ersteller);
    const { token } = await erstellen(ersteller, { titel: "Kopie", themaId, lernziele: lernziele.map((l) => l.id) });

    const a = eLearningGeoeffnetSchema.parse(await (await oeffnen(lernende, token)).json());
    const b = eLearningGeoeffnetSchema.parse(await (await oeffnen(lernende, token)).json());

    expect(a.themaId).not.toBe(b.themaId);
    expect((await u.anfrage(`/api/themen/${a.themaId}`, { cookie: ersteller })).status).toBe(404);
    const liste = eLearningEintragSchema.array().parse(await (await u.anfrage("/api/e-learnings", { cookie: ersteller })).json());
    expect(liste.map((e) => e.titel)).toEqual(["Kopie"]);
    expect(Object.keys(liste[0] ?? {}).sort()).toEqual(["angelegtAm", "id", "titel"]);
  });

  test("ein unbekannter Link gibt nicht_gefunden", async () => {
    const lernende = await personAnmelden(u, "lernende3");
    const antwort = await oeffnen(lernende, "gibt-es-nicht");
    expect(antwort.status).toBe(404);
  });
});

/** Eine Session im Thema mit Mitschrift, einer Karte und einer Frage von Turny mit zwei Bewertungspunkten. */
async function sessionMitInhalt(benutzername: string, cookie: string, themaId: string, lernzielId: string) {
  const person = `(SELECT id FROM person WHERE username = '${benutzername}')`;
  await u.alsVerwaltung(`
    INSERT INTO session (person_id, thema_id, name, vorwissen, fokus, tiefe, abfrage_abstand, materialtreue, regler)
    VALUES (${person}, '${themaId}', 'Erste Session', 'erstes_lernen', 'verstehen', 'standard', 'schritt', 'normal', '{}')`);
  const [s] = (await (await u.anfrage(`/api/themen/${themaId}/sessions`, { cookie })).json()) as { id: string }[];
  if (!s) throw new Error("Session fehlt");
  await u.alsVerwaltung(`
    INSERT INTO karteikarte (person_id, lernziel_id, session_id, frage, antwort, faellig, fsrs)
    SELECT person_id, id, '${s.id}', 'Was pumpt das Herz?', 'Blut', now() + interval '30 days', '{"due":"2026-01-01T00:00:00.000Z","stability":3,"difficulty":5,"elapsed_days":0,"scheduled_days":1,"learning_steps":0,"reps":4,"lapses":1,"state":2,"last_review":null}'::jsonb
    FROM lernziel WHERE id = '${lernzielId}';
    WITH v AS (
      INSERT INTO versuch (person_id, session_id, art, frage, lernziel_id)
      SELECT person_id, '${s.id}', 'lernzielfrage', 'Beschreibe den Kreislauf.', id FROM lernziel WHERE id = '${lernzielId}'
      RETURNING id, person_id
    )
    INSERT INTO bewertungspunkt (person_id, versuch_id, nr, wortlaut, pruefergebnis)
    SELECT person_id, id, n, w, 'gestuetzt' FROM v, (VALUES (1, 'Lungenkreislauf'), (2, 'Körperkreislauf')) AS p(n, w)`);
  const antwort = await u.anfrage(`/api/sessions/${s.id}/mitschrift`, {
    cookie,
    methode: "PATCH",
    body: { markdown: "## Fähigkeiten\n\nPuls tasten\n\n## Konzepte\n\nDas Herz ist eine Pumpe\n\n## Fakten\n\n70 Schläge pro Minute" },
  });
  expect(antwort.status).toBe(200);
  return s.id;
}

/** Eine eigene Notiz im Thema mit einem Bild. */
async function notizMitBild(cookie: string, themaId: string) {
  const { id } = notizSchema.parse(await (await u.anfrage("/api/notizen", { cookie, body: {} })).json());
  const formular = new FormData();
  formular.set("datei", new File([pngBauen(3, 3)], "bild.png", { type: "image/png" }));
  const { url } = notizBildSchema.parse(await (await u.anfrage(`/api/notizen/${id}/bilder`, { cookie, body: formular })).json());
  const inhalt = [
    { id: "a", type: "paragraph", props: {}, content: [{ type: "text", text: "Merksatz zum Herz", styles: {} }], children: [] },
    { id: "b", type: "image", props: { url, caption: "", name: "" }, children: [] },
  ];
  const antwort = await u.anfrage(`/api/notizen/${id}`, { cookie, methode: "PATCH", body: { titel: "Meine Notiz", inhalt, themaId } });
  expect(antwort.status).toBe(200);
  return id;
}

describe("Inhalte der Fassung", () => {
  test("Karten ohne Lernstand, Turnys Fragen als Karten, Mitschrift-Abschnitte, Notizen mit Bild und Dokumente kommen mit", async () => {
    const ersteller = await personAnmelden(u, "ersteller4");
    const lernende = await personAnmelden(u, "lernende4");
    const { themaId, lernziele } = await themaMitLernzielen(ersteller);
    const kreislauf = lernziele[0]?.id ?? "";
    const sessionId = await sessionMitInhalt("ersteller4", ersteller, themaId, kreislauf);
    const notizId = await notizMitBild(ersteller, themaId);
    const dok = dokumentSchema.parse(await (await hochladen(u, ersteller, themaId, { name: "skript.txt", daten: "Das Herz pumpt Blut." })).json());

    // Ticket 489: Die Liste zeigt auch Karten ohne Session. Eine zu einem nicht gewählten Lernziel kommt nicht mit.
    await u.alsVerwaltung(`
      INSERT INTO karteikarte (person_id, lernziel_id, frage, antwort, faellig, fsrs)
      SELECT l.person_id, l.id, k.frage, 'Antwort', now(), '{}'::jsonb
      FROM lernziel l JOIN (VALUES ('${kreislauf}'::uuid, 'Eigene Karte'), ('${kreislauf}'::uuid, 'Beschreibe den Kreislauf.'), ('${lernziele[1]?.id ?? ""}'::uuid, 'Herztöne?')) AS k(id, frage) ON k.id = l.id;
      INSERT INTO session_dokument (person_id, session_id, dokument_id, nr) SELECT person_id, '${sessionId}', id, 1 FROM dokument WHERE id = '${dok.id}'`);
    const lesen = async (cookie: string) =>
      eLearningAuswahlSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/e-learning-auswahl`, { cookie })).json());
    const wahl = await lesen(ersteller);
    expect(wahl.karten.map((k) => [k.frage, k.lernzielId, k.sessionId]).sort()).toEqual([
      ["Beschreibe den Kreislauf.", kreislauf, null],
      ["Eigene Karte", kreislauf, null],
      ["Herztöne?", lernziele[1]?.id, null],
      ["Was pumpt das Herz?", kreislauf, sessionId],
    ]);
    expect(wahl.dokumente).toEqual([{ id: dok.id, sessionId, titel: "skript.txt" }]);
    expect(await lesen(lernende)).toEqual({ karten: [], dokumente: [] });

    const { token } = await erstellen(ersteller, {
      titel: "Alles",
      themaId,
      lernziele: [kreislauf],
      karten: wahl.karten.filter((k) => k.frage !== "Eigene Karte").map((k) => k.id),
      sessions: [{ id: sessionId, teile: ["konzepte", "fragen"] }],
      notizen: [notizId],
      dokumente: [dok.id],
      rechte: true,
    });
    const { themaId: kopie } = eLearningGeoeffnetSchema.parse(await (await oeffnen(lernende, token)).json());

    const karten = karteikarteListeSchema.parse(await (await u.anfrage(`/api/themen/${kopie}/karten`, { cookie: lernende })).json());
    expect(karten.map((k) => [k.frage, k.antwort]).sort()).toEqual([
      ["Beschreibe den Kreislauf.", "Antwort"],
      ["Was pumpt das Herz?", "Blut"],
    ]);
    const notizen = notizKurzSchema.array().parse(await (await u.anfrage("/api/notizen", { cookie: lernende })).json());
    const notizLesen = async (titel: string) => {
      const n = notizen.find((x) => x.titel === titel);
      expect(n?.themaId).toBe(kopie);
      return notizSchema.parse(await (await u.anfrage(`/api/notizen/${n?.id ?? ""}`, { cookie: lernende })).json());
    };
    const mitschrift = JSON.stringify((await notizLesen("Mitschrift: Erste Session")).inhalt);
    expect(mitschrift).toContain("Das Herz ist eine Pumpe");
    expect(mitschrift).not.toContain("Puls tasten");
    const eigene = await notizLesen("Meine Notiz");
    expect(JSON.stringify(eigene.inhalt)).toContain("Merksatz zum Herz");
    const bild = eigene.inhalt.find((b) => b.type === "image");
    const bildAntwort = await u.anfrage(String(bild?.props.url), { cookie: lernende });
    expect(bildAntwort.status).toBe(200);
    expect(new Uint8Array(await bildAntwort.arrayBuffer())).toEqual(pngBauen(3, 3));
    const dokumente = dokumentSchema.array().parse(await (await u.anfrage(`/api/themen/${kopie}/dokumente`, { cookie: lernende })).json());
    expect(dokumente.map((d) => d.dateiname)).toEqual(["skript.txt"]);
  });

  test("Turnys Fragen werden Karten, Karten ohne Wahl bleiben weg, fremde Karten auch (Ticket 489)", async () => {
    const ersteller = await personAnmelden(u, "ersteller489");
    const lernende = await personAnmelden(u, "lernende489");
    const { themaId, lernziele } = await themaMitLernzielen(ersteller);
    const kreislauf = lernziele[0]?.id ?? "";
    const sessionId = await sessionMitInhalt("ersteller489", ersteller, themaId, kreislauf);
    const fremd = await themaMitLernzielen(lernende);
    await u.alsVerwaltung(`
      INSERT INTO karteikarte (id, person_id, lernziel_id, frage, antwort, faellig, fsrs)
      SELECT '48900000-0000-4000-8000-000000000001', person_id, id, 'Fremd', 'x', now(), '{}'::jsonb FROM lernziel WHERE id = '${fremd.lernziele[0]?.id ?? ""}'`);
    const { token } = await erstellen(ersteller, {
      titel: "Nur Fragen",
      themaId,
      lernziele: [kreislauf],
      karten: ["48900000-0000-4000-8000-000000000001"],
      sessions: [{ id: sessionId, teile: ["fragen"] }],
    });
    const { themaId: kopie } = eLearningGeoeffnetSchema.parse(await (await oeffnen(lernende, token)).json());
    const karten = karteikarteListeSchema.parse(await (await u.anfrage(`/api/themen/${kopie}/karten`, { cookie: lernende })).json());
    expect(karten.map((k) => [k.frage, k.antwort])).toEqual([["Beschreibe den Kreislauf.", "- Lungenkreislauf\n- Körperkreislauf"]]);
  });

  test("die Fassung bleibt eingefroren: spätere Änderungen und Löschen des Originals erreichen die Kopie nicht", async () => {
    const ersteller = await personAnmelden(u, "ersteller5");
    const lernende = await personAnmelden(u, "lernende5");
    const { themaId, lernziele } = await themaMitLernzielen(ersteller);
    const dok = dokumentSchema.parse(await (await hochladen(u, ersteller, themaId, { name: "alt.txt", daten: "Alter Stand." })).json());
    const { token } = await erstellen(ersteller, { titel: "Fest", themaId, lernziele: [lernziele[0]?.id ?? ""], dokumente: [dok.id], rechte: true });

    await u.alsVerwaltung(`UPDATE lernziel SET wortlaut = 'geändert' WHERE thema_id = '${themaId}'`);
    await u.alsVerwaltung(`DELETE FROM dokument WHERE id = '${dok.id}'`);
    const { themaId: kopie } = eLearningGeoeffnetSchema.parse(await (await oeffnen(lernende, token)).json());

    expect((await lernzieleDes(lernende, kopie)).map((l) => l.wortlaut)).toEqual(["den Kreislauf beschreiben"]);
    const dokumente = dokumentSchema.array().parse(await (await u.anfrage(`/api/themen/${kopie}/dokumente`, { cookie: lernende })).json());
    expect(dokumente.map((d) => d.dateiname)).toEqual(["alt.txt"]);
    expect(dokumente[0]?.status).not.toBe("fehlgeschlagen");
  });

  test("ohne Häkchen zu den Rechten kein E-Learning mit Dokumenten", async () => {
    const ersteller = await personAnmelden(u, "ersteller6");
    const { themaId, lernziele } = await themaMitLernzielen(ersteller);
    const dok = dokumentSchema.parse(await (await hochladen(u, ersteller, themaId, { name: "a.txt", daten: "Text." })).json());
    const antwort = await u.anfrage("/api/e-learnings", { cookie: ersteller, body: { titel: "X", themaId, lernziele: [lernziele[0]?.id], dokumente: [dok.id] } });
    expect(antwort.status).toBe(400);
    expect(await antwort.json()).toMatchObject({ code: "rechte_fehlen" });
  });

  test("Startwerte gehen ins kopierte Thema mit", async () => {
    const ersteller = await personAnmelden(u, "ersteller7");
    const lernende = await personAnmelden(u, "lernende7");
    const { themaId, lernziele } = await themaMitLernzielen(ersteller);
    const { token } = await erstellen(ersteller, {
      titel: "Startwerte",
      themaId,
      lernziele: [lernziele[0]?.id ?? ""],
      fokus: "anwenden",
      tiefe: "detail",
      abfrageAbstand: "denkschritt",
      weglassen: "Geschichte",
    });
    const { themaId: kopie } = eLearningGeoeffnetSchema.parse(await (await oeffnen(lernende, token)).json());
    const t = themaSchema.parse(await (await u.anfrage(`/api/themen/${kopie}`, { cookie: lernende })).json());
    expect(t.eLearning).toEqual({ fokus: "anwenden", tiefe: "detail", abfrageAbstand: "denkschritt" });
    expect(t.rahmen.weglassen).toBe("Geschichte");
  });

  test("Ticket 483: Material aus der Suche kommt aus jedem eigenen Thema, eine Mitschrift ganz, fremdes Material nie", async () => {
    const ersteller = await personAnmelden(u, "ersteller10");
    const lernende = await personAnmelden(u, "lernende10");
    const fremde = await personAnmelden(u, "fremde10");
    const { themaId, lernziele } = await themaMitLernzielen(ersteller);
    const anderes = await themaAnlegen(u, ersteller, "Lunge");
    const sessionId = await sessionMitInhalt("ersteller10", ersteller, anderes, lernziele[0]?.id ?? "");
    const notizId = await notizMitBild(ersteller, anderes);
    const dok = dokumentSchema.parse(await (await hochladen(u, ersteller, anderes, { name: "lunge.txt", daten: "Die Lunge atmet." })).json());
    const fremdesThema = await themaAnlegen(u, fremde, "Fremd");
    const fremdesDok = dokumentSchema.parse(await (await hochladen(u, fremde, fremdesThema, { name: "fremd.txt", daten: "Fremd." })).json());

    const { token } = await erstellen(ersteller, {
      titel: "Frei gesucht",
      themaId,
      lernziele: [lernziele[0]?.id ?? ""],
      notizen: [notizId],
      dokumente: [dok.id, fremdesDok.id],
      mitschriften: [sessionId],
      rechte: true,
    });
    const { themaId: kopie } = eLearningGeoeffnetSchema.parse(await (await oeffnen(lernende, token)).json());

    const dokumente = dokumentSchema.array().parse(await (await u.anfrage(`/api/themen/${kopie}/dokumente`, { cookie: lernende })).json());
    expect(dokumente.map((d) => d.dateiname)).toEqual(["lunge.txt"]);
    const notizen = notizKurzSchema.array().parse(await (await u.anfrage("/api/notizen", { cookie: lernende })).json());
    expect(notizen.filter((n) => n.themaId === kopie).map((n) => n.titel).sort()).toEqual(["Meine Notiz", "Mitschrift: Erste Session"]);
    const mitschrift = notizen.find((n) => n.titel === "Mitschrift: Erste Session");
    const inhalt = JSON.stringify(notizSchema.parse(await (await u.anfrage(`/api/notizen/${mitschrift?.id ?? ""}`, { cookie: lernende })).json()).inhalt);
    expect(inhalt).toContain("Puls tasten");
    expect(inhalt).toContain("Das Herz ist eine Pumpe");
    expect(inhalt).toContain("70 Schläge pro Minute");
  });
});

describe("Passwort und Löschen", () => {
  test("Ticket 483: erst nach 10 falschen ist der Link für die Person gesperrt, für andere nicht; das richtige Passwort setzt zurück", async () => {
    const ersteller = await personAnmelden(u, "ersteller8");
    const lernende = await personAnmelden(u, "lernende8");
    const andere = await personAnmelden(u, "andere8");
    const { themaId, lernziele } = await themaMitLernzielen(ersteller);
    const { token } = await erstellen(ersteller, { titel: "Geheim", themaId, lernziele: [lernziele[0]?.id ?? ""], passwort: "abcde-fghij" });

    for (let i = 0; i < 9; i++) expect((await oeffnen(andere, token, "falsch")).status).toBe(403);
    expect((await oeffnen(andere, token, "abcde-fghij")).status).toBe(201);
    for (let i = 0; i < 9; i++) expect((await oeffnen(andere, token, "falsch")).status).toBe(403);

    expect((await oeffnen(lernende, token)).status).toBe(403);
    for (let i = 0; i < 8; i++) expect((await oeffnen(lernende, token, "falsch")).status).toBe(403);
    const zehnte = await oeffnen(lernende, token, "falsch");
    expect(zehnte.status).toBe(429);
    expect(await zehnte.json()).toMatchObject({ code: "e_learning_gesperrt" });
    expect((await oeffnen(lernende, token, "abcde-fghij")).status).toBe(429);
    expect((await oeffnen(andere, token, "abcde-fghij")).status).toBe(201);
  });

  test("Ticket 483: die erste Sperre dauert 2 Minuten, jede weitere doppelt so lang, höchstens 30 Minuten", () => {
    const minute = 60_000;
    let stand: Passwortbremse | undefined;
    let jetzt = 0;
    const sperrdauern: number[] = [];
    for (let sperre = 0; sperre < 6; sperre++) {
      for (let i = 0; i < 9; i++) {
        stand = nachFehlversuch(stand, jetzt);
        expect(stand.gesperrtBis).toBeLessThanOrEqual(jetzt);
      }
      stand = nachFehlversuch(stand, jetzt);
      sperrdauern.push((stand.gesperrtBis - jetzt) / minute);
      jetzt = stand.gesperrtBis;
    }
    expect(sperrdauern).toEqual([2, 4, 8, 16, 30, 30]);
  });

  test("Löschen entfernt Link und Fassung, schon geöffnete Kopien bleiben", async () => {
    const ersteller = await personAnmelden(u, "ersteller9");
    const lernende = await personAnmelden(u, "lernende9");
    const { themaId, lernziele } = await themaMitLernzielen(ersteller);
    const { id, token } = await erstellen(ersteller, { titel: "Weg", themaId, lernziele: [lernziele[0]?.id ?? ""] });
    const { themaId: kopie } = eLearningGeoeffnetSchema.parse(await (await oeffnen(lernende, token)).json());

    expect((await u.anfrage(`/api/e-learnings/${id}`, { cookie: lernende, methode: "DELETE" })).status).toBe(404);
    expect((await u.anfrage(`/api/e-learnings/${id}`, { cookie: ersteller, methode: "DELETE" })).status).toBe(204);

    expect((await oeffnen(lernende, token)).status).toBe(404);
    expect((await u.anfrage(`/api/themen/${kopie}`, { cookie: lernende })).status).toBe(200);
    expect(eLearningEintragSchema.array().parse(await (await u.anfrage("/api/e-learnings", { cookie: ersteller })).json())).toEqual([]);
  });
});

describe("Neue Fassung (Ticket 155)", () => {
  const neuerung = async (cookie: string, themaId: string) =>
    eLearningNeuerungSchema.nullable().parse(await (await u.anfrage(`/api/themen/${themaId}/e-learning-fassung`, { cookie })).json());
  const waehlen = (cookie: string, themaId: string, nr: number, uebernehmen: boolean) =>
    u.anfrage(`/api/themen/${themaId}/e-learning-fassung`, { cookie, body: { nr, uebernehmen } });
  const kartenDes = async (cookie: string, themaId: string) =>
    karteikarteListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/karten`, { cookie })).json());
  const namen = (liste: { name: string }[] | undefined) => (liste ?? []).map((x) => x.name).sort();

  /** Ein E-Learning mit zwei Lernzielen, drei Karten und einer Notiz mit Bild, schon von einer lernenden Person geöffnet. */
  async function geoeffnet(nr: string) {
    const ersteller = await personAnmelden(u, `ersteller155${nr}`);
    const lernende = await personAnmelden(u, `lernende155${nr}`);
    const { themaId, lernziele } = await themaMitLernzielen(ersteller);
    const [kreislauf = "", herztoene = "", ace = ""] = lernziele.map((l) => l.id);
    await u.alsVerwaltung(`
      INSERT INTO karteikarte (person_id, lernziel_id, frage, antwort, faellig, fsrs)
      SELECT l.person_id, l.id, k.frage, 'alt', now(), '{}'::jsonb
      FROM lernziel l, (VALUES ('Eins'), ('Zwei'), ('Drei')) AS k(frage) WHERE l.id = '${kreislauf}'`);
    const karten = Object.fromEntries((await kartenDes(ersteller, themaId)).map((k) => [k.frage, k.id]));
    const notizId = await notizMitBild(ersteller, themaId);
    const auswahl = {
      titel: "Herz",
      themaId,
      lernziele: [kreislauf, herztoene],
      karten: [karten.Eins ?? "", karten.Zwei ?? "", karten.Drei ?? ""],
      notizen: [notizId],
    };
    const { id, token } = await erstellen(ersteller, { ...auswahl, passwort: "geheim" });
    const { themaId: kopie } = eLearningGeoeffnetSchema.parse(await (await oeffnen(lernende, token, "geheim")).json());
    const speichern = async (eingabe: object) => {
      expect((await u.anfrage(`/api/e-learnings/${id}`, { cookie: ersteller, methode: "PUT", body: { ...auswahl, ...eingabe } })).status).toBe(204);
    };
    return { ersteller, lernende, themaId, kreislauf, herztoene, ace, karten, notizId, auswahl, id, token, kopie, speichern };
  }

  test("Übernehmen: Neues kommt dazu, Geändertes ersetzt, Lernstand, eigene Änderungen und Entferntes bleiben", async () => {
    const e = await geoeffnet("a");
    expect(await neuerung(e.lernende, e.kopie)).toBeNull();
    const vorher = await kartenDes(e.lernende, e.kopie);
    const kopieVon = (frage: string) => vorher.find((k) => k.frage === frage)?.id ?? "";
    await u.anfrage(`/api/karten/${kopieVon("Eins")}/wiederholung`, { cookie: e.lernende, body: { ergebnis: "richtig", sicherheit: 90 } });
    const lernstand = (await kartenDes(e.lernende, e.kopie)).find((k) => k.frage === "Eins")?.faellig;
    await u.anfrage(`/api/karten/${kopieVon("Zwei")}`, { cookie: e.lernende, methode: "PATCH", body: { antwort: "meine" } });

    // Der Ersteller ändert zwei Karten, die Notiz und ein Lernziel, nimmt eine Karte heraus und ein Lernziel dazu.
    for (const k of ["Eins", "Zwei"]) await u.anfrage(`/api/karten/${e.karten[k] ?? ""}`, { cookie: e.ersteller, methode: "PATCH", body: { antwort: "neu" } });
    await u.anfrage(`/api/notizen/${e.notizId}`, { cookie: e.ersteller, methode: "PATCH", body: { titel: "Meine Notiz, ergänzt" } });
    await u.alsVerwaltung(`UPDATE lernziel SET wortlaut = 'Herztöne unterscheiden' WHERE id = '${e.herztoene}'`);
    await e.speichern({ lernziele: [e.ace, e.kreislauf, e.herztoene], karten: [e.karten.Eins, e.karten.Zwei] });

    const n = await neuerung(e.lernende, e.kopie);
    expect(namen(n?.neu)).toEqual(["ACE-Hemmer erklären"]);
    expect(n?.geaendert.map((x) => [x.name, x.eigene]).sort()).toEqual([
      ["Eins", false],
      ["Herztöne unterscheiden", false],
      ["Meine Notiz, ergänzt", false],
      ["Zwei", true],
    ]);
    expect(namen(n?.entfernt)).toEqual(["Drei"]);
    // Bis zur Wahl ändert sich nichts, und niemand sonst sieht den Hinweis.
    expect((await kartenDes(e.lernende, e.kopie)).find((k) => k.frage === "Eins")?.antwort).toBe("alt");
    expect(await neuerung(e.ersteller, e.kopie)).toBeNull();
    expect((await waehlen(e.lernende, e.kopie, 99, true)).status).toBe(409);

    expect((await waehlen(e.lernende, e.kopie, n?.nr ?? 0, true)).status).toBe(204);
    const nachher = await kartenDes(e.lernende, e.kopie);
    expect(nachher.map((k) => [k.frage, k.antwort]).sort()).toEqual([
      ["Drei", "alt"],
      ["Eins", "neu"],
      ["Zwei", "meine"],
    ]);
    expect(nachher.find((k) => k.frage === "Eins")).toMatchObject({ id: kopieVon("Eins"), faellig: lernstand });
    expect((await lernzieleDes(e.lernende, e.kopie)).map((l) => l.wortlaut).sort()).toEqual([
      "ACE-Hemmer erklären",
      "Herztöne unterscheiden",
      "den Kreislauf beschreiben",
    ]);
    const notizen = notizKurzSchema.array().parse(await (await u.anfrage("/api/notizen", { cookie: e.lernende })).json());
    expect(notizen.map((x) => x.titel)).toEqual(["Meine Notiz, ergänzt"]);
    const notiz = notizSchema.parse(await (await u.anfrage(`/api/notizen/${notizen[0]?.id ?? ""}`, { cookie: e.lernende })).json());
    const bild = await u.anfrage(String(notiz.inhalt.find((b) => b.type === "image")?.props.url), { cookie: e.lernende });
    expect(new Uint8Array(await bild.arrayBuffer())).toEqual(pngBauen(3, 3));
    expect(await neuerung(e.lernende, e.kopie)).toBeNull();

    // Die nächste Fassung vergleicht mit der übernommenen, "Drei" steht nicht noch einmal unter "entfernt".
    await e.speichern({ lernziele: [e.ace, e.kreislauf, e.herztoene], karten: [e.karten.Eins, e.karten.Zwei], notizen: [] });
    expect(await neuerung(e.lernende, e.kopie)).toMatchObject({ neu: [], geaendert: [], entfernt: [{ art: "notiz" }] });
  });

  test("Nicht übernehmen: Der Hinweis geht weg, die Kopie bleibt, und die nächste Fassung meldet sich wieder", async () => {
    const e = await geoeffnet("b");
    await u.anfrage(`/api/karten/${e.karten.Eins ?? ""}`, { cookie: e.ersteller, methode: "PATCH", body: { antwort: "neu" } });
    await e.speichern({});
    const n = await neuerung(e.lernende, e.kopie);
    expect(namen(n?.geaendert)).toEqual(["Eins"]);
    expect((await waehlen(e.lernende, e.kopie, n?.nr ?? 0, false)).status).toBe(204);
    expect(await neuerung(e.lernende, e.kopie)).toBeNull();
    expect((await kartenDes(e.lernende, e.kopie)).every((k) => k.antwort === "alt")).toBe(true);
    await e.speichern({});
    expect(namen((await neuerung(e.lernende, e.kopie))?.geaendert)).toEqual(["Eins"]);
  });

  test("Was die lernende Person gelöscht hat, kommt nicht zurück, auch keine neue Karte zu einem gelöschten Lernziel", async () => {
    const e = await geoeffnet("c");
    const eins = (await kartenDes(e.lernende, e.kopie)).find((k) => k.frage === "Eins")?.id ?? "";
    await u.anfrage(`/api/karten/${eins}`, { cookie: e.lernende, methode: "DELETE" });
    const herztoene = (await lernzieleDes(e.lernende, e.kopie)).find((l) => l.wortlaut === "Herztöne zuordnen")?.id ?? "";
    await u.anfrage(`/api/lernziele/${herztoene}`, { cookie: e.lernende, methode: "DELETE" });
    await u.anfrage(`/api/karten/${e.karten.Eins ?? ""}`, { cookie: e.ersteller, methode: "PATCH", body: { antwort: "neu" } });
    await u.alsVerwaltung(`
      INSERT INTO karteikarte (person_id, lernziel_id, frage, antwort, faellig, fsrs)
      SELECT person_id, id, 'Vier', 'x', now(), '{}'::jsonb FROM lernziel WHERE id = '${e.herztoene}'`);
    const vier = (await kartenDes(e.ersteller, e.themaId)).find((k) => k.frage === "Vier")?.id ?? "";
    await e.speichern({ karten: [...e.auswahl.karten, vier] });
    expect(await neuerung(e.lernende, e.kopie)).toBeNull();
  });

  test("Der Ersteller bekommt seine Auswahl zurück, der Link bleibt, wer danach öffnet, bekommt die neue Fassung", async () => {
    const e = await geoeffnet("d");
    await u.anfrage(`/api/karten/${e.karten.Drei ?? ""}`, { cookie: e.ersteller, methode: "DELETE" });
    const vorgabe = eLearningVorgabeSchema.parse(await (await u.anfrage(`/api/e-learnings/${e.id}`, { cookie: e.ersteller })).json());
    expect(vorgabe).toMatchObject({
      titel: "Herz",
      themaId: e.themaId,
      auswahl: { lernziele: [e.kreislauf, e.herztoene], karten: [e.karten.Eins, e.karten.Zwei] },
      material: [{ art: "notiz", id: e.notizId, titel: "Meine Notiz" }],
      fehlend: ["Drei"],
    });
    expect((await u.anfrage(`/api/e-learnings/${e.id}`, { cookie: e.lernende })).status).toBe(404);
    expect((await u.anfrage(`/api/e-learnings/${e.id}`, { cookie: e.lernende, methode: "PUT", body: e.auswahl })).status).toBe(404);

    await e.speichern({ titel: "Herz, neu", karten: [e.karten.Eins] });
    expect((await oeffnen(e.lernende, e.token, "falsch")).status).toBe(403);
    const { themaId: zweite } = eLearningGeoeffnetSchema.parse(await (await oeffnen(e.lernende, e.token, "geheim")).json());
    expect((await kartenDes(e.lernende, zweite)).map((k) => k.frage)).toEqual(["Eins"]);
    expect(await neuerung(e.lernende, zweite)).toBeNull();
    // Nichts über Lernende beim Ersteller.
    const liste = (await (await u.anfrage("/api/e-learnings", { cookie: e.ersteller })).json()) as object[];
    expect(Object.keys(liste[0] ?? {}).sort()).toEqual(["angelegtAm", "id", "titel"]);
    await u.anfrage(`/api/e-learnings/${e.id}`, { cookie: e.ersteller, methode: "DELETE" });
    expect(await neuerung(e.lernende, e.kopie)).toBeNull();
  });
});
