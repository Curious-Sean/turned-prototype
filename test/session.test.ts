import { afterEach, describe, expect, test } from "vitest";
import { dokumentSchema, fehlerSchema, lernzielListeSchema, sessionSchema, startregler, type SessionStarten } from "../src/shared/schemas";
import { pdfSchneiden } from "../src/shared/pdf-schneiden";
import { pdfBauen } from "./pdf";
import { hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Session starten und Plan, Ticket 12. Siehe 03-lernablauf.md ("Session starten", "Ablauf einer Session", Schritt 1)
// und 02-datenmodell.md ("Session", "Plan"). Die Messages-API ist durch Aufnahmen ersetzt.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

/** Speichert Lernziele im Thema: L1 ist Grundlage von L2. Gibt sie nach Kurznummer zurück. */
async function lernzieleAnlegen(umgebung: Umgebung, cookie: string, themaId: string) {
  const antwort = await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, {
    cookie,
    body: {
      lernziele: [
        { wortlaut: "den Kreislauf beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] },
        { wortlaut: "erklären, wie ACE-Hemmer wirken", denkstufe: "understand", erkennbarAn: "", grundlagen: [0] },
        { wortlaut: "eine Therapie wählen", denkstufe: "apply", erkennbarAn: "", grundlagen: [1] },
      ],
    },
  });
  return lernzielListeSchema.parse(await antwort.json());
}

const SKRIPT = { name: "skript.txt", daten: "Herzinsuffizienz hat viele Ursachen. ACE-Hemmer senken die Nachlast." };

/** Startet eine Session wie "Plan erstellen" im Dialog "Neue Session". */
function starten(umgebung: Umgebung, cookie: string, eingabe: SessionStarten): Promise<Response> {
  return umgebung.anfrage("/api/sessions", { cookie, body: eingabe });
}

describe("Session starten", () => {
  test("Fokus, Tiefe, Abfrage-Abstand, Weglassen und Filter werden gespeichert", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const themaId = await themaAnlegen(u, cookie, "Herzinsuffizienz");
    const [l1, l2] = await lernzieleAnlegen(u, cookie, themaId);

    const antwort = await starten(u, cookie, {
      themaId,
      lernzielIds: [l2?.id ?? ""],
      fokus: "anwenden",
      tiefe: "detail",
      abfrageAbstand: "mehrere_schritte",
      weglassen: "Kinderkardiologie",
      tiefenfilter: "wenn es die Behandlung ändert",
      materialtreue: "normal",
      schwerpunkt: "vor allem Medikamente",
      vorwissen: "vor_pruefung",
    });

    expect(antwort.status).toBe(201);
    const { id } = sessionSchema.parse(await antwort.json());
    const gelesen = sessionSchema.parse(await (await u.anfrage(`/api/sessions/${id}`, { cookie })).json());
    expect(gelesen).toMatchObject({
      themaId,
      lernzielIds: [l2?.id],
      fokus: "anwenden",
      tiefe: "detail",
      abfrageAbstand: "mehrere_schritte",
      weglassen: "Kinderkardiologie",
      tiefenfilter: "wenn es die Behandlung ändert",
      // Ohne Material gilt flexibel, auch wenn die Anfrage anderes nennt (Ticket 87).
      materialtreue: "flexibel",
      schwerpunkt: "vor allem Medikamente",
      vorwissen: "vor_pruefung",
      status: "laeuft",
      plan: null,
    });
    expect(gelesen.lernzielIds).not.toContain(l1?.id);
  });

  test("ohne Angabe gelten Weglassen, Filter und Materialtreue des Themas, die Regler aus dem Fokus", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const themaId = await themaAnlegen(u, cookie, "Herzinsuffizienz");
    await u.anfrage(`/api/themen/${themaId}`, {
      cookie,
      methode: "PATCH",
      body: { rahmen: { weglassen: "Kinder", tiefenfilter: "wenn es die Therapie ändert", materialtreue: "normal" } },
    });
    const [l1] = await lernzieleAnlegen(u, cookie, themaId);
    const dokument = dokumentSchema.parse(await (await hochladen(u, cookie, themaId, SKRIPT)).json());

    const mitMaterial = sessionSchema.parse(
      await (await starten(u, cookie, { themaId, lernzielIds: [l1?.id ?? ""], dokumentIds: [dokument.id] })).json(),
    );
    const ohneMaterial = sessionSchema.parse(
      await (await starten(u, cookie, { themaId, lernzielIds: [l1?.id ?? ""], fokus: "anwenden" })).json(),
    );

    expect(mitMaterial).toMatchObject({
      dokumentIds: [dokument.id],
      weglassen: "Kinder",
      tiefenfilter: "wenn es die Therapie ändert",
      materialtreue: "normal",
      fokus: "verstehen",
      tiefe: "standard",
      abfrageAbstand: "denkschritt",
      vorwissen: "erstes_lernen",
      regler: startregler("verstehen"),
      name: "Den Kreislauf beschreiben",
    });
    // Ohne Material erklärt Turny aus allgemeinem Wissen (03-lernablauf.md, "Material").
    expect(ohneMaterial).toMatchObject({ materialtreue: "flexibel", regler: startregler("anwenden") });
  });

  test("Regler aus dem Fokus wie im Mockup: Freie Antwort maximal, betonte Stufen maximal, sonst Standard", () => {
    expect(startregler("verstehen")).toEqual({
      remember: "maximal",
      understand: "maximal",
      apply: "standard",
      analyse: "standard",
      evaluate: "standard",
      create: "standard",
      integrativ: "standard",
      transfer: "standard",
      freieAntwort: "maximal",
    });
    expect(startregler("anwenden")).toMatchObject({
      remember: "standard",
      understand: "standard",
      apply: "maximal",
      create: "maximal",
      freieAntwort: "maximal",
    });
  });

  test("ohne Thema braucht die Session einen Schwerpunkt und keine Lernziele", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");

    const ohneSchwerpunkt = await starten(u, cookie, { themaId: null });
    const mitSchwerpunkt = await starten(u, cookie, { themaId: null, schwerpunkt: "wie ein EKG entsteht" });

    expect(ohneSchwerpunkt.status).toBe(400);
    expect(mitSchwerpunkt.status).toBe(201);
    expect(sessionSchema.parse(await mitSchwerpunkt.json())).toMatchObject({
      themaId: null,
      name: "Wie ein EKG entsteht",
      lernzielIds: [],
      materialtreue: "flexibel",
    });
  });

  test("mit Thema braucht die Session mindestens ein Lernziel", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const themaId = await themaAnlegen(u, cookie);

    const antwort = await starten(u, cookie, { themaId, lernzielIds: [] });

    expect(antwort.status).toBe(400);
    expect(fehlerSchema.parse(await antwort.json()).code).toBe("ungueltige_eingabe");
  });

  test("Lernziele aus einem anderen Thema nimmt der Server nicht an", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const herz = await themaAnlegen(u, cookie, "Herz");
    const niere = await themaAnlegen(u, cookie, "Niere");
    const [ausHerz] = await lernzieleAnlegen(u, cookie, herz);

    const antwort = await starten(u, cookie, { themaId: niere, lernzielIds: [ausHerz?.id ?? ""] });

    expect(antwort.status).toBe(400);
  });

  test("Thema und Session einer anderen Person bleiben unsichtbar", async () => {
    u = await umgebungErstellen();
    const lena = await personAnmelden(u, "lena");
    const max = await personAnmelden(u, "max");
    const themaId = await themaAnlegen(u, lena);
    const [l1] = await lernzieleAnlegen(u, lena, themaId);
    const { id } = sessionSchema.parse(await (await starten(u, lena, { themaId, lernzielIds: [l1?.id ?? ""] })).json());

    expect((await starten(u, max, { themaId, lernzielIds: [l1?.id ?? ""] })).status).toBe(404);
    expect((await u.anfrage(`/api/sessions/${id}`, { cookie: max })).status).toBe(404);
  });

  // Ticket 67, 02-datenmodell.md "Dokumente in einer Session": Eine Session startet erst, wenn alle gewählten
  // Dokumente eingelesen sind.
  test("mit einem Dokument, das noch eingelesen wird, startet keine Session", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const themaId = await themaAnlegen(u, cookie);
    const [l1] = await lernzieleAnlegen(u, cookie, themaId);
    const dokument = dokumentSchema.parse(await (await hochladen(u, cookie, themaId, SKRIPT)).json());
    await u.alsVerwaltung(`UPDATE dokument SET status = 'wird_eingelesen' WHERE id = '${dokument.id}'`);

    const antwort = await starten(u, cookie, { themaId, lernzielIds: [l1?.id ?? ""], dokumentIds: [dokument.id] });

    expect(antwort.status).toBe(409);
    expect(fehlerSchema.parse(await antwort.json()).code).toBe("material_wird_eingelesen");
  });

  test("mit einem Dokument, dessen Einlesen gescheitert ist, startet keine Session", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const themaId = await themaAnlegen(u, cookie);
    const [l1] = await lernzieleAnlegen(u, cookie, themaId);
    const dokument = dokumentSchema.parse(await (await hochladen(u, cookie, themaId, SKRIPT)).json());
    await u.alsVerwaltung(`UPDATE dokument SET status = 'fehlgeschlagen' WHERE id = '${dokument.id}'`);

    const antwort = await starten(u, cookie, { themaId, lernzielIds: [l1?.id ?? ""], dokumentIds: [dokument.id] });

    expect(antwort.status).toBe(400);
    expect(fehlerSchema.parse(await antwort.json()).code).toBe("ungueltige_eingabe");
  });

  // Ticket 74, 02-datenmodell.md "Dokumente in einer Session": höchstens 200 Seiten pro Session, summiert über das
  // gewählte Material.
  test("mit über 200 Seiten Material zusammen startet keine Session, mit einem Teil davon schon", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const themaId = await themaAnlegen(u, cookie);
    const [l1] = await lernzieleAnlegen(u, cookie, themaId);
    const skript = { name: "skript.pdf", daten: pdfBauen(Array.from({ length: 101 }, () => ({ zeilen: ["Herz und Kreislauf, Text der Seite"] }))) };
    const a = dokumentSchema.parse(await (await hochladen(u, cookie, themaId, skript)).json());
    const b = dokumentSchema.parse(await (await hochladen(u, cookie, themaId, skript)).json());

    const zuViel = await starten(u, cookie, { themaId, lernzielIds: [l1?.id ?? ""], dokumentIds: [a.id, b.id] });

    expect(zuViel.status).toBe(422);
    expect(fehlerSchema.parse(await zuViel.json()).code).toBe("zu_viele_seiten");
    expect((await starten(u, cookie, { themaId, lernzielIds: [l1?.id ?? ""], dokumentIds: [b.id] })).status).toBe(201);
  });

  // Ticket 66: Bei einem Seitenbereich zählen nur die gewählten Seiten, nicht die des ganzen PDFs.
  test("aus einem PDF mit 300 Seiten zählen zweimal 100 gewählte Seiten als 200, die Session startet", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "bereich");
    const themaId = await themaAnlegen(u, cookie);
    const [l1] = await lernzieleAnlegen(u, cookie, themaId);
    const ganz = pdfBauen(Array.from({ length: 300 }, () => ({ zeilen: ["Herz und Kreislauf, Text der Seite"] })));
    const bereich = { name: "skript.pdf", daten: await pdfSchneiden(ganz, Array.from({ length: 100 }, (_, i) => 101 + i)) };
    const felder = { ersteSeite: "101", bildseiten: "[]" };
    const a = dokumentSchema.parse(await (await hochladen(u, cookie, themaId, bereich, true, felder)).json());
    const b = dokumentSchema.parse(await (await hochladen(u, cookie, themaId, bereich, true, felder)).json());
    expect([a.seitenzahl, b.seitenzahl]).toEqual([100, 100]);

    expect((await starten(u, cookie, { themaId, lernzielIds: [l1?.id ?? ""], dokumentIds: [a.id, b.id] })).status).toBe(201);
  });
});

describe("Plan", () => {
  /** Lena wählt nur L2, mit `auchL1` auch L1. L1 ist Grundlage von L2 und sitzt noch nicht. */
  async function sessionMitL2(umgebung: Umgebung, cookie: string, auchL1 = false) {
    const themaId = await themaAnlegen(umgebung, cookie, "Herzinsuffizienz");
    const [l1, l2, l3] = await lernzieleAnlegen(umgebung, cookie, themaId);
    const antwort = await starten(umgebung, cookie, { themaId, lernzielIds: [...(auchL1 ? [l1?.id ?? ""] : []), l2?.id ?? ""] });
    return { themaId, l1, l2, l3, session: sessionSchema.parse(await antwort.json()) };
  }

  test("Grundlagen erscheinen als eigene Lernziele im Plan", async () => {
    u = await umgebungErstellen(["plan.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { themaId, l1, l2, session } = await sessionMitL2(u, cookie);

    const antwort = await u.anfrage(`/api/sessions/${session.id}/plan`, { cookie, methode: "POST" });

    expect(antwort.status).toBe(201);
    const { plan } = sessionSchema.parse(await antwort.json());
    expect(plan?.map((s) => [s.nr, s.name, s.status, s.voraussetzungen])).toEqual([
      [1, "Der Kreislauf", "laeuft", []],
      // Ticket 299: Die Voraussetzungen folgen den Pfeilen des Themas. L4 baut auf keinem Lernziel auf.
      [2, "Vorlast und Nachlast", "offen", []],
      [3, "Wie ACE-Hemmer wirken", "offen", [1, 2]],
    ]);
    expect(plan?.map((s) => s.lernziele.map((l) => [l.kurznummer, l.grundlage]))).toEqual([
      [["L1", true]],
      [["L4", true]],
      [["L2", false]],
    ]);
    // Die neue Grundlage ist ein Lernziel des Themas, L2 baut auf ihr auf.
    const lernziele = lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json());
    const l4 = lernziele.find((l) => l.kurznummer === "L4");
    expect(l4).toMatchObject({ wortlaut: "Vorlast und Nachlast unterscheiden", denkstufe: "understand", stand: "open" });
    expect(lernziele.find((l) => l.id === l2?.id)?.grundlagen).toEqual([l1?.id, l4?.id]);
    // Gelesen sieht der Plan gleich aus.
    const gelesen = sessionSchema.parse(await (await u.anfrage(`/api/sessions/${session.id}`, { cookie })).json());
    expect(gelesen.plan).toEqual(plan);
  });

  test("vergisst Turny eine Grundlage, die noch nicht sitzt, fragt der Code einmal nach", async () => {
    u = await umgebungErstellen(["plan-ohne-grundlage.sse", "plan.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { session } = await sessionMitL2(u, cookie);

    const antwort = await u.anfrage(`/api/sessions/${session.id}/plan`, { cookie, methode: "POST" });

    expect(antwort.status).toBe(201);
    expect(u.api.anfragen).toHaveLength(2);
    expect(JSON.stringify(u.api.anfragen[0])).toContain("Grundlagen, die noch nicht sitzen:\\nL1 ");
    expect(JSON.stringify(u.api.anfragen[1])).toContain("L1 fehlt im Plan.");
  });

  // Ticket 32, 03-lernablauf.md "Ablauf einer Session" Schritt 1: Wer ein Lernziel wählt, will dazu gefragt werden,
  // auch wenn es schon ohne Hilfe später sitzt.
  test("ein gewähltes Lernziel mit Stand ohne Hilfe später kommt in den Plan, fehlt es, fragt der Code einmal nach", async () => {
    const ohneL2 = { datei: "plan.sse", ersetzen: { von: String.raw`\"lernziele\":[\"L2\"]`, durch: String.raw`\"lernziele\":[]` } };
    u = await umgebungErstellen([ohneL2, "plan.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { l2, session } = await sessionMitL2(u, cookie);
    await u.alsVerwaltung(`UPDATE lernziel SET stand = 'unaided' WHERE id = '${l2?.id ?? ""}'`);

    const antwort = await u.anfrage(`/api/sessions/${session.id}/plan`, { cookie, methode: "POST" });

    expect(antwort.status).toBe(201);
    expect(JSON.stringify(u.api.anfragen[0])).toContain("Ziele der Session:\\nL2 (understand, Stand unaided");
    expect(JSON.stringify(u.api.anfragen[1])).toContain("L2 fehlt im Plan.");
    const { plan } = sessionSchema.parse(await antwort.json());
    expect(plan?.flatMap((s) => s.lernziele.map((l) => l.kurznummer))).toContain("L2");
  });

  test("ein Plan bleibt: erneutes Planen fragt Turny nicht", async () => {
    u = await umgebungErstellen(["plan.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { session } = await sessionMitL2(u, cookie);
    const erster = sessionSchema.parse(
      await (await u.anfrage(`/api/sessions/${session.id}/plan`, { cookie, methode: "POST" })).json(),
    );

    const zweiter = await u.anfrage(`/api/sessions/${session.id}/plan`, { cookie, methode: "POST" });

    expect(zweiter.status).toBe(200);
    expect(sessionSchema.parse(await zweiter.json()).plan).toEqual(erster.plan);
    expect(u.api.anfragen).toHaveLength(1);
  });

  test("ohne Thema schneidet Turny den Schwerpunkt in Schritte ohne Lernziele", async () => {
    u = await umgebungErstellen(["plan-ohne-thema.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = sessionSchema.parse(
      await (await starten(u, cookie, { themaId: null, schwerpunkt: "wie ein EKG entsteht" })).json(),
    );

    const antwort = await u.anfrage(`/api/sessions/${id}/plan`, { cookie, methode: "POST" });

    expect(antwort.status).toBe(201);
    expect(sessionSchema.parse(await antwort.json()).plan).toEqual([
      { nr: 1, name: "Die Erregungsleitung", status: "laeuft", voraussetzungen: [], gruppe: null, lernziele: [] },
      { nr: 2, name: "Wellen und Zacken", status: "offen", voraussetzungen: [1], gruppe: null, lernziele: [] },
    ]);
    expect(JSON.stringify(u.api.anfragen[0])).toContain("Schwerpunkt: wie ein EKG entsteht");
  });

  // Ticket 218: Der Plan der Themenseite ist ein gemeinsamer Plan. Was die Person dort setzt, gilt für neue Sessions.
  test("die Reihenfolge, die die Person im Plan der Themenseite setzt, gilt in der nächsten Session", async () => {
    u = await umgebungErstellen(["plan.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { themaId, l1, l2, l3, session } = await sessionMitL2(u, cookie, true);
    const [a, b, c] = [l1?.id ?? "", l2?.id ?? "", l3?.id ?? ""];
    // Lena will L2 zuerst und L1 danach, ohne Pfeile.
    await u.anfrage(`/api/themen/${themaId}/lernzielplan`, {
      methode: "PUT",
      cookie,
      body: { schritte: { [b]: 1, [a]: 2, [c]: null }, pfeile: [] },
    });

    const antwort = await u.anfrage(`/api/sessions/${session.id}/plan`, { cookie, methode: "POST" });

    // Turny schlägt L1, dann die neue Grundlage, dann L2 vor. Die neue Grundlage bleibt vor L2, das auf ihr aufbaut.
    const { plan } = sessionSchema.parse(await antwort.json());
    expect(plan?.map((s) => [s.nr, s.name, s.status, s.voraussetzungen])).toEqual([
      [1, "Vorlast und Nachlast", "laeuft", []],
      [2, "Wie ACE-Hemmer wirken", "offen", [1]],
      [3, "Der Kreislauf", "offen", []],
    ]);
    expect(JSON.stringify(u.api.anfragen[0])).toContain("Grundlagen, die noch nicht sitzen:\\n(keine)");
  });

  test("ein Pfeil, den die Person im Plan der Themenseite setzt, bringt die Grundlage in die nächste Session", async () => {
    const mitL3 = { datei: "plan.sse", ersetzen: { von: String.raw`\"lernziele\":[\"L1\"]`, durch: String.raw`\"lernziele\":[\"L3\"]` } };
    u = await umgebungErstellen([mitL3]);
    const cookie = await personAnmelden(u, "lena");
    const { themaId, l1, l2, l3, session } = await sessionMitL2(u, cookie);
    const [a, b, c] = [l1?.id ?? "", l2?.id ?? "", l3?.id ?? ""];
    // Lena ersetzt den Pfeil von L1 nach L2 durch einen von L3 nach L2.
    await u.anfrage(`/api/themen/${themaId}/lernzielplan`, {
      methode: "PUT",
      cookie,
      body: { schritte: { [a]: 1, [c]: 2, [b]: 3 }, pfeile: [{ von: c, nach: b }] },
    });

    const antwort = await u.anfrage(`/api/sessions/${session.id}/plan`, { cookie, methode: "POST" });

    expect(antwort.status).toBe(201);
    expect(JSON.stringify(u.api.anfragen[0])).toContain("Grundlagen, die noch nicht sitzen:\\nL3 (apply, Stand open):");
    expect(u.api.anfragen).toHaveLength(1);
  });

  test("eine neue Grundlage von Turny steht im Plan der Themenseite vor ihrem Lernziel, auch im Plan der Person", async () => {
    u = await umgebungErstellen(["plan.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { themaId, l1, l2, l3, session } = await sessionMitL2(u, cookie);
    const [a, b, c] = [l1?.id ?? "", l2?.id ?? "", l3?.id ?? ""];
    const pfeile = [{ von: a, nach: b }, { von: b, nach: c }];
    // Lena zieht L3 vor L2.
    await u.anfrage(`/api/themen/${themaId}/lernzielplan`, { methode: "PUT", cookie, body: { schritte: { [a]: 1, [c]: 2, [b]: 3 }, pfeile } });

    await u.anfrage(`/api/sessions/${session.id}/plan`, { cookie, methode: "POST" });

    const lernziele = lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json());
    const l4 = lernziele.find((l) => l.kurznummer === "L4")?.id ?? "";
    const pfad = `/api/themen/${themaId}/lernzielplan`;
    // Ticket 298: Turnys Schritte werden die Lernzielgruppen der Lernziele, die noch keine haben. L3 plant Turny nicht ein.
    const id: unknown = expect.any(String);
    const gruppen = [
      { id, name: "Der Kreislauf", lernziele: [a] },
      { id, name: "Vorlast und Nachlast", lernziele: [l4] },
      { id, name: "Wie ACE-Hemmer wirken", lernziele: [b] },
    ];
    expect(await (await u.anfrage(pfad, { cookie })).json()).toEqual({
      schritte: { [a]: 1, [c]: 2, [l4]: 3, [b]: 4 },
      pfeile: [...pfeile, { von: l4, nach: b }],
      gruppen,
      wieVorschlag: false,
    });
    // "Vorschlag von Turny" gibt Turnys letzten Vorschlag: mit der neuen Grundlage, ohne Lenas Reihenfolge.
    expect(await (await u.anfrage(pfad, { methode: "DELETE", cookie })).json()).toEqual({
      schritte: { [a]: 1, [l4]: 2, [b]: 3, [c]: 4 },
      pfeile: [...pfeile, { von: l4, nach: b }],
      gruppen,
      wieVorschlag: true,
    });
  });

  // Ticket 299: Die Session übernimmt Lernzielgruppen, Pfad und Pfeile des Themas. Eine Gruppe, die der Pfad teilt, kommt
  // in zwei Stücken mit demselben Namen und derselben Gruppe.
  test("die Session übernimmt Lernzielgruppen und Pfad des Themas, eine geteilte Gruppe kommt in Stücken", async () => {
    const mitL3 = { datei: "plan.sse", ersetzen: { von: String.raw`\"lernziele\":[\"L2\"]`, durch: String.raw`\"lernziele\":[\"L2\",\"L3\"]` } };
    u = await umgebungErstellen([mitL3]);
    const cookie = await personAnmelden(u, "lena");
    const themaId = await themaAnlegen(u, cookie, "Herzinsuffizienz");
    const [l1, l2, l3] = await lernzieleAnlegen(u, cookie, themaId);
    const [a, b, c] = [l1?.id ?? "", l2?.id ?? "", l3?.id ?? ""];
    const [herz, therapie] = [crypto.randomUUID(), crypto.randomUUID()];
    // Lena legt L1 und L2 in eine Gruppe und zieht L3 dazwischen.
    await u.anfrage(`/api/themen/${themaId}/lernzielplan`, {
      methode: "PUT",
      cookie,
      body: {
        schritte: { [a]: 1, [c]: 2, [b]: 3 },
        pfeile: [{ von: a, nach: b }],
        gruppen: [
          { id: herz, name: "Herz und Hemmer", lernziele: [a, b] },
          { id: therapie, name: "Therapie", lernziele: [c] },
        ],
      },
    });
    const { id } = sessionSchema.parse(await (await starten(u, cookie, { themaId, lernzielIds: [b, c] })).json());

    const antwort = await u.anfrage(`/api/sessions/${id}/plan`, { cookie, methode: "POST" });

    expect(antwort.status).toBe(201);
    const { plan } = sessionSchema.parse(await antwort.json());
    // Turnys neue Grundlage L4 steht vor L2 in Turnys Gruppe "Vorlast und Nachlast". Die Voraussetzungen folgen den Pfeilen.
    expect(plan?.map((s) => [s.nr, s.name, s.lernziele.map((l) => l.kurznummer), s.voraussetzungen])).toEqual([
      [1, "Herz und Hemmer", ["L1"], []],
      [2, "Therapie", ["L3"], []],
      [3, "Vorlast und Nachlast", ["L4"], []],
      [4, "Herz und Hemmer", ["L2"], [1, 3]],
    ]);
    expect(plan?.map((s) => s.gruppe)).toEqual([herz, therapie, expect.any(String), herz]);
  });

  test("für die Session einer anderen Person plant niemand", async () => {
    u = await umgebungErstellen(["plan.sse"]);
    const lena = await personAnmelden(u, "lena");
    const max = await personAnmelden(u, "max");
    const { session } = await sessionMitL2(u, lena);

    const antwort = await u.anfrage(`/api/sessions/${session.id}/plan`, { cookie: max, methode: "POST" });

    expect(antwort.status).toBe(404);
    expect(u.api.anfragen).toHaveLength(0);
  });
});
