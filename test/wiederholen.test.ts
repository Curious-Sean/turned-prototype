import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, test } from "vitest";
import { kartenthemaSchema, listenkarteSchema, lernzielListeSchema, profilSchema, wiederholenAuswahlSchema, type Prioritaet, type Stand, type WiederholWahl, type Zweck } from "../src/shared/schemas";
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
  /** Tage seit dem Erstellen. */
  erstellt?: number;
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
     INSERT INTO karteikarte (person_id, lernziel_id, session_id, frage, antwort, unklar, booster, faellig, angelegt_am, fsrs)
     SELECT person_id, id, ${k.sessionId ? `'${k.sessionId}'` : "null"}, '${k.frage}', 'Antwort', ${String(k.unklar ?? false)}, ${String(k.booster ?? false)},
       now() - interval '${String(k.ueberfaellig ?? 0)} days', now() - interval '${String(k.erstellt ?? 0)} days',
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

/** Der Filter vor jeder Wahl: alles, am längsten fällig zuerst. */
const OFFEN: WiederholWahl = { tiefe: null, fokus: null, folge: "faellig", markiert: false };

/** `zeit` null: ohne Grenze der Uhr. */
function adresse(wahl: WiederholWahl, zeit: number | null): string {
  const teile = [
    `folge=${wahl.folge}`,
    ...(wahl.tiefe ? [`tiefe=${wahl.tiefe}`] : []),
    ...(wahl.fokus ? [`fokus=${wahl.fokus}`] : []),
    ...(wahl.markiert ? ["markiert=1"] : []),
    ...(zeit === null ? [] : [`zeit=${String(zeit)}`]),
  ];
  return `/api/wiederholen?${teile.join("&")}`;
}

async function auswahl(umgebung: Umgebung, cookie: string, teil: Partial<WiederholWahl> = {}, zeit: number | null = 30, nurFaellig = false, zusatz = "") {
  const antwort = await umgebung.anfrage(`${adresse({ ...OFFEN, ...teil }, zeit)}${nurFaellig ? "&faellig=1" : ""}${zusatz}`, { cookie });
  expect(antwort.status).toBe(200);
  return wiederholenAuswahlSchema.parse(await antwort.json());
}

const fragen = (a: { karten: { frage: string }[] }) => a.karten.map((k) => k.frage);

// Ticket 482, entschieden am 25.12.2026 vom Gründer: Fokus richtet sich nur nach dem Zweck des Themas.
describe("Filter", () => {
  test("Fokus nimmt die Themen mit diesem Zweck oder beidem, Detailtiefe die Prioritäten; ohne Fokus alles", async () => {
    const umgebung = (u = await umgebungErstellen([]));
    const cookie = await personAnmelden(u, "lena");
    const pruefung = await thema(u, cookie, "Anatomie", "pruefung");
    const spaet = await thema(u, cookie, "Kardiologie", "beides", 90);
    const praxis = await thema(u, cookie, "Nähen", "praxis");
    await karte(u, pruefung, { frage: "pruefung-hoch", stand: "wrong", prioritaet: "hoch" });
    await karte(u, pruefung, { frage: "pruefung-niedrig", prioritaet: "niedrig" });
    await karte(u, spaet, { frage: "beides-sitzt", stand: "unaided" });
    await karte(u, praxis, { frage: "praxis-offen", stand: "open" });
    const wahl = async (teil: Partial<WiederholWahl>) => fragen(await auswahl(umgebung, cookie, teil)).sort();

    expect(await wahl({ fokus: "pruefung" })).toEqual(["beides-sitzt", "pruefung-hoch", "pruefung-niedrig"]);
    expect(await wahl({ fokus: "praxis" })).toEqual(["beides-sitzt", "praxis-offen"]);
    expect(await wahl({})).toEqual(["beides-sitzt", "praxis-offen", "pruefung-hoch", "pruefung-niedrig"]);
    expect(await wahl({ tiefe: "standard" })).toEqual(["beides-sitzt", "praxis-offen", "pruefung-hoch"]);
    expect(await wahl({ tiefe: "ueberblick", fokus: "pruefung" })).toEqual(["pruefung-hoch"]);
  });

  test("die Uhr begrenzt die Menge auf 5, 10 oder 20 Karten, ohne Uhr kommen alle", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "lena");
    const t = await thema(u, cookie, "Nähen", "praxis");
    for (let i = 0; i < 22; i += 1) await karte(u, t, { frage: `k${String(i)}` });

    const mengen = [];
    for (const zeit of [15, 30, 60, null]) {
      const { karten, grenze, gesamt } = await auswahl(u, cookie, {}, zeit);
      mengen.push([karten.length, grenze, gesamt]);
    }

    expect(mengen).toEqual([
      [5, 5, 22],
      [10, 10, 22],
      [20, 20, 22],
      [22, null, 22],
    ]);
  });

  test("Markiert: nur Karten mit ?, ohne Grenze", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "lena");
    const t = await thema(u, cookie, "Kardiologie");
    for (let i = 0; i < 7; i += 1) await karte(u, t, { frage: `unklar${String(i)}`, unklar: true, stand: "unaided" });
    await karte(u, t, { frage: "klar" });

    const markiert = await auswahl(u, cookie, { markiert: true }, 15);

    expect(markiert.grenze).toBeNull();
    expect(fragen(markiert).sort()).toEqual(["unklar0", "unklar1", "unklar2", "unklar3", "unklar4", "unklar5", "unklar6"]);
  });

  test("Am längsten nicht wiederholt: am längsten nicht Gesehenes zuerst", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "lena");
    const t = await thema(u, cookie, "Kardiologie");
    await karte(u, t, { frage: "gestern", stand: "unaided", zuletzt: 1 });
    await karte(u, t, { frage: "vor-90-tagen", stand: "unaided", zuletzt: 90, ueberfaellig: -30 });
    await karte(u, t, { frage: "vor-10-tagen", stand: "hinted", zuletzt: 10 });

    expect(fragen(await auswahl(u, cookie, { folge: "lange" }))).toEqual(["vor-90-tagen", "vor-10-tagen", "gestern"]);
  });
});

// Ticket 482: Auf der Übersicht hat jedes Thema mit fälligen Karten eine Zeile.
describe("Karten nach Thema", () => {
  test("ein Durchgang nimmt nur die Karten der gewählten Themen, auch die ohne Thema", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "lena");
    const a = await thema(u, cookie, "Kardiologie");
    const b = await thema(u, cookie, "Nephrologie");
    const c = await thema(u, cookie, "Pneumologie");
    await karte(u, a, { frage: "a1", prioritaet: "hoch" });
    await karte(u, a, { frage: "a2", prioritaet: "hoch" });
    await karte(u, b, { frage: "b1" });
    await karte(u, c, { frage: "ohne-thema" });
    // Karten ohne Thema gibt es zu Lernzielen einer Session ohne Thema (Ticket 292).
    const ohne = await session(u, c, "Ohne Thema");
    await u.alsVerwaltung(`UPDATE session SET thema_id = null WHERE id = '${ohne}'`);
    await u.alsVerwaltung(`UPDATE lernziel SET thema_id = null, session_id = '${ohne}' WHERE wortlaut = 'Ziel ohne-thema'`);

    const zwei = await auswahl(u, cookie, {}, 30, true, `&themen=${a},${b}`);
    const frageVon = new Map(zwei.karten.map((k) => [k.id, k.frage]));

    expect(zwei.durchgang.map((id) => frageVon.get(id))).toEqual(["a1", "a2", "b1"]);
    expect(fragen(await auswahl(u, cookie, {}, 30, true, "&themen=ohne"))).toEqual(["ohne-thema"]);
    // Ticket 498: Karten ohne Thema stehen unter ihrer Session und lassen sich je Session starten.
    await u.alsVerwaltung(`UPDATE karteikarte SET session_id = '${ohne}' WHERE frage = 'ohne-thema'`);
    expect(fragen(await auswahl(u, cookie, {}, 30, true, `&themen=session:${ohne}`))).toEqual(["ohne-thema"]);
    expect(fragen(await auswahl(u, cookie, {}, 30, true, `&themen=session:${randomUUID()}`))).toEqual([]);
    const themen = kartenthemaSchema.array().parse(await (await u.anfrage("/api/wiederholen/themen", { cookie })).json());
    expect(themen.find((x) => x.themaId === null)?.session).toEqual({ id: ohne, name: "Ohne Thema" });
  });

  test("je Thema stehen nur fällige Karten in Stapeln nach Priorität, zuletzt dran zählt über alle Karten", async () => {
    u = await umgebungErstellen([]);
    const lena = await personAnmelden(u, "lena");
    const mara = await personAnmelden(u, "mara");
    const herz = await thema(u, lena, "Kardiologie", "pruefung", 12);
    const niere = await thema(u, lena, "Nephrologie");
    await karte(u, herz, { frage: "alt", ueberfaellig: 6, zuletzt: 9 });
    await karte(u, herz, { frage: "neu", ueberfaellig: 2, zuletzt: 5 });
    await karte(u, herz, { frage: "offen", stand: "open", prioritaet: "hoch" });
    await karte(u, herz, { frage: "morgen", ueberfaellig: -1, zuletzt: 1 });
    await karte(u, niere, { frage: "auch-morgen", ueberfaellig: -1 });
    const lesen = async (cookie: string) =>
      kartenthemaSchema.array().parse(await (await (u as Umgebung).anfrage("/api/wiederholen/themen", { cookie })).json());
    const tageHer = (iso: string | null | undefined) => Math.round((Date.now() - Date.parse(iso ?? "")) / 86_400_000);

    const themen = await lesen(lena);

    // Ticket 498: Ein Thema ohne fällige Karten kommt mit, damit die Übersicht den Weg zur grossen Ansicht zeigt.
    expect(themen.map((x) => [x.themaId, x.stapel.length > 0]).sort()).toEqual([[herz, true], [niere, false]].sort());
    themen.sort((x, y) => y.stapel.length - x.stapel.length);
    expect(themen[0]).toMatchObject({ themaId: herz, thema: "Kardiologie", zweck: "pruefung", pruefungInTagen: 12 });
    expect(tageHer(themen[0]?.zuletzt)).toBe(1);
    expect(themen[0]?.stapel.map((s) => [s.prioritaet, s.geprueft, s.anzahl, tageHer(s.faelligSeit)]).sort()).toEqual([
      ["hoch", false, 1, 0],
      ["normal", true, 2, 6],
    ]);
    expect(await lesen(mara)).toEqual([]);

    // Ticket 498: Die grosse Ansicht bekommt jede Karte, auch die noch nicht fällige, aber nur die eigenen.
    const einzeln = async (cookie: string) =>
      listenkarteSchema.array().parse(await (await (u as Umgebung).anfrage("/api/wiederholen/karten", { cookie })).json());
    const alle = await einzeln(lena);
    expect(fragen({ karten: alle }).sort()).toEqual(["alt", "auch-morgen", "morgen", "neu", "offen"]);
    expect(alle.find((k) => k.frage === "alt")).toMatchObject({ zweck: "pruefung", pruefungInTagen: 12, session: null });
    expect(await einzeln(mara)).toEqual([]);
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

    expect(fragen(await auswahl(u, cookie))).toEqual([
      "niedrig-booster",
      "hoch-sitzt",
      "normal-falsch",
      "normal-hinweis-alt",
      "normal-hinweis-neu",
    ]);
  });

  // Ticket 491, entschieden am 25.12.2026 vom Gründer: Neue Karten verdrängen das Fällige nicht.
  test("nie beantwortete Karten kommen ohne Fokus nach den anderen, ausser bei Zuletzt erstellt", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "lena");
    const t = await thema(u, cookie, "Kardiologie");
    await karte(u, t, { frage: "falsch", stand: "wrong", zuletzt: 5, erstellt: 40 });
    await karte(u, t, { frage: "sitzt", stand: "unaided", zuletzt: 60, erstellt: 90 });
    for (const i of [1, 2, 3, 4]) await karte(u, t, { frage: `neu${String(i)}`, stand: "open", prioritaet: "hoch", erstellt: i });
    const erste = async (teil: Partial<WiederholWahl>) => fragen(await auswahl(u as Umgebung, cookie, teil, 15)).slice(0, 3);

    expect(await erste({ folge: "faellig" })).toEqual(["falsch", "sitzt", "neu1"]);
    expect(await erste({ folge: "pruefung" })).toEqual(["falsch", "sitzt", "neu1"]);
    expect(await erste({ folge: "lange" })).toEqual(["sitzt", "falsch", "neu1"]);
    expect(await erste({ folge: "erstellt" })).toEqual(["neu1", "neu2", "neu3"]);
    // Mit Fokus gilt die Reihenfolge wie vor Ticket 491: Priorität und Stand zuerst.
    expect((await erste({ fokus: "pruefung" })).every((f) => f.startsWith("neu"))).toBe(true);
  });

  // Ticket 501, entschieden am 25.12.2026 vom Gründer: die Themen nicht mischen.
  test("der Durchgang behält die gewählte Reihenfolge, auch mit Karten aus verschiedenen Themen", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "lena");
    const a = await thema(u, cookie, "Kardiologie");
    const b = await thema(u, cookie, "Nephrologie");
    await karte(u, a, { frage: "a1", booster: true });
    await karte(u, a, { frage: "a2", prioritaet: "hoch" });
    await karte(u, a, { frage: "a3", prioritaet: "hoch" });
    await karte(u, b, { frage: "b1" });

    const breit = await auswahl(u, cookie);
    const frageVon = new Map(breit.karten.map((k) => [k.id, k.frage]));

    expect(breit.durchgang.map((id) => frageVon.get(id))).toEqual(["a1", "a2", "a3", "b1"]);
    expect(breit.durchgang).toEqual(breit.karten.map((k) => k.id));
  });

  test("Heute zählt nur fällige Karten", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "lena");
    const t = await thema(u, cookie, "Kardiologie", "pruefung", 5);
    await karte(u, t, { frage: "faellig" });
    await karte(u, t, { frage: "morgen", ueberfaellig: -1 });
    await karte(u, t, { frage: "unklar", unklar: true, ueberfaellig: -3 });

    const alle = await auswahl(u, cookie);
    const heute = await auswahl(u, cookie, {}, 30, true);

    expect(fragen(alle).sort()).toEqual(["faellig", "morgen", "unklar"]);
    expect(fragen(heute)).toEqual(["faellig"]);
  });

  test("Karten anderer Personen erscheinen nicht, eine unbekannte Detailtiefe oder Uhr nimmt der Server nicht an", async () => {
    u = await umgebungErstellen([]);
    const lena = await personAnmelden(u, "lena");
    const mara = await personAnmelden(u, "mara");
    await karte(u, await thema(u, lena, "Kardiologie"), { frage: "von-lena" });

    expect(fragen(await auswahl(u, mara))).toEqual([]);
    expect((await u.anfrage("/api/wiederholen?tiefe=alles&folge=faellig&zeit=30", { cookie: lena })).status).toBe(400);
    expect((await u.anfrage("/api/wiederholen?tiefe=detail&folge=faellig&zeit=45", { cookie: lena })).status).toBe(400);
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

    const heute = await auswahl(u, cookie, {}, 15, true);
    const gewaehlt = await auswahl(u, cookie, {}, 15, true, `&sets=${ekg},${herz}`);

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
    const vorher = await auswahl(u, cookie, {}, 15, true);
    const id = vorher.durchgang[0] ?? "";

    const frage = await u.anfrage(`/api/karten/${id}/frage`, { cookie, body: {} });
    const bewertet = await u.anfrage(`/api/karten/${id}/wiederholung`, { cookie, body: { ergebnis: "richtig", sicherheit: 90 } });

    expect(await frage.json()).toEqual({ frage: "Warum senkt ein ACE-Hemmer die Nachlast?", umformuliert: false });
    expect(bewertet.status).toBe(200);
    expect(fragen(await auswahl(u, cookie, {}, 15, true))).toEqual([]);
    expect(u.api.anfragen).toHaveLength(0);
  });
});

describe("Selbstbewertung beim Wiederholen (Ticket 156)", () => {
  test("setzt den Stand; der Versuch ohne Session zählt mit Sicherheit für die Grafik und mit XP, nicht in Meine Fehler, und geht mit dem Thema", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "lena");
    const t = await thema(u, cookie, "Kardiologie");
    await karte(u, t, { frage: "Warum senkt ein ACE-Hemmer die Nachlast?", stand: "unaided" });
    const [id] = (await auswahl(u, cookie, {}, 15, true)).durchgang;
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
