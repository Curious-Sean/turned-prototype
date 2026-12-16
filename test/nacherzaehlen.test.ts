import { afterEach, describe, expect, test } from "vitest";
import type { Aufnahme } from "../scripts/aufnahme";
import {
  abschlussSchema,
  lernzielListeSchema,
  sessionSchema,
  wiederholSessionSchema,
  type SchrittEingabe,
} from "../src/shared/schemas";
import { alleEreignisse, hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Session nacherzählen beim Wiederholen, Ticket 33. Siehe 03-lernablauf.md, "Wiederholen", "Session nacherzählen": Die
// Person wählt genau eine abgeschlossene Session und ruft sie frei ab wie bei der Nacherzählung am Ende einer Session.
// Turny bewertet pro Schritt, ausgelassene Schritte erscheinen als offen. Die Messages-API ist durch Aufnahmen ersetzt.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

const SKRIPT = { name: "skript.txt", daten: "ACE-Hemmer senken die Nachlast." };
const FOLIEN = { name: "folien.md", daten: "Gegen einen tieferen Druck pumpt das Herz mit weniger Kraft." };

/** Lena startet eine Session zu L1 und L2, Turny plant sie mit zwei Schritten. */
async function sessionMitPlan(umgebung: Umgebung, cookie: string) {
  const themaId = await themaAnlegen(umgebung, cookie, "Herzinsuffizienz");
  const dokumentIds: string[] = [];
  for (const datei of [SKRIPT, FOLIEN]) {
    const antwort = await hochladen(umgebung, cookie, themaId, datei);
    dokumentIds.push(((await antwort.json()) as { id: string }).id);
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

async function standVon(umgebung: Umgebung, cookie: string, themaId: string, kurznummer: string) {
  const lernziele = lernzielListeSchema.parse(await (await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json());
  return lernziele.find((l) => l.kurznummer === kurznummer)?.stand;
}

/** Die Lernzielfrage aus schritt-frage.sse mit allen Eigenschaften, damit beim Abschliessen keine Abschlussfrage kommt. */
const FRAGE: Aufnahme = {
  datei: "schritt-frage.sse",
  ersetzen: { von: '\\"eigenschaften\\":[\\"big_picture\\"]', durch: '\\"eigenschaften\\":[\\"big_picture\\",\\"integrativ\\",\\"transfer\\"]' },
};

/**
 * Eine abgeschlossene Session: L1 teilweise beantwortet, dann abgeschlossen, beide Schritte ausgelassen. `nacherzaehlen`:
 * Die Person erzählt am Ende nach, sonst überspringt sie. `danach`: weitere Aufnahmen für die Nacherzählung beim Wiederholen.
 */
async function abgeschlosseneSession(nacherzaehlen: boolean, danach: (string | Aufnahme)[]) {
  const umgebung = await umgebungErstellen([
    "plan-zwei-schritte.sse",
    "schritt-vermutung.sse",
    "schritt-erklaerung.sse",
    FRAGE,
    "bewertung-teilweise.sse",
    "schritt-schleife-spiegeln.sse",
    ...(nacherzaehlen ? ["nacherzaehlung.sse"] : []),
    ...danach,
  ]);
  const cookie = await personAnmelden(umgebung, "lena");
  const { id, themaId } = await sessionMitPlan(umgebung, cookie);
  await antworten(umgebung, cookie, id, { text: "Neu für mich", sicherheit: null, neuFuerMich: true });
  await antworten(umgebung, cookie, id, { text: "Weil es weniger drücken muss?", sicherheit: 30 });
  await antworten(umgebung, cookie, id, { text: "Das Herz pumpt gegen weniger Druck.", sicherheit: 70 });
  await antworten(umgebung, cookie, id, { text: "Die Nachlast sinkt.", sicherheit: 70 });
  await umgebung.anfrage(`/api/sessions/${id}/abschliessen`, { cookie, methode: "POST" });
  await umgebung.anfrage(`/api/sessions/${id}/nacherzaehlung`, {
    cookie,
    body: nacherzaehlen ? { text: "Der Kreislauf hat Vorlast und Nachlast." } : { ueberspringen: true },
  });
  await umgebung.anfrage(`/api/sessions/${id}/reibung`, { cookie, body: { ueberspringen: true } });
  return { umgebung, cookie, id, themaId };
}

async function sessionsZumNacherzaehlen(umgebung: Umgebung, cookie: string) {
  const antwort = await umgebung.anfrage("/api/wiederholen/sessions", { cookie });
  expect(antwort.status).toBe(200);
  return wiederholSessionSchema.array().parse(await antwort.json());
}

/** Die Anfrage an die API als Text, um darin zu suchen. */
function anfrage(umgebung: Umgebung, nr: number): string {
  return JSON.stringify(umgebung.api.anfragen[nr]);
}

/** Was vor der Nachricht steht: Regeln und Rahmen. */
function anfangVon(umgebung: Umgebung, nr: number): unknown {
  return (umgebung.api.anfragen[nr] as { system: unknown }).system;
}

describe("Session nacherzählen", () => {
  test("zur Wahl stehen nur abgeschlossene Sessions, mit Thema, Schritten und ob die Nacherzählung noch offen ist", async () => {
    const { umgebung, cookie, id, themaId } = await abgeschlosseneSession(false, []);
    u = umgebung;
    // Eine zweite Session läuft noch, sie steht nicht zur Wahl.
    await u.anfrage("/api/sessions", { cookie, body: { themaId: null, schwerpunkt: "EKG", dokumentIds: [] } });

    expect(await sessionsZumNacherzaehlen(u, cookie)).toEqual([
      {
        id,
        name: expect.any(String) as string,
        themaId,
        thema: "Herzinsuffizienz",
        datum: expect.any(String) as string,
        schritte: ["Der Kreislauf", "Wie ACE-Hemmer wirken"],
        nacherzaehlungOffen: true,
      },
    ]);
    const tom = await personAnmelden(u, "tom");
    expect(await sessionsZumNacherzaehlen(u, tom)).toEqual([]);
  });

  test("eine schon nacherzählte Session lässt sich beim Wiederholen nochmals nacherzählen, wie am Ende der Session", async () => {
    const { umgebung, cookie, id, themaId } = await abgeschlosseneSession(true, ["nacherzaehlung.sse"]);
    u = umgebung;
    expect((await sessionsZumNacherzaehlen(u, cookie)).map((s) => s.nacherzaehlungOffen)).toEqual([false]);
    const vorher = u.api.anfragen.length;
    const text = "Der Kreislauf hat Vorlast und Nachlast. ACE-Hemmer senken die Nachlast.";

    const antwort = await u.anfrage(`/api/sessions/${id}/nacherzaehlung`, { cookie, body: { text } });

    expect(antwort.status).toBe(200);
    const abschluss = abschlussSchema.parse(await antwort.json());
    // Turny bewertet pro Schritt. Beide Schritte waren ausgelassen, sie erscheinen als offen.
    expect(abschluss).toMatchObject({ phase: "fertig", ausgelassen: [1, 2], nacherzaehlung: { text, skizzeId: null } });
    expect(abschluss.rueckmeldung?.map((s) => s.nr)).toEqual([1, 2]);
    expect(u.api.anfragen).toHaveLength(vorher + 1);
    // Wie am Ende der Session: L2 sitzt jetzt, L1 bleibt als zuletzt gelerntes Lernziel ausgenommen.
    expect(await standVon(u, cookie, themaId, "L2")).toBe("unaided");
    expect(await standVon(u, cookie, themaId, "L1")).toBe("hinted");
    // Ticket 93 und Nachtrag vom 12.12.2026: Turny bekommt alle Lernziele der Session, auch die der ausgelassenen
    // Schritte, und denselben Rahmen wie bei der Nacherzählung am Ende der Session.
    const gesendet = anfrage(u, vorher);
    expect(gesendet).toContain(text);
    expect(gesendet).toContain("L1 (remember): den Kreislauf beschreiben");
    expect(gesendet).toContain("L2 (understand): erklären, wie ACE-Hemmer wirken");
    expect(anfangVon(u, vorher)).toBeTruthy();
    expect(anfangVon(u, vorher)).toEqual(anfangVon(u, vorher - 1));
    // Überspringen gibt es beim Wiederholen nicht.
    const ueberspringen = await u.anfrage(`/api/sessions/${id}/nacherzaehlung`, { cookie, body: { ueberspringen: true } });
    expect(ueberspringen.status).toBe(409);
  });
});
