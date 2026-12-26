import { afterEach, expect, test } from "vitest";
import { lernzielListeSchema, sessionSchema, themenkarteSchema, weitermachenSchema } from "../src/shared/schemas";
import { personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 241: die Karten der Übersicht wie im Mockup. Eine Themenkarte zeigt die Stände der Lernziele ihres Themas, eine
// Karte unter "Weitermachen" die erledigten und alle Schritte ihrer Session.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

async function lernzieleAnlegen(umgebung: Umgebung, cookie: string, themaId: string) {
  return lernzielListeSchema.parse(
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
}

test("Themenkarten: je Thema die Stände seiner Lernziele und die angepasste Zeit, ein Thema ohne Lernziele ohne Stände, nur die eigenen Themen", async () => {
  u = await umgebungErstellen();
  const lena = await personAnmelden(u, "lena");
  const herz = await themaAnlegen(u, lena, "Herzinsuffizienz");
  const niere = await themaAnlegen(u, lena, "Niere");
  const lernziele = await lernzieleAnlegen(u, lena, herz);
  await u.anfrage(`/api/lernziele/${lernziele[0]?.id ?? ""}`, { cookie: lena, methode: "PATCH", body: { selbst: true } });
  const tom = await personAnmelden(u, "tom");
  await themaAnlegen(u, tom, "Lunge");
  // Ticket 341: die auf der Themenseite angepasste Zeit gilt auch auf der Karte.
  const angepasst = await u.anfrage(`/api/themen/${herz}`, { cookie: lena, methode: "PATCH", body: { lernzeitFaktor: 2 } });
  expect(angepasst.status).toBe(200);

  const antwort = await u.anfrage("/api/themenkarten", { cookie: lena });
  expect(antwort.status).toBe(200);
  expect(themenkarteSchema.array().parse(await antwort.json())).toEqual([
    { id: herz, name: "Herzinsuffizienz", staende: { selbst: 1, open: 1 }, lernzeitFaktor: 2 },
    { id: niere, name: "Niere", staende: {}, lernzeitFaktor: null },
  ]);
});

test("Weitermachen: eine unterbrochene Session nennt erledigte und alle Schritte", async () => {
  u = await umgebungErstellen(["plan-zwei-schritte.sse"]);
  const lena = await personAnmelden(u, "lena");
  const themaId = await themaAnlegen(u, lena, "Herzinsuffizienz");
  const lernziele = await lernzieleAnlegen(u, lena, themaId);
  const { id } = sessionSchema.parse(
    await (
      await u.anfrage("/api/sessions", {
        cookie: lena,
        body: { themaId, lernzielIds: lernziele.map((l) => l.id), schwerpunkt: "Herzinsuffizienz verstehen" },
      })
    ).json(),
  );
  await u.anfrage(`/api/sessions/${id}/plan`, { cookie: lena, methode: "POST" });
  // Ticket 173: "Kann ich" hakt den Schritt zu L1 ab.
  await u.anfrage(`/api/lernziele/${lernziele[0]?.id ?? ""}`, { cookie: lena, methode: "PATCH", body: { selbst: true } });
  await u.anfrage(`/api/sessions/${id}/unterbrechen`, { cookie: lena, methode: "POST" });

  const antwort = await u.anfrage("/api/weitermachen", { cookie: lena });
  expect(weitermachenSchema.parse(await antwort.json())).toMatchObject([
    { id, themaId, name: "Herzinsuffizienz verstehen", schritteErledigt: 1, schritte: 2, pruefungInTagen: null },
  ]);
});
