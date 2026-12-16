import { afterEach, expect, test } from "vitest";
import { lernzielListeSchema, sessionSchema, themenSessionSchema } from "../src/shared/schemas";
import { personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 167: Sessions mit Mitschriften auf der Themenseite (04-oberflaeche.md, Zeile "Themenseite"). Je Session des
// Themas Name, Stände ihrer Lernziele, Datum, Minuten und erledigte Schritte wie im Mockup. Die Minuten sind die aktiven
// Lernminuten, die die Oberfläche mit der offenen Session meldet (KI-Entscheid, siehe Ticket).

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

test("je Session des Themas Name, Datum, Minuten, Schritte und die Stände ihrer Lernziele, nur für die eigene Person", async () => {
  u = await umgebungErstellen(["plan-zwei-schritte.sse"]);
  const lena = await personAnmelden(u, "lena");
  const themaId = await themaAnlegen(u, lena, "Herzinsuffizienz");
  const lernziele = lernzielListeSchema.parse(
    await (
      await u.anfrage(`/api/themen/${themaId}/lernziele`, {
        cookie: lena,
        body: {
          lernziele: [
            { wortlaut: "den Kreislauf beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] },
            { wortlaut: "erklären, wie ACE-Hemmer wirken", denkstufe: "understand", erkennbarAn: "", grundlagen: [0] },
          ],
        },
      })
    ).json(),
  );
  const gestartet = await u.anfrage("/api/sessions", {
    cookie: lena,
    body: { themaId, lernzielIds: lernziele.map((l) => l.id), schwerpunkt: "Herzinsuffizienz verstehen" },
  });
  const { id } = sessionSchema.parse(await gestartet.json());
  await u.anfrage(`/api/sessions/${id}/plan`, { cookie: lena, methode: "POST" });
  // Eine Session ohne Thema gehört nicht auf die Themenseite.
  await u.anfrage("/api/sessions", { cookie: lena, body: { themaId: null, schwerpunkt: "EKG" } });
  await u.anfrage(`/api/lernziele/${lernziele[0]?.id ?? ""}`, { cookie: lena, methode: "PATCH", body: { selbst: true } });
  // Zwei Meldungen in derselben Minute zählen einmal. Eine fremde Person kann Lenas Session keine Minute geben.
  await u.anfrage("/api/aktivitaet", { cookie: lena, body: { lernen: true, sessionId: id } });
  await u.anfrage("/api/aktivitaet", { cookie: lena, body: { lernen: true, sessionId: id } });
  const tom = await personAnmelden(u, "tom");
  expect((await u.anfrage("/api/aktivitaet", { cookie: tom, body: { lernen: true, sessionId: id } })).status).toBe(204);

  const antwort = await u.anfrage(`/api/themen/${themaId}/sessions`, { cookie: lena });
  expect(antwort.status).toBe(200);
  const heute = new Date().toISOString().slice(0, 10);
  expect(themenSessionSchema.array().parse(await antwort.json())).toEqual([
    {
      id,
      name: "Herzinsuffizienz verstehen",
      datum: heute,
      minuten: 1,
      // Ticket 173: "Kann ich" hakt den Schritt zu L1 ab.
      schritteErledigt: 1,
      schritte: ["Der Kreislauf", "Wie ACE-Hemmer wirken"],
      staende: { selbst: 1, open: 1 },
      offen: true,
      nacherzaehlungOffen: false,
    },
  ]);
  expect((await u.anfrage(`/api/themen/${themaId}/sessions`, { cookie: tom })).status).toBe(404);
});
