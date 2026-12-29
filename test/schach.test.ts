import { Chess } from "chess.js";
import { afterEach, describe, expect, test } from "vitest";
import { botZug } from "../src/server/schach-bot";
import {
  amZug,
  aufgeben,
  brauchtKarte,
  freierZug,
  karteBewerten,
  karteStellen,
  KARTENPAUSE_MS,
  partieBeginnen,
  restMs,
  zeitAbrechnen,
  zuegeVon,
  zugWaehlen,
} from "../src/shared/schach";
import { PARTIEWAHL_STANDARD, type Partie, type Partiewahl, type Schachzug } from "../src/shared/schach-formen";
import { schachAntwortSchema, type Schachstand } from "../src/shared/schemas";
import { personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 626: Schach gegen den Bot (03-lernablauf.md, "Schach"). Die Nummern der Regeln stehen dort.

const KARTEN = ["a", "b", "c", "d", "e"];
const E4: Schachzug = { von: "e2", nach: "e4" };
const partie = (wahl: Partial<Partiewahl> = {}, fen?: string): Partie => {
  const p = partieBeginnen({ ...PARTIEWAHL_STANDARD, ...wahl }, 0);
  return fen ? { ...p, fen } : p;
};
function waehlen(p: Partie, zug: Schachzug, jetzt = 0): Partie {
  const q = zugWaehlen(p, zug, jetzt);
  if (!q) throw new Error("Zug nicht erlaubt");
  return q;
}
/** Beantwortet Karten mit "falsch", so oft wie verlangt. */
function falsch(p: Partie, mal: number): Partie {
  let q = p;
  for (let i = 0; i < mal; i += 1) q = karteBewerten(karteStellen(q, KARTEN, 0), "falsch", 0);
  return q;
}

describe("Regeln der Partie", () => {
  test("ein Zug wartet auf eine Karte und lässt sich nicht mehr ändern", () => {
    const p = waehlen(partie(), E4);
    expect(brauchtKarte(p)).toBe(true);
    expect(amZug(p)).toBe("w");
    expect(zugWaehlen(p, { von: "d2", nach: "d4" }, 0)).toBeNull();
    expect(zugWaehlen(partie(), { von: "e2", nach: "e5" }, 0)).toBeNull();
  });

  test.each(["richtig", "teilweise"] as const)("%s führt den Zug aus", (ergebnis) => {
    const p = karteBewerten(karteStellen(waehlen(partie(), E4), KARTEN, 0), ergebnis, 0);
    expect(amZug(p)).toBe("b");
    expect(p.letzterZug).toEqual(E4);
  });

  test("nach vier falschen Karten ist die andere Seite am Zug", () => {
    const drei = falsch(waehlen(partie(), E4), 3);
    expect(amZug(drei)).toBe("w");
    expect(brauchtKarte(drei)).toBe(true);
    const vier = falsch(drei, 1);
    expect(vier).toMatchObject({ ausgesetzt: "w", vorgemerkt: null, falsche: 0, letzterZug: null });
    expect(vier.fen).toBe("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 1 1");
  });

  test("im Schach kommen Karten, bis eine nicht falsch ist", () => {
    const p = falsch(waehlen(partie({}, "4r1k1/8/8/8/8/8/8/4K3 w - - 0 1"), { von: "e1", nach: "d1" }), 9);
    expect(amZug(p)).toBe("w");
    expect(amZug(karteBewerten(karteStellen(p, KARTEN, 0), "richtig", 0))).toBe("b");
  });

  test("eine Karte schaltet so viele Züge frei wie eingestellt", () => {
    let p = karteBewerten(karteStellen(waehlen(partie({ zuegeProKarte: 2 }), E4), KARTEN, 0), "richtig", 0);
    p = freierZug(p, { von: "e7", nach: "e5" }, 0);
    p = waehlen(p, { von: "d2", nach: "d4" });
    expect(amZug(p)).toBe("b");
    p = waehlen(freierZug(p, { von: "a7", nach: "a6" }, 0), { von: "a2", nach: "a3" });
    expect(brauchtKarte(p)).toBe(true);
  });

  test("jede Karte kommt einmal, danach die am längsten zurückliegende als Wiederholung", () => {
    let p = waehlen(partie({ falscheBisWechsel: 6 }), E4);
    const gestellt: unknown[] = [];
    for (let i = 0; i < 4; i += 1) {
      p = karteStellen(p, ["a", "b", "c"], 0);
      gestellt.push(p.karte);
      p = karteBewerten(p, "falsch", 0);
    }
    expect(gestellt).toEqual([
      { id: "a", wiederholt: false },
      { id: "b", wiederholt: false },
      { id: "c", wiederholt: false },
      { id: "a", wiederholt: true },
    ]);
  });

  test("ohne Karten wird der Zug ausgeführt", () => {
    expect(amZug(karteStellen(waehlen(partie(), E4), [], 0))).toBe("b");
  });

  test("Matt, Patt, dreifache Wiederholung und Aufgabe beenden die Partie", () => {
    const zug = (fen: string, z: Schachzug) => freierZug(partie({}, fen), z, 0).ende;
    expect(zug("6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1", { von: "a1", nach: "a8" })).toEqual({ art: "matt", sieger: "w" });
    expect(zug("7k/8/5K2/8/8/8/8/6Q1 w - - 0 1", { von: "g1", nach: "g6" })).toEqual({ art: "patt", sieger: null });
    let p = partie();
    for (const [von, nach] of [["g1", "f3"], ["g8", "f6"], ["f3", "g1"], ["f6", "g8"], ["g1", "f3"], ["g8", "f6"], ["f3", "g1"], ["f6", "g8"]] as const) {
      expect(p.ende).toBeNull();
      p = freierZug(p, { von, nach }, 0);
    }
    expect(p.ende).toEqual({ art: "remis", sieger: null });
    expect(aufgeben(partie(), "w").ende).toEqual({ art: "aufgabe", sieger: "b" });
  });

  test("eine Umwandlung verlangt die Figur", () => {
    const p = partie({}, "7k/P7/8/8/8/8/8/K7 w - - 0 1");
    expect(zuegeVon(p.fen, "a7").map((z) => z.umwandlung).sort()).toEqual(["b", "n", "q", "r"]);
    expect(zugWaehlen(p, { von: "a7", nach: "a8" }, 0)).toBeNull();
    expect(freierZug(p, { von: "a7", nach: "a8", umwandlung: "n" }, 0).fen).toMatch(/^N6k/);
  });
});

describe("Schachuhr", () => {
  test("läuft beim Nachdenken und steht bei jeder Karte höchstens 60 Sekunden", () => {
    let p = waehlen(partie({ uhrMinuten: 3 }), E4, 20_000);
    p = karteStellen(p, KARTEN, 20_000);
    expect(restMs(p, "w", 20_000 + KARTENPAUSE_MS)).toBe(160_000);
    expect(restMs(p, "w", 30_000 + KARTENPAUSE_MS)).toBe(150_000);
    p = karteStellen(karteBewerten(p, "falsch", 30_000 + KARTENPAUSE_MS), KARTEN, 90_000);
    expect(restMs(p, "w", 90_000 + KARTENPAUSE_MS)).toBe(150_000);
  });

  test("steht, bis der Zug des Bots zu sehen ist", () => {
    const p = freierZug(partie({ uhrMinuten: 3 }, "7k/8/8/8/8/8/8/K6r b - - 0 1"), { von: "h1", nach: "h2" }, 2_000);
    expect(restMs(p, "w", 1_000)).toBe(180_000);
    expect(restMs(p, "w", 5_000)).toBe(177_000);
  });

  test("ist die Zeit um, gewinnt die andere Seite, mit dem König allein ist es remis", () => {
    expect(zeitAbrechnen(partie({ uhrMinuten: 3 }), 179_000).ende).toBeNull();
    expect(zugWaehlen(partie({ uhrMinuten: 3 }), E4, 180_000)?.ende).toEqual({ art: "zeit", sieger: "b" });
    expect(zeitAbrechnen(partie({ uhrMinuten: 3 }, "7k/P7/8/8/8/8/8/K7 w - - 0 1"), 180_000).ende).toEqual({ art: "zeit", sieger: null });
  });
});

describe("Bot", () => {
  test("mittel und schwer setzen matt und nehmen eine ungedeckte Dame", () => {
    for (const staerke of ["mittel", "schwer"] as const) {
      expect(botZug("r5k1/8/8/8/8/8/5PPP/6K1 b - - 0 1", staerke, () => 0.5)).toEqual({ von: "a8", nach: "a1" });
      expect(botZug("3r2k1/5ppp/8/8/3Q4/8/5PPP/6K1 b - - 0 1", staerke, () => 0.5)).toEqual({ von: "d8", nach: "d4" });
    }
  });

  test("mittel schlägt leicht", () => {
    let samen = 7;
    const zufall = () => (samen = (samen * 16_807) % 2_147_483_647) / 2_147_483_647;
    const c = new Chess();
    while (!c.isGameOver()) {
      const z = botZug(c.fen(), c.turn() === "w" ? "mittel" : "leicht", zufall);
      c.move({ from: z.von, to: z.nach, ...(z.umwandlung ? { promotion: z.umwandlung } : {}) });
    }
    expect(c.isCheckmate() && c.turn() === "b").toBe(true);
  });
});

describe("Partie über den Server", () => {
  let u: Umgebung | null = null;
  afterEach(async () => {
    await u?.schliessen();
    u = null;
  });

  async function vorbereiten(karten: number) {
    u = await umgebungErstellen([]);
    const umgebung = u;
    const cookie = await personAnmelden(umgebung, "lena");
    const { id } = (await (await umgebung.anfrage("/api/themen", { cookie, body: { name: "Niere", zweck: "beides" } })).json()) as { id: string };
    for (let i = 1; i <= karten; i += 1) {
      await umgebung.alsVerwaltung(
        `WITH l AS (INSERT INTO lernziel (person_id, thema_id, nr, wortlaut, denkstufe)
           SELECT person_id, id, ${String(i)}, 'Ziel ${String(i)}', 'understand' FROM thema WHERE id = '${id}' RETURNING id, person_id)
         INSERT INTO karteikarte (person_id, lernziel_id, frage, antwort, faellig, fsrs)
         SELECT person_id, id, 'Frage ${String(i)}', 'Antwort', now() + interval '${String(i - 2)} days',
           '{"stability":1,"difficulty":5,"scheduled_days":1,"learning_steps":0,"reps":1,"lapses":0,"state":2,"last_review":null}' FROM l`,
      );
    }
    const schach = async (weg: string, body?: unknown): Promise<Schachstand> => {
      const antwort = await umgebung.anfrage(`/api/schach${weg}`, { cookie, ...(body === undefined ? {} : { body }) });
      expect(antwort.status).toBe(200);
      const { stand } = schachAntwortSchema.parse(await antwort.json());
      if (!stand) throw new Error("Keine Partie");
      return stand;
    };
    return { umgebung, cookie, themaId: id, schach };
  }
  const WAHL: Partiewahl = { ...PARTIEWAHL_STANDARD, staerke: "leicht" };
  const falschAntwort = { ergebnis: "falsch", sicherheit: null, antwort: "" };

  test("Karte, Zug und Antwort des Bots, die Partie übersteht ein Neuladen", async () => {
    const { schach } = await vorbereiten(3);
    await schach("", WAHL);
    const offen = await schach("/zug", E4);
    expect(offen.karte).toMatchObject({ nr: 1, wiederholt: false, inhalt: { frage: "Frage 1" } });
    expect(await schach("")).toEqual(offen);
    const danach = await schach("/karte", { nr: 1, ergebnis: "richtig", sicherheit: 90, antwort: "x" });
    expect(danach.karte).toBeNull();
    // Weiss ist wieder am Zug, der Bot hat gezogen.
    expect(danach.fen).toMatch(/ w .* 2$/);
    expect(danach.botDenktMs).toBeGreaterThan(900);
    expect(danach.botDenktMs).toBeLessThanOrEqual(3000);
  });

  test("nur die erste Antwort zu einer Karte zählt für das Lernen, eine doppelte Sendung gar nicht", async () => {
    const { umgebung, cookie, schach } = await vorbereiten(1);
    const xp = async () => ((await (await umgebung.anfrage("/api/profil", { cookie })).json()) as { xpGesamt: number }).xpGesamt;
    await schach("", WAHL);
    await schach("/zug", E4);
    const zweite = await schach("/karte", { nr: 1, ...falschAntwort });
    expect(zweite).toMatchObject({ falsche: 1, karte: { nr: 2, wiederholt: true } });
    const nachErster = await xp();
    expect(nachErster).toBeGreaterThan(0);
    expect(await schach("/karte", { nr: 1, ...falschAntwort })).toMatchObject({ falsche: 1, karte: { nr: 2 } });
    const danach = await schach("/karte", { nr: 2, ergebnis: "richtig", sicherheit: 90, antwort: "" });
    expect(danach.karte).toBeNull();
    expect(await xp()).toBe(nachErster);
  });

  test("nach vier falschen Karten zieht der Bot, Aufgeben beendet die Partie", async () => {
    const { schach } = await vorbereiten(5);
    await schach("", WAHL);
    await schach("/zug", E4);
    for (const nr of [1, 2, 3]) await schach("/karte", { nr, ...falschAntwort });
    const danach = await schach("/karte", { nr: 4, ...falschAntwort });
    expect(danach).toMatchObject({ ausgesetzt: true, karte: null, vorgemerkt: null });
    expect(danach.fen).toMatch(/PPPPPPPP\/RNBQKBNR w /);
    expect((await schach("/aufgeben", {})).ende).toEqual({ art: "aufgabe", sieger: "b" });
  });

  test("ohne Karten beginnt keine Partie, eine fremde Partie bleibt unsichtbar", async () => {
    const { umgebung, cookie, themaId, schach } = await vorbereiten(1);
    const leer = (await (await umgebung.anfrage("/api/themen", { cookie, body: { name: "Herz", zweck: "beides" } })).json()) as { id: string };
    expect((await umgebung.anfrage("/api/schach", { cookie, body: { ...WAHL, themaId: leer.id } })).status).toBe(409);
    await schach("", { ...WAHL, themaId });
    const andere = await personAnmelden(umgebung, "mia");
    expect(await (await umgebung.anfrage("/api/schach", { cookie: andere })).json()).toEqual({ stand: null });
  });
});
