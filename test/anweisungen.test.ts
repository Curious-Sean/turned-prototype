import { eq } from "drizzle-orm";
import { afterEach, describe, expect, test } from "vitest";
import { ORIGINALE } from "../src/server/anweisungen";
import { alsPerson } from "../src/server/db/client";
import { anweisung, session } from "../src/server/db/schema";
import { schrittRegeln } from "../src/server/schrittregeln";
import { ANWEISUNG_MAX, anweisungenSchema, lernzielListeSchema, sessionSchema, type AnweisungSchluessel } from "../src/shared/schemas";
import { alleEreignisse, hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";
import { zipLesen } from "./zip";

// Ticket 531: "Turnys Anweisungen" in den Einstellungen (04-oberflaeche.md, "Einstellungen").

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

const EIGEN = "Gib Hinweise nur als Frage.";

const setzen = (umgebung: Umgebung, cookie: string, schluessel: string, body: { text?: string; aktiv: boolean }) =>
  umgebung.anfrage(`/api/anweisungen/${schluessel}`, { cookie, methode: "PUT", body });
const laden = async (umgebung: Umgebung, cookie: string) => anweisungenSchema.parse(await (await umgebung.anfrage("/api/anweisungen", { cookie })).json());
const abschnitt = async (umgebung: Umgebung, cookie: string, schluessel: AnweisungSchluessel) =>
  (await laden(umgebung, cookie)).abschnitte.find((a) => a.schluessel === schluessel);

async function personVon(umgebung: Umgebung, cookie: string): Promise<string> {
  const sitzung = await umgebung.auth.api.getSession({ headers: new Headers({ cookie }) });
  if (!sitzung) throw new Error("Keine Sitzung");
  return sitzung.user.id;
}

async function sessionStarten(umgebung: Umgebung, cookie: string) {
  const themaId = await themaAnlegen(umgebung, cookie, "Herzinsuffizienz");
  const dokument = (await (await hochladen(umgebung, cookie, themaId, { name: "skript.txt", daten: "ACE-Hemmer senken die Nachlast." })).json()) as { id: string };
  const ziele = lernzielListeSchema.parse(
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
  const gestartet = await umgebung.anfrage("/api/sessions", { cookie, body: { themaId, dokumentIds: [dokument.id], lernzielIds: ziele.map((l) => l.id) } });
  return sessionSchema.parse(await gestartet.json()).id;
}

describe("Einstellungen", () => {
  test("eigener Text, Schalter aus und wieder an, leer oder gleich dem Original gilt das Original", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const ohne = { schluessel: "hinweise", original: ORIGINALE.hinweise, text: null, aktiv: false, originalGeaendert: false };
    expect(await abschnitt(u, cookie, "hinweise")).toEqual(ohne);

    expect((await setzen(u, cookie, "hinweise", { text: EIGEN, aktiv: true })).status).toBe(200);
    expect(await abschnitt(u, cookie, "hinweise")).toEqual({ ...ohne, text: EIGEN, aktiv: true });
    await setzen(u, cookie, "hinweise", { aktiv: false });
    expect(await abschnitt(u, cookie, "hinweise")).toEqual({ ...ohne, text: EIGEN });

    for (const text of ["  ", ORIGINALE.hinweise]) {
      await setzen(u, cookie, "hinweise", { text: EIGEN, aktiv: true });
      await setzen(u, cookie, "hinweise", { text, aktiv: true });
      expect(await abschnitt(u, cookie, "hinweise")).toEqual(ohne);
    }
    // Jede Person passt nur für sich an.
    await setzen(u, cookie, "hinweise", { text: EIGEN, aktiv: true });
    expect(await abschnitt(u, await personAnmelden(u, "mia"), "hinweise")).toEqual(ohne);
  });

  test("gesperrte Abschnitte sind zu lesen, ändern lassen sie sich auch über die API nicht", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const { gesperrt } = await laden(u, cookie);
    expect(gesperrt.map((g) => g.schluessel)).toEqual(["tags", "json", "belege", "bewertung"]);
    for (const { schluessel, original } of gesperrt) {
      expect(original).not.toBe("");
      expect((await setzen(u, cookie, schluessel, { text: EIGEN, aktiv: true })).status).toBe(404);
    }
    expect((await setzen(u, cookie, "hinweise", { text: "x".repeat(ANWEISUNG_MAX + 1), aktiv: true })).status).toBe(400);
    expect(await laden(u, cookie)).toMatchObject({ gesperrt });
  });

  test("hat ein Update das Original geändert, meldet es der Abschnitt, bis die Person ihren Text neu speichert", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    await setzen(u, cookie, "fragen", { text: EIGEN, aktiv: true });
    await alsPerson(u.db, await personVon(u, cookie), (tx) => tx.update(anweisung).set({ originalFassung: "frueher" }));

    await setzen(u, cookie, "fragen", { aktiv: true });
    expect(await abschnitt(u, cookie, "fragen")).toMatchObject({ text: EIGEN, originalGeaendert: true });
    await setzen(u, cookie, "fragen", { text: EIGEN, aktiv: true });
    expect(await abschnitt(u, cookie, "fragen")).toMatchObject({ text: EIGEN, originalGeaendert: false });
  });

  test("die eigenen Texte liegen im Datenexport", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    await setzen(u, cookie, "eigene", { text: EIGEN, aktiv: true });
    const antwort = await u.anfrage("/api/export", { cookie });
    const zip = zipLesen(new Uint8Array(await antwort.arrayBuffer()));
    expect(new TextDecoder().decode(zip.get("Tabellen/anweisung.json"))).toContain(EIGEN);
  });
});

describe("im Auftrag an das Modell", () => {
  test("der eigene Text ersetzt genau seinen Abschnitt", () => {
    const original = schrittRegeln(true);
    expect(original).toContain(ORIGINALE.gespraech);
    expect(schrittRegeln(true, { gespraech: EIGEN })).toBe(original.replace(ORIGINALE.gespraech, () => EIGEN));
    // Wer nichts geändert hat, teilt den zwischengespeicherten Anfang mit allen anderen.
    expect(schrittRegeln(true, { eigene: EIGEN })).toBe(original);
  });

  test("Eigene Anweisungen stehen nur im Gespräch, eine laufende Session behält den Stand von ihrem Start", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-probe-1.sse"]);
    const cookie = await personAnmelden(u, "lena");
    await setzen(u, cookie, "eigene", { text: "Nenn mir oft Beispiele.", aktiv: true });
    const id = await sessionStarten(u, cookie);
    await u.anfrage(`/api/sessions/${id}/plan`, { cookie, methode: "POST" });
    await setzen(u, cookie, "eigene", { text: "Nenn mir nie Beispiele.", aktiv: true });
    await setzen(u, cookie, "gespraech", { text: EIGEN, aktiv: true });

    await alleEreignisse(await u.anfrage(`/api/sessions/${id}/turny`, { cookie, body: { text: "Kaum etwas.", sicherheit: 50 } }));

    const [plan, schritt] = u.api.anfragen.map((a) => JSON.stringify(a));
    expect(plan).not.toContain("Nenn mir oft Beispiele.");
    expect(schritt).toContain("Nenn mir oft Beispiele.");
    expect(schritt).not.toContain("Nenn mir nie Beispiele.");
    expect(schritt).not.toContain(EIGEN);

    const neu = await sessionStarten(u, cookie);
    const [s] = await alsPerson(u.db, await personVon(u, cookie), (tx) => tx.select({ anweisungen: session.anweisungen }).from(session).where(eq(session.id, neu)));
    expect(s?.anweisungen).toEqual({ eigene: "Nenn mir nie Beispiele.", gespraech: EIGEN });
  });
});
