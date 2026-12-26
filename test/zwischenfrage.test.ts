import { afterEach, describe, expect, test } from "vitest";
import { gespraechSchema, karteikarteListeSchema, lernzielListeSchema, sessionSchema, type SchrittEingabe } from "../src/shared/schemas";
import type { Aufnahme } from "../scripts/aufnahme";
import { alleEreignisse, hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Tickets 26 und 140: die Zwischenfrage, siehe 03-lernablauf.md, "Zwischenfrage". Der Code wählt sie aus der Datenbank, ohne
// Modell. Die Antwort bewertet die Person selbst im Seitenzweig, ohne Modell (Ticket 156), das Hauptgespräch sieht nichts davon.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

const SKRIPT = { name: "skript.txt", daten: "ACE-Hemmer senken die Nachlast." };
const FOLIEN = { name: "folien.md", daten: "Gegen einen tieferen Druck pumpt das Herz mit weniger Kraft." };

/** Lena startet eine Session zu L1 mit zwei Dokumenten, Turny plant sie mit plan.sse. Wie in schritt.test.ts. */
async function sessionMitPlan(umgebung: Umgebung, cookie: string) {
  const themaId = await themaAnlegen(umgebung, cookie, "Herzinsuffizienz");
  const dokumentIds: string[] = [];
  for (const datei of [SKRIPT, FOLIEN]) {
    dokumentIds.push(((await (await hochladen(umgebung, cookie, themaId, datei)).json()) as { id: string }).id);
  }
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
    body: { themaId, dokumentIds, lernzielIds: lernziele.map((l) => l.id) },
  });
  const { id } = sessionSchema.parse(await gestartet.json());
  await umgebung.anfrage(`/api/sessions/${id}/plan`, { cookie, methode: "POST" });
  return { id, themaId };
}

async function antworten(umgebung: Umgebung, cookie: string, id: string, eingabe: SchrittEingabe) {
  const antwort = await umgebung.anfrage(`/api/sessions/${id}/turny`, { cookie, body: eingabe });
  expect(antwort.status).toBe(200);
  return alleEreignisse(antwort);
}

/** Bis zur Lernzielfrage: weiss nicht, Vermutung, Erklärung, Wiedergabe. `danach` folgt in der Wiedergabe. */
async function bisZurFrage(danach: (string | Aufnahme)[]) {
  const umgebung = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse", "schritt-erklaerung.sse", "schritt-frage.sse", ...danach]);
  const cookie = await personAnmelden(umgebung, "lena");
  const { id, themaId } = await sessionMitPlan(umgebung, cookie);
  await antworten(umgebung, cookie, id, { text: "Weiss nicht", sicherheit: null });
  await antworten(umgebung, cookie, id, { text: "Weil es weniger drücken muss?", sicherheit: 30 });
  await antworten(umgebung, cookie, id, { text: "Das Herz pumpt gegen weniger Druck.", sicherheit: 70 });
  return { umgebung, cookie, id, themaId };
}

async function energieBeantworten(umgebung: Umgebung, cookie: string, id: string) {
  expect((await umgebung.anfrage(`/api/sessions/${id}/befinden`, { cookie, body: { energie: 3 } })).status).toBe(204);
}

async function zwischenfrage(umgebung: Umgebung, cookie: string, id: string) {
  const antwort = await umgebung.anfrage(`/api/sessions/${id}/zwischenfrage`, { cookie });
  return antwort.status === 204 ? null : ((await antwort.json()) as unknown);
}

describe("Auswahl der Zwischenfrage", () => {
  test("zuerst die Energiefrage, bis die Person sie in dieser Session beantwortet hat", async () => {
    u = await umgebungErstellen(["plan.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);

    expect(await zwischenfrage(u, cookie, id)).toEqual({ art: "energie" });
    expect(await zwischenfrage(u, cookie, id)).toEqual({ art: "energie" });

    const befinden = await u.anfrage(`/api/sessions/${id}/befinden`, { cookie, body: { energie: 3, zeit: 30 } });
    expect(befinden.status).toBe(204);
    // Ohne falsch beantwortete Frage und ohne fällige Karte gibt es nichts mehr anzubieten.
    expect(await zwischenfrage(u, cookie, id)).toBeNull();
  });

  test("die Antwort auf die Energiefrage geht Turny als Hintergrundzeile in <messwerte> mit", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-vermutung.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await u.anfrage(`/api/sessions/${id}/befinden`, { cookie, body: { energie: 2, zeit: 15 } });

    await antworten(u, cookie, id, { text: "Weiss nicht", sicherheit: null });
    expect(JSON.stringify(u.api.anfragen[1])).toContain("Sicherheit: weiss nicht\\nBefinden: Energie 2 von 5, Zeit 15 Minuten");
  });

  test("eine früher falsch beantwortete Frage kommt nicht als Zwischenfrage (Ticket 140)", async () => {
    const { umgebung, cookie, id } = await bisZurFrage([
      "bewertung-falsch.sse",
      "schritt-schleife-widerspruch.sse",
      "bewertung-richtig.sse",
      "schritt-nach-frage.sse",
    ]);
    u = umgebung;
    await energieBeantworten(u, cookie, id);
    await antworten(u, cookie, id, { text: "ACE-Hemmer erhöhen die Nachlast.", sicherheit: 70 });
    await antworten(u, cookie, id, { text: "Sie senken die Nachlast, das Herz pumpt mit weniger Kraft.", sicherheit: 90 });

    // Die Lernzielfrage endete falsch, ohne fällige Karteikarte gibt es nichts anzubieten.
    expect(await zwischenfrage(u, cookie, id)).toBeNull();
  });
});

describe("Antwort im Seitenzweig", () => {
  test("nimmt keine Wiederholung einer Lernzielfrage an (Ticket 140), nur Karteikarten und Abfragen der Session (Ticket 86)", async () => {
    u = await umgebungErstellen(["plan.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    const antwort = await u.anfrage(`/api/sessions/${id}/zwischenfrage/antwort`, {
      cookie,
      body: { versuchId: "00000000-0000-4000-8000-0000000000aa", text: "Sie senken die Nachlast.", sicherheit: 50 },
    });
    expect(antwort.status).toBe(404);
  });
});

/** Lena schreibt Karten zu beiden Lernzielen ihrer Session. */
async function kartenZurSession(umgebung: Umgebung, cookie: string, themaId: string) {
  const lernziele = lernzielListeSchema.parse(await (await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json());
  const karten = karteikarteListeSchema.parse(
    await (await umgebung.anfrage(`/api/themen/${themaId}/karten`, { cookie, body: { lernzielIds: lernziele.map((l) => l.id) } })).json(),
  );
  return { lernziele, karten };
}

async function stand(umgebung: Umgebung, cookie: string, themaId: string, lernzielId: string) {
  const lernziele = lernzielListeSchema.parse(await (await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json());
  return lernziele.find((l) => l.id === lernzielId)?.stand;
}

describe("Fällige Karteikarte (Ticket 156)", () => {
  test("ohne Modell: nach dem Senden die Rückseite, die Selbstbewertung setzt Stand und nächste Fälligkeit, ein zweites Mal gibt es nicht", async () => {
    u = await umgebungErstellen(["plan.sse", "karteikarten-schreiben.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id, themaId } = await sessionMitPlan(u, cookie);
    const { karten } = await kartenZurSession(u, cookie, themaId);
    const [l1, l2] = karten;
    if (!l1 || !l2) throw new Error("Zwei Karten erwartet");
    await u.anfrage(`/api/karten/${l2.id}`, { cookie, methode: "PATCH", body: { booster: true } });
    await energieBeantworten(u, cookie, id);

    expect(await zwischenfrage(u, cookie, id)).toEqual({ art: "karteikarte", karteId: l2.id, frage: l2.frage });

    const antwort = await u.anfrage(`/api/sessions/${id}/zwischenfrage/antwort`, {
      cookie,
      body: { karteId: l2.id, text: "Er senkt die Nachlast.", sicherheit: 90 },
    });
    const { versuchId, punkte } = (await antwort.json()) as { versuchId: string; punkte: string[] };
    expect(punkte).toEqual([l2.antwort]);

    const bewertet = await u.anfrage(`/api/sessions/${id}/zwischenfrage/bewertung`, { cookie, body: { versuchId, ergebnis: "richtig" } });
    expect(await bewertet.json()).toEqual({ ergebnis: "richtig", wackelig: false });
    expect(await stand(u, cookie, themaId, l2.lernzielId)).toBe("unaided");
    const danach = karteikarteListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/karten`, { cookie })).json());
    expect(Date.parse(danach.find((k) => k.id === l2.id)?.faellig ?? "")).toBeGreaterThan(Date.now());
    expect(await zwischenfrage(u, cookie, id)).toEqual({ art: "karteikarte", karteId: l1.id, frage: l1.frage });

    const nochmal = await u.anfrage(`/api/sessions/${id}/zwischenfrage/bewertung`, { cookie, body: { versuchId, ergebnis: "falsch" } });
    expect(nochmal.status).toBe(409);
    // Ticket 222: Die beantwortete Zwischenfrage steht nach dem Neuladen im Nebenfenster, mit Frage, Antwort und Ergebnis.
    const g = gespraechSchema.parse(await (await u.anfrage(`/api/sessions/${id}/gespraech`, { cookie })).json());
    expect(g.zwischenfragen?.map(({ frage, antwort, ergebnis }) => ({ frage, antwort, ergebnis }))).toEqual([
      { frage: l2.frage, antwort: "Er senkt die Nachlast.", ergebnis: "richtig" },
    ]);
    // Plan und Karten, keine Bewertung durch ein Modell.
    expect(u.api.anfragen).toHaveLength(2);
  });

  test("die Sicherheit geht mit dem Versuch in die Grafik, richtig bis 70 % ist wackelig, teilweise heisst mit Hinweis", async () => {
    u = await umgebungErstellen(["plan.sse", "karteikarten-schreiben.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id, themaId } = await sessionMitPlan(u, cookie);
    const { karten } = await kartenZurSession(u, cookie, themaId);
    const [l1, l2] = karten;
    if (!l1 || !l2) throw new Error("Zwei Karten erwartet");
    const umgebung = u;
    const beantworten = async (karteId: string, sicherheit: number, ergebnis: string) => {
      const antwort = await umgebung.anfrage(`/api/sessions/${id}/zwischenfrage/antwort`, { cookie, body: { karteId, text: "Nachlast", sicherheit } });
      const { versuchId } = (await antwort.json()) as { versuchId: string };
      return (await (await umgebung.anfrage(`/api/sessions/${id}/zwischenfrage/bewertung`, { cookie, body: { versuchId, ergebnis } })).json()) as unknown;
    };

    expect(await beantworten(l1.id, 70, "richtig")).toEqual({ ergebnis: "richtig", wackelig: true });
    expect(await beantworten(l2.id, 70, "teilweise")).toEqual({ ergebnis: "teilweise", wackelig: false });

    expect(await stand(u, cookie, themaId, l1.lernzielId)).toBe("unaided");
    expect(await stand(u, cookie, themaId, l2.lernzielId)).toBe("hinted");
    expect(await (await u.anfrage(`/api/themen/${themaId}/sicherheit`, { cookie })).json()).toEqual([{ sicherheit: 70, anzahl: 2, richtig: 1 }]);
  });
});

describe("Karteikarten aus allen Themen (Ticket 154)", () => {
  test("aus: nur Karten aus dem Thema der Session, in einer Session ohne Thema keine; an: aus allen Themen", async () => {
    u = await umgebungErstellen(["plan.sse", "karteikarten-schreiben.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { themaId } = await sessionMitPlan(u, cookie);
    const lernziele = lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json());
    const [karte] = karteikarteListeSchema.parse(
      await (await u.anfrage(`/api/themen/${themaId}/karten`, { cookie, body: { lernzielIds: lernziele.map((l) => l.id) } })).json(),
    );
    const ohneThema = sessionSchema.parse(
      await (await u.anfrage("/api/sessions", { cookie, body: { themaId: null, schwerpunkt: "EKG", dokumentIds: [] } })).json(),
    );
    await energieBeantworten(u, cookie, ohneThema.id);
    expect(await zwischenfrage(u, cookie, ohneThema.id)).toBeNull();

    expect((await u.anfrage("/api/ich", { cookie, methode: "PATCH", body: { karteikartenAlleThemen: true } })).ok).toBe(true);
    expect(await zwischenfrage(u, cookie, ohneThema.id)).toMatchObject({ art: "karteikarte", karteId: karte?.id });
  });
});
