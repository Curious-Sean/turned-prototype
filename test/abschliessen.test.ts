import { afterEach, describe, expect, test } from "vitest";
import type { Aufnahme } from "../scripts/aufnahme";
import {
  abschlussSchema,
  gespraechSchema,
  lernzielListeSchema,
  sessionKurzSchema,
  sessionSchema,
  weitermachenSchema,
  wiederholSessionEintragSchema,
  type Gespraech,
  type SchrittEingabe,
} from "../src/shared/schemas";
import { pngBauen } from "./png";
import { alleEreignisse, hochladen, personAnmelden, skizzeAnlegen, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Unterbrechen, Abschliessen, Nacherzählung und Reibungsfrage, Ticket 27. Siehe 03-lernablauf.md, "Ablauf einer
// Session" Punkte 5 bis 8, und 04-oberflaeche.md, "Unterbrechen und Abschliessen". Die Messages-API ist durch Aufnahmen
// ersetzt.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

const SKRIPT = { name: "skript.txt", daten: "ACE-Hemmer senken die Nachlast." };
const FOLIEN = { name: "folien.md", daten: "Gegen einen tieferen Druck pumpt das Herz mit weniger Kraft." };

/** Lena startet eine Session zu L1 und L2 mit zwei Dokumenten, Turny plant sie mit der Aufnahme an erster Stelle. */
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

async function sessionLesen(umgebung: Umgebung, cookie: string, id: string) {
  return sessionSchema.parse(await (await umgebung.anfrage(`/api/sessions/${id}`, { cookie })).json());
}

async function offeneSessions(umgebung: Umgebung, cookie: string) {
  return sessionKurzSchema.array().parse(await (await umgebung.anfrage("/api/sessions", { cookie })).json());
}

/** "Weitermachen" auf Heute: zuerst offene Nacherzählungen, dann unterbrochene Sessions. */
async function weitermachen(umgebung: Umgebung, cookie: string) {
  const antwort = await umgebung.anfrage("/api/weitermachen", { cookie });
  expect(antwort.status).toBe(200);
  return weitermachenSchema.parse(await antwort.json());
}

async function antworten(umgebung: Umgebung, cookie: string, id: string, eingabe: SchrittEingabe) {
  const antwort = await umgebung.anfrage(`/api/sessions/${id}/turny`, { cookie, body: eingabe });
  expect(antwort.status).toBe(200);
  return alleEreignisse(antwort);
}

async function gespraech(umgebung: Umgebung, cookie: string, id: string): Promise<Gespraech> {
  const antwort = await umgebung.anfrage(`/api/sessions/${id}/gespraech`, { cookie });
  expect(antwort.status).toBe(200);
  return gespraechSchema.parse(await antwort.json());
}

async function planStatus(umgebung: Umgebung, cookie: string, id: string): Promise<string[]> {
  return ((await sessionLesen(umgebung, cookie, id)).plan ?? []).map((s) => s.status);
}

async function standVon(umgebung: Umgebung, cookie: string, themaId: string, kurznummer: string) {
  const lernziele = lernzielListeSchema.parse(await (await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json());
  return lernziele.find((l) => l.kurznummer === kurznummer)?.stand;
}

/** Die Anfrage an die API als Text, um darin zu suchen. */
function anfrage(umgebung: Umgebung, nr: number): string {
  return JSON.stringify(umgebung.api.anfragen[nr]);
}

/** <sitzung> einer Anfrage an die API. */
function sitzungVon(umgebung: Umgebung, nr: number): string {
  const a = umgebung.api.anfragen[nr] as { messages: { content: { text: string }[] }[] };
  const zuletzt = a.messages.at(-1)?.content.map((t) => t.text).join("") ?? "";
  return /<sitzung>([^]*)<\/sitzung>/.exec(zuletzt)?.[1] ?? "";
}

/** Was vor dem Verlauf steht: Regeln und Rahmen. Bleibt es gleich, trifft der Cache (01-architektur.md, "Caching"). */
function anfangVon(umgebung: Umgebung, nr: number): string {
  const a = umgebung.api.anfragen[nr] as { system: unknown; messages: { content: unknown[] }[] };
  return JSON.stringify([a.system, a.messages[0]?.content[0]]);
}

/** Die Lernzielfrage aus schritt-frage.sse mit anderen Eigenschaften. Die Datei trägt Big Picture. */
function frageMit(eigenschaften: string[]): Aufnahme {
  return {
    datei: "schritt-frage.sse",
    ersetzen: { von: '\\"eigenschaften\\":[\\"big_picture\\"]', durch: `\\"eigenschaften\\":${JSON.stringify(eigenschaften).replaceAll('"', '\\"')}` },
  };
}

/** Die Abschlussfrage: die Lernzielfrage zu L2 aus schritt-frage-l2.sse, integrativ und Transfer. */
const ABSCHLUSSFRAGE: Aufnahme = {
  datei: "schritt-frage-l2.sse",
  ersetzen: { von: '\\"eigenschaften\\":[\\"integrativ\\"]', durch: '\\"eigenschaften\\":[\\"integrativ\\",\\"transfer\\"]' },
};

/** Der Abschluss nach "Abschliessen" mit zwei ausgelassenen Schritten, vor der Nacherzählung. */
const OHNE_NACHERZAEHLUNG = { phase: "nacherzaehlung", ausgelassen: [1, 2], rueckmeldung: null, nacherzaehlung: null, nacherzaehlungOffen: false };

const RICHTIG = "Die Nachlast sinkt, das Herz pumpt gegen weniger Druck mit weniger Kraft.";

/**
 * Bis zur Schleife in Schritt 1: Die Lernzielfrage zu L1 trägt schon alle Eigenschaften, die Antwort ist teilweise
 * richtig. L1 ist damit nicht abgeschlossen, sein Stand ist "mit Hinweis".
 */
async function bisZurSchleife(danach: (string | Aufnahme)[]) {
  const umgebung = await umgebungErstellen([
    "plan-zwei-schritte.sse",
    "schritt-vermutung.sse",
    "schritt-erklaerung.sse",
    frageMit(["big_picture", "integrativ", "transfer"]),
    "bewertung-teilweise.sse",
    "schritt-schleife-spiegeln.sse",
    ...danach,
  ]);
  const cookie = await personAnmelden(umgebung, "lena");
  const { id, themaId } = await sessionMitPlan(umgebung, cookie);
  await antworten(umgebung, cookie, id, { text: "Weiss nicht", sicherheit: null });
  await antworten(umgebung, cookie, id, { text: "Weil es weniger drücken muss?", sicherheit: 30 });
  await antworten(umgebung, cookie, id, { text: "Das Herz pumpt gegen weniger Druck.", sicherheit: 70 });
  await antworten(umgebung, cookie, id, { text: "Die Nachlast sinkt.", sicherheit: 70 });
  return { umgebung, cookie, id, themaId };
}

async function abschliessen(umgebung: Umgebung, cookie: string, id: string) {
  return umgebung.anfrage(`/api/sessions/${id}/abschliessen`, { cookie, methode: "POST" });
}

describe("Unterbrechen", () => {
  test("die unterbrochene Session steht unter Weitermachen und geht an derselben Stelle weiter", async () => {
    u = await umgebungErstellen(["plan-zwei-schritte.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);

    const unterbrochen = await u.anfrage(`/api/sessions/${id}/unterbrechen`, { cookie, methode: "POST" });

    expect(unterbrochen.status).toBe(204);
    expect((await sessionLesen(u, cookie, id)).status).toBe("unterbrochen");
    expect(await offeneSessions(u, cookie)).toEqual([expect.objectContaining({ id, status: "unterbrochen" })]);
    expect((await sessionLesen(u, cookie, id)).plan?.map((s) => s.status)).toEqual(["laeuft", "offen"]);

    const weiter = await u.anfrage(`/api/sessions/${id}/weitermachen`, { cookie, methode: "POST" });

    expect(weiter.status).toBe(204);
    expect((await sessionLesen(u, cookie, id)).status).toBe("laeuft");
    expect(await offeneSessions(u, cookie)).toEqual([expect.objectContaining({ id, status: "laeuft" })]);
  });

  test("eine fremde Session lässt sich nicht unterbrechen", async () => {
    u = await umgebungErstellen(["plan-zwei-schritte.sse"]);
    const lena = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, lena);
    const tom = await personAnmelden(u, "tom");

    const antwort = await u.anfrage(`/api/sessions/${id}/unterbrechen`, { cookie: tom, methode: "POST" });

    expect(antwort.status).toBe(404);
    expect((await sessionLesen(u, lena, id)).status).toBe("laeuft");
  });
});

describe("Abschliessen", () => {
  test("offene Schritte werden ausgelassen, ohne fehlende Untergrenze folgt gleich die Nacherzählung", async () => {
    const { umgebung, cookie, id, themaId } = await bisZurSchleife([]);
    u = umgebung;
    expect((await gespraech(u, cookie, id)).offen?.art).toBe("schleife");
    expect(await standVon(u, cookie, themaId, "L1")).toBe("hinted");

    const antwort = await abschliessen(u, cookie, id);

    expect(antwort.status).toBe(204);
    expect(u.api.anfragen).toHaveLength(6);
    expect(await planStatus(u, cookie, id)).toEqual(["ausgelassen", "ausgelassen"]);
    // Entscheid vom 14.12.2026: "Abschliessen" startet die Nacherzählung. Abgeschlossen ist die Session erst nach
    // Nacherzählung und Reibungsfrage.
    expect((await sessionLesen(u, cookie, id)).status).toBe("laeuft");
    expect(await offeneSessions(u, cookie)).toEqual([expect.objectContaining({ id, status: "laeuft" })]);
    const g = await gespraech(u, cookie, id);
    expect(g.offen).toBeNull();
    expect(g.abschluss).toEqual(OHNE_NACHERZAEHLUNG);
    // Ohne laufenden Schritt ruft eine weitere Antwort Turny nicht mehr.
    const danach = await u.anfrage(`/api/sessions/${id}/turny`, { cookie, body: { text: "Und jetzt?", sicherheit: 50 } });
    expect(danach.status).toBe(400);
  });

  test("Nacherzählung: Turny bewertet pro Schritt, jedes richtig nacherzählte Lernziel ausser dem zuletzt gelernten sitzt danach ohne Hilfe", async () => {
    const { umgebung, cookie, id, themaId } = await bisZurSchleife(["nacherzaehlung.sse"]);
    u = umgebung;
    await abschliessen(u, cookie, id);
    const text = "Der Kreislauf hat Vorlast und Nachlast. ACE-Hemmer senken die Nachlast.";

    const antwort = await u.anfrage(`/api/sessions/${id}/nacherzaehlung`, { cookie, body: { text } });

    expect(antwort.status).toBe(200);
    const rueckmeldung = [
      { nr: 1, name: "Der Kreislauf", kam: "Der Kreislauf mit Vorlast und Nachlast.", fehlte: "Nichts." },
      { nr: 2, name: "Wie ACE-Hemmer wirken", kam: "ACE-Hemmer senken die Nachlast.", fehlte: "Warum das Herz dadurch weniger Kraft braucht." },
    ];
    const erwartet = { phase: "reibung", ausgelassen: [1, 2], rueckmeldung, nacherzaehlung: { text, skizzeId: null }, nacherzaehlungOffen: false };
    expect(abschlussSchema.parse(await antwort.json())).toEqual(erwartet);
    expect((await gespraech(u, cookie, id)).abschluss).toEqual(erwartet);

    // Turny bekommt den Text, jeden Schritt des Plans und jedes Lernziel der Session, alle gleich, ohne Marke am zuletzt gelernten.
    const gesendet = anfrage(u, 6);
    expect(gesendet).toContain(text);
    expect(gesendet).toContain("1. Der Kreislauf: L1");
    expect(gesendet).toContain("2. Wie ACE-Hemmer wirken: L2");
    expect(gesendet).toContain("L1 (remember): den Kreislauf beschreiben");
    expect(gesendet).toContain("L2 (understand): erklären, wie ACE-Hemmer wirken");
    expect(gesendet).not.toMatch(/zuletzt|nicht als Abruf/);

    // L2 fehlte im Gespräch ganz und sitzt jetzt, obwohl zu Schritt 2 etwas fehlte. L1 ist das zuletzt gelernte Lernziel:
    // Seine Lernzielfrage kam direkt vor der Nacherzählung, sein Stand bleibt.
    expect(await standVon(u, cookie, themaId, "L2")).toBe("unaided");
    expect(await standVon(u, cookie, themaId, "L1")).toBe("hinted");
  });

  test("Nacherzählung überspringen, dann die Reibungsfrage beantworten: Die Session ist fertig", async () => {
    const { umgebung, cookie, id, themaId } = await bisZurSchleife([]);
    u = umgebung;
    const vorher = await u.anfrage(`/api/sessions/${id}/nacherzaehlung`, { cookie, body: { ueberspringen: true } });
    expect(vorher.status).toBe(409);
    await abschliessen(u, cookie, id);

    const uebersprungen = await u.anfrage(`/api/sessions/${id}/nacherzaehlung`, { cookie, body: { ueberspringen: true } });

    expect(uebersprungen.status).toBe(200);
    expect(abschlussSchema.parse(await uebersprungen.json())).toEqual({ ...OHNE_NACHERZAEHLUNG, phase: "reibung" });
    expect(u.api.anfragen).toHaveLength(6);
    expect(await standVon(u, cookie, themaId, "L2")).toBe("open");
    expect((await sessionLesen(u, cookie, id)).status).toBe("laeuft");

    const reibung = await u.anfrage(`/api/sessions/${id}/reibung`, { cookie, body: { punkte: ["warten", "falsche_frage"], text: "Die Antworten kamen langsam." } });

    expect(reibung.status).toBe(200);
    expect(abschlussSchema.parse(await reibung.json())).toEqual({ ...OHNE_NACHERZAEHLUNG, phase: "fertig", nacherzaehlungOffen: true });
    expect((await gespraech(u, cookie, id)).abschluss?.phase).toBe("fertig");
    expect((await sessionLesen(u, cookie, id)).status).toBe("abgeschlossen");
    expect(await offeneSessions(u, cookie)).toEqual([]);
    const nochmal = await u.anfrage(`/api/sessions/${id}/reibung`, { cookie, body: { ueberspringen: true } });
    expect(nochmal.status).toBe(409);
  });

  test("eine übersprungene Nacherzählung ist sofort fällig und lässt sich nachholen", async () => {
    const { umgebung, cookie, id, themaId } = await bisZurSchleife(["nacherzaehlung.sse"]);
    u = umgebung;
    // Eine zweite Session, unterbrochen. Nur sie steht unter Weitermachen.
    const zweite = sessionSchema.parse(
      await (await u.anfrage("/api/sessions", { cookie, body: { themaId: null, schwerpunkt: "EKG", dokumentIds: [] } })).json(),
    );
    await u.anfrage(`/api/sessions/${zweite.id}/unterbrechen`, { cookie, methode: "POST" });
    await abschliessen(u, cookie, id);
    await u.anfrage(`/api/sessions/${id}/nacherzaehlung`, { cookie, body: { ueberspringen: true } });
    await u.anfrage(`/api/sessions/${id}/reibung`, { cookie, body: { ueberspringen: true } });

    expect(await weitermachen(u, cookie)).toMatchObject([
      { id: zweite.id, themaId: null, name: "EKG", tiefe: "standard", zweck: null, pruefungInTagen: null, schritteErledigt: 0, schritte: 0 },
    ]);
    const [offen] = wiederholSessionEintragSchema.array().parse(await (await u.anfrage("/api/wiederholen/sessions", { cookie })).json());
    expect(offen).toMatchObject({ id, themaId, nacherzaehlungOffen: true });
    expect(Date.parse(offen?.faellig ?? "")).toBeLessThanOrEqual(Date.now());

    const text = "Der Kreislauf hat Vorlast und Nachlast. ACE-Hemmer senken die Nachlast.";
    const nachgeholt = await u.anfrage(`/api/sessions/${id}/nacherzaehlung`, { cookie, body: { text } });

    // Wie beim Abschliessen: Bewertung pro Schritt, ohne XP, das zuletzt gelernte L1 behält seinen Stand, keine zweite Reibungsfrage.
    expect(nachgeholt.status).toBe(200);
    const abschluss = abschlussSchema.parse(await nachgeholt.json());
    expect(abschluss).toMatchObject({ phase: "fertig", nacherzaehlungOffen: false, nacherzaehlung: { text, skizzeId: null } });
    expect(abschluss.rueckmeldung).toHaveLength(2);
    expect(await standVon(u, cookie, themaId, "L2")).toBe("unaided");
    expect(await standVon(u, cookie, themaId, "L1")).toBe("hinted");
    expect((await sessionLesen(u, cookie, id)).status).toBe("abgeschlossen");
    expect(await weitermachen(u, cookie)).toEqual([expect.objectContaining({ id: zweite.id })]);
    // Nachgeholt ist sie nicht mehr offen: Überspringen geht nicht mehr. Nochmals nacherzählen geht beim Wiederholen (Ticket 33).
    const nochmal = await u.anfrage(`/api/sessions/${id}/nacherzaehlung`, { cookie, body: { ueberspringen: true } });
    expect(nochmal.status).toBe(409);
  });

  test("verlässt die Person die Session während der Nacherzählung, ist sie unterbrochen, ohne Nacherzählung", async () => {
    const { umgebung, cookie, id } = await bisZurSchleife([]);
    u = umgebung;
    await abschliessen(u, cookie, id);

    const unterbrochen = await u.anfrage(`/api/sessions/${id}/unterbrechen`, { cookie, methode: "POST" });

    expect(unterbrochen.status).toBe(204);
    expect((await sessionLesen(u, cookie, id)).status).toBe("unterbrochen");
    expect(await weitermachen(u, cookie)).toEqual([expect.objectContaining({ id })]);
    expect((await gespraech(u, cookie, id)).abschluss).toEqual(OHNE_NACHERZAEHLUNG);
    // Unterbrochen nimmt die Session keine Nacherzählung an.
    const waehrend = await u.anfrage(`/api/sessions/${id}/nacherzaehlung`, { cookie, body: { ueberspringen: true } });
    expect(waehrend.status).toBe(409);

    // Weitermachen führt an dieselbe Stelle zurück: in die Nacherzählung.
    await u.anfrage(`/api/sessions/${id}/weitermachen`, { cookie, methode: "POST" });
    expect((await sessionLesen(u, cookie, id)).status).toBe("laeuft");
    expect((await gespraech(u, cookie, id)).abschluss).toEqual(OHNE_NACHERZAEHLUNG);
    const danach = await u.anfrage(`/api/sessions/${id}/nacherzaehlung`, { cookie, body: { ueberspringen: true } });
    expect(danach.status).toBe(200);
  });

  test("fehlt noch eine integrative oder Transferfrage, stellt Turny sie vor der Nacherzählung, mit allen Lernzielen in <sitzung>", async () => {
    u = await umgebungErstellen(["plan-zwei-schritte.sse", "schritt-vermutung.sse", ABSCHLUSSFRAGE, "bewertung-richtig.sse", "abschluss-ende.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const { id } = await sessionMitPlan(u, cookie);
    await antworten(u, cookie, id, { text: "Weiss nicht", sicherheit: null });

    const antwort = await abschliessen(u, cookie, id);

    expect(antwort.status).toBe(200);
    const ereignisse = await alleEreignisse(antwort);
    expect(ereignisse.at(-1)).toMatchObject({ art: "fertig" });
    const sitzung = sitzungVon(u, 2);
    expect(sitzung).toContain("Vorgabe: Abschlussfrage.");
    expect(sitzung).toContain("L1 (remember, Priorität normal): den Kreislauf beschreiben");
    expect(sitzung).toContain("L2 (understand, Priorität normal): erklären, wie ACE-Hemmer wirken");
    expect(sitzung).toContain("Untergrenze: Diese Lernzielfrage trägt die Eigenschaft integrativ oder transfer");
    // Der Rahmen bleibt wie beim Turn davor, nur <sitzung> nennt die Lernziele.
    expect(anfangVon(u, 2)).toBe(anfangVon(u, 1));
    expect((await sessionLesen(u, cookie, id)).status).toBe("laeuft");
    expect(await planStatus(u, cookie, id)).toEqual(["laeuft", "ausgelassen"]);
    const g = await gespraech(u, cookie, id);
    expect(g.offen).toEqual({
      art: "lernzielfrage",
      text: "Warum entlastet ein ACE-Hemmer das Herz, und was hat der Kreislauf damit zu tun?",
      eigenschaften: ["integrativ", "transfer"],
    });
    expect(g.abschluss).toBeNull();

    // Nach der Antwort gibt Turny die Rückmeldung, danach kommt die Nacherzählung.
    await antworten(u, cookie, id, { text: RICHTIG, sicherheit: 90 });

    const ende = sitzungVon(u, 4);
    expect(ende).toContain("Vorgabe: Abschluss.");
    expect(ende).toContain("L1 (remember, Priorität normal)");
    expect(ende).toContain("L2 (understand, Priorität normal)");
    expect(await planStatus(u, cookie, id)).toEqual(["ausgelassen", "ausgelassen"]);
    const danach = await gespraech(u, cookie, id);
    expect(danach.offen).toBeNull();
    expect(danach.nachrichten.at(-1)?.text).toBe("Richtig, das sitzt. Jetzt erzählst du nach, was du verstanden hast.");
    expect(danach.abschluss).toEqual(OHNE_NACHERZAEHLUNG);
  });

  test("nach einer Abschlussfrage ist deren Lernziel das zuletzt gelernte, auch aus einem anderen Schritt, und die Nacherzählung gibt keine XP", async () => {
    // Schritt 1 zu L1 läuft, die Abschlussfrage gilt L2 aus Schritt 2.
    u = await umgebungErstellen([
      "plan-zwei-schritte.sse",
      "schritt-vermutung.sse",
      ABSCHLUSSFRAGE,
      "bewertung-leer.sse",
      "schritt-schleife-eingrenzen.sse",
      "bewertung-richtig.sse",
      "abschluss-ende.sse",
      "nacherzaehlung.sse",
    ]);
    const cookie = await personAnmelden(u, "lena");
    const { id, themaId } = await sessionMitPlan(u, cookie);
    await antworten(u, cookie, id, {
      text: "Weiss nicht",
      sicherheit: null,
    });
    await alleEreignisse(await abschliessen(u, cookie, id));
    // Mit einem Hinweis richtig beantwortet, um den die Person im Text bittet (Ticket 230): L2 steht danach auf "mit Hinweis".
    await antworten(u, cookie, id, { text: "Gib mir einen Hinweis.", sicherheit: null });
    await antworten(u, cookie, id, { text: RICHTIG, sicherheit: 90 });
    expect(await standVon(u, cookie, themaId, "L2")).toBe("hinted");
    const bewertungen = (await gespraech(u, cookie, id)).bewertungen;

    const antwort = await u.anfrage(`/api/sessions/${id}/nacherzaehlung`, {
      cookie,
      body: {
        text: "Der Kreislauf hat Vorlast und Nachlast. ACE-Hemmer senken die Nachlast.",
      },
    });

    expect(antwort.status).toBe(200);
    // Beide Lernziele sind richtig nacherzählt. L1 sitzt jetzt, L2 kam mit der Abschlussfrage direkt davor und behält
    // seinen Stand (Entscheid von Fable, 14.12.2026).
    expect(await standVon(u, cookie, themaId, "L1")).toBe("unaided");
    expect(await standVon(u, cookie, themaId, "L2")).toBe("hinted");
    // Entscheid vom 14.12.2026: Die Nacherzählung gibt keine XP, es kommt keine Bewertungskarte dazu.
    expect((await gespraech(u, cookie, id)).bewertungen).toEqual(bewertungen);
  });

  test("ohne laufenden Schritt fragt Turny beim Abschliessen nichts mehr, die Nacherzählung folgt gleich", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "lena");
    const ohnePlan = sessionSchema.parse(
      await (
        await u.anfrage("/api/sessions", {
          cookie,
          body: { themaId: null, schwerpunkt: "EKG", dokumentIds: [] },
        })
      ).json(),
    );

    const antwort = await abschliessen(u, cookie, ohnePlan.id);

    expect(antwort.status).toBe(204);
    expect(u.api.anfragen).toHaveLength(0);
    expect((await gespraech(u, cookie, ohnePlan.id)).abschluss).toMatchObject({
      phase: "nacherzaehlung",
      ausgelassen: [],
    });
  });
});

describe("Skizze zur Nacherzählung", () => {
  test("die Person zeichnet zur Nacherzählung, Turny sieht die Skizze und bewertet sie mit", async () => {
    const { umgebung, cookie, id } = await bisZurSchleife([
      "nacherzaehlung.sse",
    ]);
    u = umgebung;
    await abschliessen(u, cookie, id);
    const bild = pngBauen(4, 3);
    const skizzeId = await skizzeAnlegen(u, cookie, bild);

    const antwort = await u.anfrage(`/api/sessions/${id}/nacherzaehlung`, {
      cookie,
      body: { skizzeId },
    });

    expect(antwort.status).toBe(200);
    expect(abschlussSchema.parse(await antwort.json())).toMatchObject({
      phase: "reibung",
      nacherzaehlung: { text: null, skizzeId },
    });
    const gesendet = anfrage(u, 6);
    expect(gesendet).toContain('"type":"image"');
    expect(gesendet).toContain(Buffer.from(bild).toString("base64"));
  });

  test("eine fremde Skizze oder gar nichts nimmt die Nacherzählung nicht an", async () => {
    const { umgebung, cookie, id } = await bisZurSchleife([]);
    u = umgebung;
    await abschliessen(u, cookie, id);
    const tom = await personAnmelden(u, "tom");
    const fremd = await skizzeAnlegen(u, tom, pngBauen(4, 3));

    const mitFremder = await u.anfrage(`/api/sessions/${id}/nacherzaehlung`, {
      cookie,
      body: { skizzeId: fremd },
    });
    const leer = await u.anfrage(`/api/sessions/${id}/nacherzaehlung`, {
      cookie,
      body: { text: "  " },
    });

    expect(mitFremder.status).toBe(400);
    expect(leer.status).toBe(400);
    expect((await gespraech(u, cookie, id)).abschluss).toEqual(
      OHNE_NACHERZAEHLUNG,
    );
  });
});
