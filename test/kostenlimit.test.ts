import { afterEach, describe, expect, test } from "vitest";
import { verbrauchLesen, type Preis } from "../src/server/gateway";
import { kontoAnlegen, kostenlimitSetzen } from "../src/server/konto";
import { verlaufSchema } from "../src/shared/schemas";
import { alleEreignisse, personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";

// Kostenlimit pro Woche, siehe 01-architektur.md, "Modell-Gateway", und S11 in 06-offene-punkte.md.
// Die Umgebung rechnet mit dem Preis von Claude Opus 5.5: 4 Dollar Eingabe, 5 Cache-Schreiben, 0.20 Cache-Lesen,
// 20 Ausgabe, je Million Tokens. Die Aufnahme hallo.sse kostet damit 12·4 + 1530·5 + 14·20 = 7978 Millionstel Dollar,
// weiter.sse 31·4 + 1530·0.2 + 17·20 = 770 Millionstel Dollar.

let u: Umgebung;
afterEach(async () => {
  await u.schliessen();
});

describe("Kostenlimit pro Woche", () => {
  test("S11: Session, Neustart, weiter bis zum Limit. Danach geht kein Auftrag mehr an die API, und die Person sieht eine Meldung", async () => {
    const vorher = await umgebungErstellen(["hallo.sse"], undefined, { startwert: 0.008 });
    const cookie = await personAnmelden(vorher, "sina");
    await alleEreignisse(await vorher.anfrage("/api/turny", { cookie, body: { text: "Hallo" } }));

    u = await vorher.neustarten(["weiter.sse", "hallo.sse"]);
    // 0.007978 Dollar, noch unter dem Limit: Turny antwortet. Danach 0.008748 Dollar, das Limit ist erreicht.
    const zweiter = await alleEreignisse(await u.anfrage("/api/turny", { cookie, body: { text: "Ich lerne Herzinsuffizienz" } }));
    const dritter = await alleEreignisse(await u.anfrage("/api/turny", { cookie, body: { text: "Und weiter?" } }));

    expect(zweiter.at(-1)).toMatchObject({ art: "fertig" });
    expect(dritter).toEqual([{ art: "pausiert", bis: expect.any(String) as unknown }]);
    expect(u.api.anfragen).toHaveLength(1);
  });

  test("Turny pausiert bis Montag 00:00 in der Zeitzone der Konfiguration", async () => {
    // Mittwoch, 9. Dezember 2026, 12:00 in Zürich. Die nächste Woche beginnt Montag, 14. Dezember, 00:00 in Zürich.
    u = await umgebungErstellen([], undefined, { startwert: 0, jetzt: () => new Date("2026-12-09T11:00:00Z") });
    const cookie = await personAnmelden(u, "timo");

    const ereignisse = await alleEreignisse(await u.anfrage("/api/turny", { cookie, body: { text: "Hallo" } }));

    expect(ereignisse).toEqual([{ art: "pausiert", bis: "2026-12-13T23:00:00.000Z" }]);
  });

  test("mit Beginn der neuen Woche antwortet Turny wieder", async () => {
    let jetzt = new Date("2026-12-13T22:30:00Z"); // Sonntag, 23:30 in Zürich
    u = await umgebungErstellen(["hallo.sse", "weiter.sse"], undefined, { startwert: 0.005, jetzt: () => jetzt });
    const cookie = await personAnmelden(u, "uwe");
    await alleEreignisse(await u.anfrage("/api/turny", { cookie, body: { text: "Hallo" } }));

    jetzt = new Date("2026-12-13T22:59:59Z");
    const sonntag = await alleEreignisse(await u.anfrage("/api/turny", { cookie, body: { text: "Noch da?" } }));
    jetzt = new Date("2026-12-13T23:00:00Z"); // Montag, 00:00 in Zürich
    const montag = await alleEreignisse(await u.anfrage("/api/turny", { cookie, body: { text: "Ich lerne Herzinsuffizienz" } }));

    expect(sonntag).toEqual([{ art: "pausiert", bis: "2026-12-13T23:00:00.000Z" }]);
    expect(montag.at(-1)).toMatchObject({ art: "fertig" });
  });

  test("das Limit gilt pro Person: Erreicht eine es, antwortet Turny der anderen weiter", async () => {
    u = await umgebungErstellen(["hallo.sse", "hallo.sse"], undefined, { startwert: 0.005 });
    const anna = await personAnmelden(u, "anna");
    const beat = await personAnmelden(u, "beat");
    await alleEreignisse(await u.anfrage("/api/turny", { cookie: anna, body: { text: "Hallo" } }));

    const annaWieder = await alleEreignisse(await u.anfrage("/api/turny", { cookie: anna, body: { text: "Hallo?" } }));
    const beatZuerst = await alleEreignisse(await u.anfrage("/api/turny", { cookie: beat, body: { text: "Hallo" } }));

    expect(annaWieder).toEqual([{ art: "pausiert", bis: expect.any(String) as unknown }]);
    expect(beatZuerst.at(-1)).toMatchObject({ art: "fertig" });
  });

  test("ein eigenes Limit der Person ersetzt den Startwert, ohne eigenes gilt wieder der Startwert", async () => {
    u = await umgebungErstellen(["hallo.sse", "weiter.sse"], undefined, { startwert: 0.005 });
    const cookie = await personAnmelden(u, "carla");
    await alleEreignisse(await u.anfrage("/api/turny", { cookie, body: { text: "Hallo" } }));

    await kostenlimitSetzen(u.auth, "carla", 0.01);
    const hoeher = await alleEreignisse(await u.anfrage("/api/turny", { cookie, body: { text: "Ich lerne Herzinsuffizienz" } }));
    await kostenlimitSetzen(u.auth, "carla", null);
    const zurueck = await alleEreignisse(await u.anfrage("/api/turny", { cookie, body: { text: "Und weiter?" } }));

    expect(hoeher.at(-1)).toMatchObject({ art: "fertig" });
    expect(zurueck).toEqual([{ art: "pausiert", bis: expect.any(String) as unknown }]);
  });

  test("die Nachricht der Person bleibt gespeichert, auch wenn Turny pausiert", async () => {
    u = await umgebungErstellen([], undefined, { startwert: 0 });
    const cookie = await personAnmelden(u, "dora");

    await alleEreignisse(await u.anfrage("/api/turny", { cookie, body: { text: "Hallo" } }));
    const verlauf = verlaufSchema.parse(await (await u.anfrage("/api/turny/verlauf", { cookie })).json());

    expect(verlauf.map(({ rolle, text }) => ({ rolle, text }))).toEqual([{ rolle: "person", text: "Hallo" }]);
  });
});

// Preise aus dem Modellkatalog, Ticket 56. Das Gateway fragt den Katalog bei jedem Aufruf.

describe("Preis aus dem Modellkatalog", () => {
  const OPUS: Preis = { eingabe: 4, ausgabe: 20, cacheGelesen: 0.2, cacheGeschrieben: 5, stufen: [] };

  test("ein neuer Preis im Katalog gilt ab dem nächsten Aufruf, ohne Neustart", async () => {
    let preis = OPUS;
    u = await umgebungErstellen(["hallo.sse", "hallo.sse"], undefined, { katalog: { preis: () => preis } });
    const { personId } = await kontoAnlegen(u.auth, { benutzername: "emil", startpasswort: "start-passwort-k" });
    const auftrag = { personId, zweck: "gespraech", regeln: "Regeln", rahmen: "", verlauf: [{ rolle: "person", text: "Hallo" }] } as const;

    await u.gateway.antworten({ ...auftrag, verlauf: [...auftrag.verlauf] }, () => Promise.resolve());
    preis = { eingabe: 8, ausgabe: 40, cacheGelesen: 0.4, cacheGeschrieben: 10, stufen: [] };
    await u.gateway.antworten({ ...auftrag, verlauf: [...auftrag.verlauf] }, () => Promise.resolve());

    // hallo.sse: 12·4 + 1530·5 + 14·20 = 7978 Millionstel Dollar, mit doppeltem Preis das Doppelte.
    const kosten = (await verbrauchLesen(u.db, personId)).map((v) => v.kostenDollar);
    expect(kosten[0]).toBeCloseTo(0.007978, 10);
    expect(kosten[1]).toBeCloseTo(0.015956, 10);
  });

  test("nennt der Katalog keinen Preis mehr, geht kein Aufruf an den Anbieter", async () => {
    u = await umgebungErstellen(["hallo.sse"], undefined, { katalog: { preis: () => undefined } });
    const cookie = await personAnmelden(u, "fritz");

    const ereignisse = await alleEreignisse(await u.anfrage("/api/turny", { cookie, body: { text: "Hallo" } }));

    expect(ereignisse.at(-1)).toMatchObject({ art: "fehler" });
    expect(u.api.anfragen).toHaveLength(0);
  });
});
