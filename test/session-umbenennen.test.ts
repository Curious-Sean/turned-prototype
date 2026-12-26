import { afterEach, describe, expect, test } from "vitest";
import { lernzielListeSchema, sessionSchema } from "../src/shared/schemas";
import { personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 407: Die Person benennt eine Session von Hand um, höchstens 50 Zeichen. Ein Name von Hand bleibt, auch wenn
// Turny beim Planen später einen Namen vorschlägt (Ticket 404).

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

function planMitName(name: string) {
  return { datei: "plan.sse", ersetzen: { von: String.raw`{\"neueGrundlagen\"`, durch: String.raw`{\"sessionName\":\"${name}\",\"neueGrundlagen\"` } };
}

async function sessionAnlegen(umgebung: Umgebung) {
  const cookie = await personAnmelden(umgebung, "lena");
  const themaId = await themaAnlegen(umgebung, cookie, "Kreislauf");
  const ziele = lernzielListeSchema.parse(
    await (
      await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, {
        cookie,
        body: {
          lernziele: [
            { wortlaut: "den Kreislauf beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] },
            { wortlaut: "Die Wirkung einer Volumengabe auf das Schlagvolumen vorhersagen", denkstufe: "understand", erkennbarAn: "", grundlagen: [0] },
          ],
        },
      })
    ).json(),
  );
  const angelegt = sessionSchema.parse(
    await (await umgebung.anfrage("/api/sessions", { cookie, body: { themaId, schwerpunkt: "", lernzielIds: [ziele[1]?.id ?? ""] } })).json(),
  );
  return { cookie, id: angelegt.id };
}

async function umbenennen(umgebung: Umgebung, cookie: string, id: string, name: unknown) {
  return umgebung.anfrage(`/api/sessions/${id}/name`, { cookie, methode: "PATCH", body: { name } });
}

async function lesen(umgebung: Umgebung, cookie: string, id: string) {
  return sessionSchema.parse(await (await umgebung.anfrage(`/api/sessions/${id}`, { cookie })).json());
}

describe("Session von Hand umbenennen", () => {
  test("ein neuer Name gilt in der Session und wird ohne Leerzeichen am Rand gespeichert", async () => {
    u = await umgebungErstellen([]);
    const { cookie, id } = await sessionAnlegen(u);
    const antwort = await umbenennen(u, cookie, id, "  Mein Kreislauf  ");
    expect(antwort.status).toBe(200);
    expect(sessionSchema.parse(await antwort.json()).name).toBe("Mein Kreislauf");
    expect((await lesen(u, cookie, id)).name).toBe("Mein Kreislauf");
  });

  test("50 Zeichen gehen, 51 und leere Namen lehnt die App ab", async () => {
    u = await umgebungErstellen([]);
    const { cookie, id } = await sessionAnlegen(u);
    expect((await umbenennen(u, cookie, id, "a".repeat(50))).status).toBe(200);
    expect((await umbenennen(u, cookie, id, "b".repeat(51))).status).toBe(400);
    expect((await umbenennen(u, cookie, id, "   ")).status).toBe(400);
    expect((await umbenennen(u, cookie, id, "")).status).toBe(400);
    expect((await lesen(u, cookie, id)).name).toBe("a".repeat(50));
  });

  test("eine fremde oder unbekannte Session lässt sich nicht umbenennen", async () => {
    u = await umgebungErstellen([]);
    const { cookie } = await sessionAnlegen(u);
    expect((await umbenennen(u, cookie, "00000000-0000-4000-8000-000000000000", "Name")).status).toBe(404);
  });

  test("nach einem späteren Plan bleibt der Name von Hand, auch wenn Turny einen Namen vorschlägt", async () => {
    u = await umgebungErstellen([planMitName("Volumengabe und Schlagvolumen")]);
    const { cookie, id } = await sessionAnlegen(u);
    await umbenennen(u, cookie, id, "Mein Kreislauf");
    const geplant = await u.anfrage(`/api/sessions/${id}/plan`, { cookie, methode: "POST" });
    expect(geplant.status).toBe(201);
    expect((await lesen(u, cookie, id)).name).toBe("Mein Kreislauf");
  });
});
