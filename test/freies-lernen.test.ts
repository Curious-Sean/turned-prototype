import { afterEach, describe, expect, test } from "vitest";
import { versucheLesen } from "../src/server/versuch";
import { gespraechSchema, kontextSchema, lernzielListeSchema, sessionSchema, type Gespraech } from "../src/shared/schemas";
import { alleEreignisse, hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Freies Lernen, Ticket 180. Siehe 03-lernablauf.md, "Kontext abwählen": Mit "Diese Session" schaltet die Person Plan und
// Lernziele zusammen ab. Turny beantwortet dann ihre Fragen, der Code legt keinen Versuch an und bewertet nichts, also
// ändert sich kein Stand und es gibt keine XP. Die Messages-API ist durch Aufnahmen ersetzt.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

/** Lena startet eine Session zu L1 und L2, Turny plant sie mit plan.sse. */
async function sessionMitPlan(umgebung: Umgebung, cookie: string): Promise<string> {
  const themaId = await themaAnlegen(umgebung, cookie, "Herzinsuffizienz");
  const dokument = await hochladen(umgebung, cookie, themaId, { name: "skript.txt", daten: "ACE-Hemmer senken die Nachlast." });
  const { id: dokumentId } = (await dokument.json()) as { id: string };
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
    body: { themaId, dokumentIds: [dokumentId], lernzielIds: lernziele.map((l) => l.id) },
  });
  const { id } = sessionSchema.parse(await gestartet.json());
  await umgebung.anfrage(`/api/sessions/${id}/plan`, { cookie, methode: "POST" });
  return id;
}

async function personVon(umgebung: Umgebung, cookie: string): Promise<string> {
  const sitzung = await umgebung.auth.api.getSession({ headers: new Headers({ cookie }) });
  if (!sitzung) throw new Error("Keine Sitzung");
  return sitzung.user.id;
}

async function planSchalten(umgebung: Umgebung, cookie: string, id: string, zustand: "an" | "aus"): Promise<boolean> {
  const antwort = await umgebung.anfrage(`/api/sessions/${id}/kontext`, { cookie, methode: "PUT", body: { art: "plan", zustand } });
  expect(antwort.status).toBe(200);
  return kontextSchema.parse(await antwort.json()).planAn;
}

async function gespraech(umgebung: Umgebung, cookie: string, id: string): Promise<Gespraech> {
  return gespraechSchema.parse(await (await umgebung.anfrage(`/api/sessions/${id}/gespraech`, { cookie })).json());
}

describe("Freies Lernen", () => {
  test("Plan aus: Turny beantwortet die Eingabe ohne Versuch und Bewertung, die offene Frage wartet, bis der Plan wieder an ist", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-nebenfrage.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const id = await sessionMitPlan(u, cookie);
    const vorher = await gespraech(u, cookie, id);
    expect(vorher.offen?.art).toBe("einschaetzung");

    expect(await planSchalten(u, cookie, id, "aus")).toBe(false);
    expect(sessionSchema.parse(await (await u.anfrage(`/api/sessions/${id}`, { cookie })).json()).planAn).toBe(false);
    expect((await gespraech(u, cookie, id)).offen).toBeNull();

    const antwort = await u.anfrage(`/api/sessions/${id}/turny`, { cookie, body: { text: "Was ist die Nachlast?", sicherheit: null } });
    expect(antwort.status).toBe(200);
    await alleEreignisse(antwort);

    expect(JSON.stringify(u.api.anfragen[1])).toContain("Vorgabe: Freies Lernen.");
    const frei = await gespraech(u, cookie, id);
    expect(frei.nachrichten.map((n) => n.rolle)).toEqual(["person", "turny"]);
    expect(frei.nachrichten.at(-1)?.text).toContain("Die Nachlast ist der Druck, gegen den das Herz pumpt.");
    expect(frei.offen).toBeNull();
    expect(frei.bewertungen).toEqual([]);
    expect(await versucheLesen(u.db, await personVon(u, cookie), id)).toEqual([]);

    // Wieder an: Die Frage des laufenden Schritts steht da wie vorher, die freie Eingabe gilt nicht als ihre Antwort.
    expect(await planSchalten(u, cookie, id, "an")).toBe(true);
    expect((await gespraech(u, cookie, id)).offen).toEqual(vorher.offen);
  });
});
