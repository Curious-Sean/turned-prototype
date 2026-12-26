import { afterEach, describe, expect, test } from "vitest";
import { inhaltEintragSchema, lernzielSchema, lernzielVorschlagListeSchema, sessionPfeileSchema, sessionSchema } from "../src/shared/schemas";
import { hochladen, personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 294, ADR 0011: "Neue Session" mit Thema "Keine" startet mit eigenen und vorgeschlagenen Lernzielen. Sie gehören
// der Session.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

const KLAPPEN = { wortlaut: "Klappenfehler einteilen", denkstufe: "understand", erkennbarAn: "", grundlagen: [] };
const STENOSE = { wortlaut: "eine Aortenstenose erkennen", denkstufe: "apply", erkennbarAn: "", grundlagen: [0] };

describe("Neue Session ohne Thema mit Lernzielen", () => {
  test("die neuen Lernziele gehören nach dem Start der Session und sind ihre Ziele", async () => {
    u = await umgebungErstellen();
    const lena = await personAnmelden(u, "lena");
    const antwort = await u.anfrage("/api/sessions", {
      cookie: lena,
      body: { themaId: null, schwerpunkt: "", neueLernziele: [KLAPPEN, STENOSE] },
    });
    expect(antwort.status).toBe(201);
    const session = sessionSchema.parse(await antwort.json());
    expect(session).toMatchObject({ themaId: null, name: "Klappenfehler einteilen" });

    const inhalte = await u.anfrage("/api/inhalte/lernziele", { cookie: lena });
    const lernziele = inhaltEintragSchema.array().parse(await inhalte.json());
    expect(lernziele).toMatchObject([
      { titel: "Klappenfehler einteilen", themaId: null, sessionId: session.id, lernziel: { kurznummer: "L1" } },
      { titel: "eine Aortenstenose erkennen", themaId: null, sessionId: session.id, lernziel: { kurznummer: "L2" } },
    ]);
    expect([...session.lernzielIds].sort()).toEqual(lernziele.map((l) => l.id).sort());
  });

  test("die Grundlagen aus Turnys Vorschlag stehen nach dem Start als Pfeile im Plan der Session (Ticket 401)", async () => {
    const umgebung = await umgebungErstellen();
    u = umgebung;
    const lena = await personAnmelden(u, "lena");
    const antwort = await u.anfrage("/api/sessions", { cookie: lena, body: { themaId: null, neueLernziele: [KLAPPEN, STENOSE] } });
    const session = sessionSchema.parse(await antwort.json());

    const plan = sessionPfeileSchema.parse(await (await u.anfrage(`/api/sessions/${session.id}/lernzielplan`, { cookie: lena })).json());
    const id = (kurz: string) => plan.ziele.find((l) => l.kurznummer === kurz)?.id;
    expect(plan.pfeile).toEqual([{ von: id("L1"), nach: id("L2") }]);
  });

  test("Priorität, Aufgabe und Woran erkennbar aus dem Dialog gelten nach dem Start (Ticket 326)", async () => {
    const umgebung = await umgebungErstellen();
    u = umgebung;
    const lena = await personAnmelden(u, "lena");
    const ziel = { ...KLAPPEN, erkennbarAn: "Du ordnest einen Befund ein.", prioritaet: "hoch", aufgabe: true };
    const antwort = await u.anfrage("/api/sessions", { cookie: lena, body: { themaId: null, neueLernziele: [ziel, STENOSE] } });
    expect(antwort.status).toBe(201);
    const [l1, l2] = sessionSchema.parse(await antwort.json()).lernzielIds;

    // Die Antwort auf einen Haken ohne Wirkung zeigt das Lernziel, wie es gespeichert ist.
    const lesen = async (id: string | undefined) =>
      lernzielSchema.parse(await (await umgebung.anfrage(`/api/lernziele/${id ?? ""}`, { cookie: lena, methode: "PATCH", body: { selbst: false } })).json());
    const gespeichert = [await lesen(l1), await lesen(l2)].sort((a, b) => a.kurznummer.localeCompare(b.kurznummer));
    expect(gespeichert).toMatchObject([
      { erkennbarAn: "Du ordnest einen Befund ein.", prioritaet: "hoch", aufgabe: true },
      { prioritaet: "normal", aufgabe: false },
    ]);
  });

  test("Turny schlägt aus dem gewählten Material ohne Thema Lernziele vor", async () => {
    u = await umgebungErstellen(["lernziele-vorschlag.sse"]);
    const lena = await personAnmelden(u, "lena");
    const skript = { name: "skript.txt", daten: "Herzinsuffizienz hat viele Ursachen. ACE-Hemmer senken die Nachlast." };
    const { id } = (await (await hochladen(u, lena, null, skript)).json()) as { id: string };

    const antwort = await u.anfrage("/api/lernziele/vorschlag", {
      cookie: lena,
      body: { dokumentIds: [id], schwerpunkt: "Herzinsuffizienz behandeln" },
    });

    expect(antwort.status).toBe(200);
    expect(lernzielVorschlagListeSchema.parse(await antwort.json()).map((v) => v.wortlaut)).toEqual([
      "die Ursachen der Herzinsuffizienz nennen",
      "erklären, warum ACE-Hemmer bei Herzinsuffizienz helfen",
      "für einen Fall die passende Therapie wählen",
    ]);
    const anfrage = JSON.stringify(u.api.anfragen[0]);
    expect(anfrage).toContain(JSON.stringify(`Dokument D1: skript.txt\n\n[S. 1]\n${skript.daten}`).slice(1, -1));
    expect(anfrage).toContain("Schwerpunkt der Session: Herzinsuffizienz behandeln");
    // Ein Dokument, das sie nicht wählen darf, gibt es für sie nicht.
    const fremd = await u.anfrage("/api/lernziele/vorschlag", {
      cookie: await personAnmelden(u, "mara"),
      body: { dokumentIds: [id], schwerpunkt: "" },
    });
    expect(fremd.status).toBe(404);
  });
});
