import { afterEach, describe, expect, test } from "vitest";
import { lernzielListeSchema, sessionSchema } from "../src/shared/schemas";
import { personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 404: Turny gibt der Session beim Planen einen kurzen Namen, höchstens 6 Wörter. Ein Schwerpunkt, den die
// Person eingetippt hat, bleibt Name, wenn er höchstens 6 Wörter hat.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

/** Die Aufnahme "plan.sse" mit einem Namen für die Session. */
function planMitName(name: string) {
  return { datei: "plan.sse", ersetzen: { von: String.raw`{\"neueGrundlagen\"`, durch: String.raw`{\"sessionName\":\"${name}\",\"neueGrundlagen\"` } };
}

async function planen(umgebung: Umgebung, schwerpunkt: string) {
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
    await (await umgebung.anfrage("/api/sessions", { cookie, body: { themaId, schwerpunkt, lernzielIds: [ziele[1]?.id ?? ""] } })).json(),
  );
  const geplant = await umgebung.anfrage(`/api/sessions/${angelegt.id}/plan`, { cookie, methode: "POST" });
  expect(geplant.status).toBe(201);
  const gelesen = sessionSchema.parse(await (await umgebung.anfrage(`/api/sessions/${angelegt.id}`, { cookie })).json());
  return { vorher: angelegt.name, nachher: gelesen.name };
}

describe("Name der Session nach dem Planen", () => {
  test("ohne Schwerpunkt heisst die Session so, wie Turny sie nennt, statt wie das lange Lernziel", async () => {
    u = await umgebungErstellen([planMitName("Volumengabe und Schlagvolumen")]);
    const { vorher, nachher } = await planen(u, "");
    expect(vorher).toBe("Die Wirkung einer Volumengabe auf das Schlagvolumen vorhersagen");
    expect(nachher).toBe("Volumengabe und Schlagvolumen");
  });

  test("ein Schwerpunkt der Person bis 6 Wörter bleibt Name", async () => {
    u = await umgebungErstellen([planMitName("Volumengabe und Schlagvolumen")]);
    const { nachher } = await planen(u, "vor allem Medikamente");
    expect(nachher).toBe("Vor allem Medikamente");
  });

  test("ein Schwerpunkt über 6 Wörter ersetzt Turnys Name", async () => {
    u = await umgebungErstellen([planMitName("Volumengabe und Schlagvolumen")]);
    const { nachher } = await planen(u, "ich will vor allem die Medikamente bei Herzinsuffizienz verstehen");
    expect(nachher).toBe("Volumengabe und Schlagvolumen");
  });

  test("ein Name von Turny mit mehr als 6 Wörtern gilt nicht, der Code fragt einmal nach", async () => {
    u = await umgebungErstellen([planMitName("Die Wirkung einer Volumengabe auf das Schlagvolumen"), planMitName("Volumengabe und Schlagvolumen")]);
    const { nachher } = await planen(u, "");
    expect(u.api.anfragen).toHaveLength(2);
    expect(nachher).toBe("Volumengabe und Schlagvolumen");
  });
});
