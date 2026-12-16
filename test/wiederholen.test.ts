import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, test } from "vitest";
import { lernzielListeSchema, profilSchema, wiederholenAuswahlSchema, type Ansicht, type Prioritaet, type Stand, type Zweck } from "../src/shared/schemas";
import { personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";

// Wiederholen, Ticket 32. Siehe 03-lernablauf.md ("Wiederholen", "Ansichten") und im Mockup TL.filter und
// TL.startAnsicht. Die Karten legt der Test direkt in der Datenbank an, damit Stand, Priorität, Termine und
// Fälligkeit genau so sind, wie die Regel es verlangt.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

async function thema(umgebung: Umgebung, cookie: string, name: string, zweck: Zweck = "beides", pruefungInTagen?: number) {
  const antwort = await umgebung.anfrage("/api/themen", { cookie, body: { name, zweck } });
  const { id } = (await antwort.json()) as { id: string };
  if (pruefungInTagen !== undefined) {
    await umgebung.alsVerwaltung(
      `INSERT INTO termin (person_id, thema_id, name, art, datum)
       SELECT person_id, id, 'Prüfung', 'pruefung', current_date + ${String(pruefungInTagen)} FROM thema WHERE id = '${id}'`,
    );
  }
  return id;
}

interface KartenAngaben {
  frage: string;
  stand?: Stand;
  prioritaet?: Prioritaet;
  unklar?: boolean;
  booster?: boolean;
  /** Tage seit der Fälligkeit. Negativ: erst in so vielen Tagen fällig. */
  ueberfaellig?: number;
  /** Tage seit der letzten Wiederholung. Ohne Angabe nie wiederholt. */
  zuletzt?: number;
  /** Ticket 142: die Session, in der die Karte entstand. */
  sessionId?: string;
}

let nr = 0;

/** Legt ein Lernziel mit einer Karte im Thema an und gibt die Frage der Karte zurück. */
async function karte(umgebung: Umgebung, themaId: string, k: KartenAngaben): Promise<string> {
  nr += 1;
  const zuletzt = k.zuletzt === undefined ? "null" : `to_jsonb(now() - interval '${String(k.zuletzt)} days')`;
  await umgebung.alsVerwaltung(
    `WITH l AS (
       INSERT INTO lernziel (person_id, thema_id, nr, wortlaut, denkstufe, prioritaet, stand)
       SELECT person_id, id, ${String(nr)}, 'Ziel ${k.frage}', 'understand', '${k.prioritaet ?? "normal"}', '${k.stand ?? "hinted"}'
       FROM thema WHERE id = '${themaId}' RETURNING id, person_id)
     INSERT INTO karteikarte (person_id, lernziel_id, session_id, frage, antwort, unklar, booster, faellig, fsrs)
     SELECT person_id, id, ${k.sessionId ? `'${k.sessionId}'` : "null"}, '${k.frage}', 'Antwort', ${String(k.unklar ?? false)}, ${String(k.booster ?? false)},
       now() - interval '${String(k.ueberfaellig ?? 0)} days',
       jsonb_build_object('stability', 1, 'difficulty', 5, 'scheduled_days', 1, 'learning_steps', 0, 'reps', 1,
         'lapses', 0, 'state', 2, 'last_review', ${zuletzt})
     FROM l`,
  );
  return k.frage;
}

/** Ticket 142: eine Session im Thema, in der Karten entstehen können. */
async function session(umgebung: Umgebung, themaId: string, name: string): Promise<string> {
  const id = randomUUID();
  await umgebung.alsVerwaltung(
    `INSERT INTO session (id, person_id, thema_id, name, vorwissen, fokus, tiefe, abfrage_abstand, materialtreue, regler)
     SELECT '${id}', person_id, id, '${name}', 'erstes_lernen', 'verstehen', 'standard', 'schritt', 'normal', '{}'
     FROM thema WHERE id = '${themaId}'`,
  );
  return id;
}

async function auswahl(umgebung: Umgebung, cookie: string, ansicht: Ansicht, zeit = 30, nurFaellig = false, sets: string[] = []) {
  const antwort = await umgebung.anfrage(
    `/api/wiederholen?ansicht=${ansicht}&zeit=${String(zeit)}${nurFaellig ? "&faellig=1" : ""}${sets.length ? `&sets=${sets.join(",")}` : ""}`,
    { cookie },
  );
  expect(antwort.status).toBe(200);
  return wiederholenAuswahlSchema.parse(await antwort.json());
}

const fragen = (a: { karten: { frage: string }[] }) => a.karten.map((k) => k.frage);

describe("Vor Prüfung breit und tief", () => {
  test("breit: noch nicht sicher, Priorität normal oder hoch, Prüfung in höchstens 30 Tagen", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "lena");
    const bald = await thema(u, cookie, "Kardiologie", "beides", 10);
    const spaet = await thema(u, cookie, "Nephrologie", "beides", 31);
    const ohne = await thema(u, cookie, "Pneumologie");
    await karte(u, bald, { frage: "offen-normal", stand: "open" });
    await karte(u, bald, { frage: "hinweis-hoch", stand: "hinted", prioritaet: "hoch" });
    await karte(u, bald, { frage: "niedrig", stand: "wrong", prioritaet: "niedrig" });
    await karte(u, bald, { frage: "sitzt", stand: "unaided" });
    await karte(u, bald, { frage: "selbst", stand: "selbst" });
    await karte(u, spaet, { frage: "zu-spaet" });
    await karte(u, ohne, { frage: "ohne-pruefung" });

    const breit = await auswahl(u, cookie, "vor_pruefung_breit");
    const tief = await auswahl(u, cookie, "vor_pruefung_tief");

    expect(fragen(breit).sort()).toEqual(["hinweis-hoch", "offen-normal"]);
    expect(fragen(tief)).toEqual(["hinweis-hoch"]);
  });
});

describe("Praxis und Pause filtern nach dem Zweck des Themas", () => {
  test("Praxis: noch nicht sicher, Priorität normal oder hoch, Thema mit Zweck Praxis oder beides", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "lena");
    const praxis = await thema(u, cookie, "Nähen", "praxis");
    const beides = await thema(u, cookie, "Kardiologie", "beides");
    const pruefung = await thema(u, cookie, "Anatomie", "pruefung");
    await karte(u, praxis, { frage: "praxis" });
    await karte(u, praxis, { frage: "praxis-sitzt", stand: "unaided" });
    await karte(u, praxis, { frage: "praxis-niedrig", prioritaet: "niedrig" });
    await karte(u, beides, { frage: "beides" });
    await karte(u, pruefung, { frage: "pruefung" });

    expect(fragen(await auswahl(u, cookie, "praxis")).sort()).toEqual(["beides", "praxis"]);
    expect(fragen(await auswahl(u, cookie, "pause")).sort()).toEqual(["beides", "praxis"]);
  });

  test("die Uhr begrenzt die Menge: 5, 10 oder 20 Karten, bei Pause 1,5-mal so viele", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "lena");
    const t = await thema(u, cookie, "Nähen", "praxis");
    for (let i = 0; i < 32; i += 1) await karte(u, t, { frage: `k${String(i)}` });

    const mengen = [];
    for (const zeit of [15, 30, 60]) {
      const praxis = await auswahl(u, cookie, "praxis", zeit);
      const pause = await auswahl(u, cookie, "pause", zeit);
      mengen.push([praxis.karten.length, praxis.grenze, pause.karten.length, pause.grenze, praxis.gesamt]);
    }

    expect(mengen).toEqual([
      [5, 5, 8, 8, 32],
      [10, 10, 15, 15, 32],
      [20, 20, 30, 30, 32],
    ]);
  });
});

describe("Markiert, Breit und Langzeitpflege", () => {
  test("Markiert: nur Karten mit ?, ohne Grenze", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "lena");
    const t = await thema(u, cookie, "Kardiologie");
    for (let i = 0; i < 7; i += 1) await karte(u, t, { frage: `unklar${String(i)}`, unklar: true, stand: "unaided" });
    await karte(u, t, { frage: "klar" });

    const markiert = await auswahl(u, cookie, "markiert", 15);

    expect(markiert.grenze).toBeNull();
    expect(fragen(markiert).sort()).toEqual(["unklar0", "unklar1", "unklar2", "unklar3", "unklar4", "unklar5", "unklar6"]);
  });

  test("Breit: alles schon Geprüfte, auch was sitzt", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "lena");
    const t = await thema(u, cookie, "Kardiologie");
    await karte(u, t, { frage: "offen", stand: "open" });
    await karte(u, t, { frage: "sitzt", stand: "unaided" });
    await karte(u, t, { frage: "falsch", stand: "wrong", prioritaet: "niedrig" });

    expect(fragen(await auswahl(u, cookie, "breit")).sort()).toEqual(["falsch", "sitzt"]);
  });

  test("Langzeitpflege: am längsten nicht Gesehenes zuerst", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "lena");
    const t = await thema(u, cookie, "Kardiologie");
    await karte(u, t, { frage: "gestern", stand: "unaided", zuletzt: 1 });
    await karte(u, t, { frage: "vor-90-tagen", stand: "unaided", zuletzt: 90, ueberfaellig: -30 });
    await karte(u, t, { frage: "vor-10-tagen", stand: "hinted", zuletzt: 10 });

    expect(fragen(await auswahl(u, cookie, "langzeitpflege"))).toEqual(["vor-90-tagen", "vor-10-tagen", "gestern"]);
  });
});

describe("Sortierung und Durchgang", () => {
  test("Booster, dann Priorität, dann Stand, dann Überfälligkeit", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "lena");
    const t = await thema(u, cookie, "Kardiologie");
    await karte(u, t, { frage: "normal-hinweis-alt", stand: "hinted", ueberfaellig: 9 });
    await karte(u, t, { frage: "normal-hinweis-neu", stand: "hinted", ueberfaellig: 1 });
    await karte(u, t, { frage: "normal-falsch", stand: "wrong" });
    await karte(u, t, { frage: "hoch-sitzt", stand: "unaided", prioritaet: "hoch" });
    await karte(u, t, { frage: "niedrig-booster", stand: "unaided", prioritaet: "niedrig", booster: true });

    expect(fragen(await auswahl(u, cookie, "breit"))).toEqual([
      "niedrig-booster",
      "hoch-sitzt",
      "normal-falsch",
      "normal-hinweis-alt",
      "normal-hinweis-neu",
    ]);
  });

  test("im Durchgang wechseln die Themen ab, solange es Karten aus verschiedenen Themen gibt", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "lena");
    const a = await thema(u, cookie, "Kardiologie");
    const b = await thema(u, cookie, "Nephrologie");
    await karte(u, a, { frage: "a1", booster: true });
    await karte(u, a, { frage: "a2", prioritaet: "hoch" });
    await karte(u, a, { frage: "a3", prioritaet: "hoch" });
    await karte(u, b, { frage: "b1" });

    const breit = await auswahl(u, cookie, "breit");
    const frageVon = new Map(breit.karten.map((k) => [k.id, k.frage]));

    expect(breit.durchgang.map((id) => frageVon.get(id))).toEqual(["a1", "b1", "a2", "a3"]);
  });

  test("Heute zählt nur fällige Karten, und jede Ansicht nennt ihre Anzahl", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "lena");
    const t = await thema(u, cookie, "Kardiologie", "pruefung", 5);
    await karte(u, t, { frage: "faellig" });
    await karte(u, t, { frage: "morgen", ueberfaellig: -1 });
    await karte(u, t, { frage: "unklar", unklar: true, ueberfaellig: -3 });

    const alle = await auswahl(u, cookie, "breit");
    const heute = await auswahl(u, cookie, "breit", 30, true);

    expect(fragen(alle).sort()).toEqual(["faellig", "morgen", "unklar"]);
    expect(fragen(heute)).toEqual(["faellig"]);
    expect(heute.anzahlen).toEqual({
      vor_pruefung_breit: 1,
      vor_pruefung_tief: 0,
      breit: 1,
      praxis: 0,
      pause: 0,
      langzeitpflege: 1,
      markiert: 0,
    });
  });

  test("Karten anderer Personen erscheinen nicht, eine unbekannte Ansicht oder Uhr nimmt der Server nicht an", async () => {
    u = await umgebungErstellen([]);
    const lena = await personAnmelden(u, "lena");
    const mara = await personAnmelden(u, "mara");
    await karte(u, await thema(u, lena, "Kardiologie"), { frage: "von-lena" });

    expect(fragen(await auswahl(u, mara, "breit"))).toEqual([]);
    expect((await u.anfrage("/api/wiederholen?ansicht=alles&zeit=30", { cookie: lena })).status).toBe(400);
    expect((await u.anfrage("/api/wiederholen?ansicht=breit&zeit=45", { cookie: lena })).status).toBe(400);
  });
});

// Ticket 142, Entscheid vom 16.12.2026: Die Karten einer Session bilden ein Set wie im Mockup (setsAns, TL.selCards).
describe("Sets", () => {
  test("jede Session mit passenden Karten ist ein Set; angekreuzte Sets fragen alle ihre Karten ab, ohne Grenze der Uhr", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "lena");
    const t = await thema(u, cookie, "Kardiologie");
    const herz = await session(u, t, "Herzzyklus");
    const ekg = await session(u, t, "EKG");
    const leer = await session(u, t, "Ohne Karten");
    for (const nr of [1, 2, 3, 4, 5, 6]) await karte(u, t, { frage: `herz${String(nr)}`, sessionId: herz });
    await karte(u, t, { frage: "ekg1", sessionId: ekg });
    await karte(u, t, { frage: "ekg-morgen", sessionId: ekg, ueberfaellig: -1 });
    await karte(u, t, { frage: "ohne-session" });

    const heute = await auswahl(u, cookie, "breit", 15, true);
    const gewaehlt = await auswahl(u, cookie, "breit", 15, true, [ekg, herz]);

    expect(heute.sets.map((s) => [s.name, s.anzahl])).toEqual([
      ["EKG", 1],
      ["Herzzyklus", 6],
    ]);
    expect(heute.sets.some((s) => s.id === leer)).toBe(false);
    expect(fragen(gewaehlt)).toEqual(["ekg1", "herz1", "herz2", "herz3", "herz4", "herz5", "herz6"]);
    expect(gewaehlt.durchgang).toEqual(gewaehlt.karten.map((k) => k.id));
  });
});

describe("Wiederholen läuft auch ohne Turny", () => {
  test("bei erreichtem Kostenlimit: Auswahl, Frage wörtlich, Selbstbewertung setzt die nächste Fälligkeit nach FSRS", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "lena");
    const t = await thema(u, cookie, "Kardiologie");
    await karte(u, t, { frage: "Warum senkt ein ACE-Hemmer die Nachlast?" });
    await u.alsVerwaltung("UPDATE karteikarte SET gesperrt = false");
    await u.alsVerwaltung("UPDATE person SET kostenlimit_dollar = 0");
    const vorher = await auswahl(u, cookie, "breit", 15, true);
    const id = vorher.durchgang[0] ?? "";

    const frage = await u.anfrage(`/api/karten/${id}/frage`, { cookie, body: {} });
    const bewertet = await u.anfrage(`/api/karten/${id}/wiederholung`, { cookie, body: { ergebnis: "richtig", sicherheit: 90 } });

    expect(await frage.json()).toEqual({ frage: "Warum senkt ein ACE-Hemmer die Nachlast?", umformuliert: false });
    expect(bewertet.status).toBe(200);
    expect(fragen(await auswahl(u, cookie, "breit", 15, true))).toEqual([]);
    expect(u.api.anfragen).toHaveLength(0);
  });
});

describe("Selbstbewertung beim Wiederholen (Ticket 156)", () => {
  test("setzt den Stand; der Versuch ohne Session zählt mit Sicherheit für die Grafik und mit XP, nicht in Meine Fehler, und geht mit dem Thema", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "lena");
    const t = await thema(u, cookie, "Kardiologie");
    await karte(u, t, { frage: "Warum senkt ein ACE-Hemmer die Nachlast?", stand: "unaided" });
    const [id] = (await auswahl(u, cookie, "breit", 15, true)).durchgang;
    const umgebung = u;
    const xp = async () => profilSchema.parse(await (await umgebung.anfrage("/api/profil", { cookie })).json()).xpGesamt;

    const bewertet = await u.anfrage(`/api/karten/${id ?? ""}/wiederholung`, {
      cookie,
      body: { ergebnis: "falsch", sicherheit: 90, antwort: "Sie erhöhen das Volumen." },
    });

    expect(bewertet.status).toBe(200);
    const lernziele = lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${t}/lernziele`, { cookie })).json());
    expect(lernziele.map((l) => l.stand)).toEqual(["wrong"]);
    expect(await (await u.anfrage(`/api/themen/${t}/sicherheit`, { cookie })).json()).toEqual([{ sicherheit: 90, anzahl: 1, richtig: 0 }]);
    expect(await xp()).toBe(1);
    // "Meine Fehler" nimmt nur Fehler aus dem Hauptgespräch einer Session auf (03-lernablauf.md, Entscheid vom 14.12.2026).
    expect(await (await u.anfrage("/api/fehler", { cookie })).json()).toEqual([]);

    expect((await u.anfrage(`/api/themen/${t}`, { cookie, methode: "DELETE", body: {} })).status).toBe(204);
    expect(await xp()).toBe(0);
  });
});
