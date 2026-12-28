import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { z } from "zod";
import { ichAendernSchema, ichSchema } from "../src/shared/schemas";
import { personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 40: das Fenster "Einstellungen" wie im Mockup. Neu auf dem Server sind Sprache, "Zwischenfrage beim Warten" mit
// "Erscheint nach" (04-oberflaeche.md: Standard 5 Sekunden; Mockup: 1 bis 60) und "XP anzeigen". Die übrigen Felder
// gibt es schon (hintergrund.test.ts).

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

async function ich(cookie: string) {
  return ichSchema.parse(await (await u.anfrage("/api/ich", { cookie })).json());
}

describe("Einstellungen", () => {
  test("Startwerte: Zwischenfrage an nach 5 Sekunden, XP sichtbar, Nachfrage bei Stille an", async () => {
    const cookie = await personAnmelden(u, "ida");

    expect(await ich(cookie)).toMatchObject({ zwischenfrage: true, zwischenfrageSekunden: 5, xpAnzeigen: true, nachfrageBeiStille: true, stricken: true, streakAnzeigen: true });
  });

  test("die Person ändert Sprache, Zwischenfrage, XP und Nachfrage bei Stille, sie gelten bei jedem Laden", async () => {
    const cookie = await personAnmelden(u, "lou");

    const antwort = await u.anfrage("/api/ich", {
      cookie,
      methode: "PATCH",
      body: { sprache: "en", zwischenfrage: false, zwischenfrageSekunden: 12, zusammenfassenAb: 16_000, xpAnzeigen: false, nachfrageBeiStille: false, stricken: false, kontextGetrennt: true, uebersichtAusgeblendet: ["themen", "todos"] },
    });

    expect(antwort.status).toBe(200);
    expect(await ich(cookie)).toMatchObject({
      sprache: "en",
      kontextGetrennt: true,
      // Ticket 290: die ausgeblendeten Kästen der Übersicht gelten für das Konto.
      uebersichtAusgeblendet: ["themen", "todos"],
      zwischenfrage: false,
      zwischenfrageSekunden: 12,
      zusammenfassenAb: 16_000,
      xpAnzeigen: false,
      nachfrageBeiStille: false,
      stricken: false,
    });
  });

  test("Ticket 419: Zahlen nur im Zusammenhang gilt von Anfang an, ausgeschaltet bleibt es bei jedem Laden aus", async () => {
    const cookie = await personAnmelden(u, "zahlen");
    expect((await ich(cookie)).zahlenImZusammenhang).toBe(true);

    const antwort = await u.anfrage("/api/ich", { cookie, methode: "PATCH", body: { zahlenImZusammenhang: false } });

    expect(antwort.status).toBe(200);
    expect((await ich(cookie)).zahlenImZusammenhang).toBe(false);
  });

  // Ticket 431: Faktor für die Zeitschätzung des Kontos, 0,5 bis 3 in Schritten von 0,1, Standard 1.
  test("Zeitfaktor: Standard 1, die Person stellt ihn ein, er gilt bei jedem Laden", async () => {
    const cookie = await personAnmelden(u, "zeitfaktor");
    expect((await ich(cookie)).zeitfaktor).toBe(1);

    const antwort = await u.anfrage("/api/ich", { cookie, methode: "PATCH", body: { zeitfaktor: 1.5 } });

    expect(antwort.status).toBe(200);
    expect((await ich(cookie)).zeitfaktor).toBe(1.5);
  });

  test.each([{ zeitfaktor: 0.4 }, { zeitfaktor: 3.1 }, { zeitfaktor: 1.25 }, { zeitfaktor: "2" }])("ausserhalb von 0,5 bis 3 in Schritten von 0,1 lehnt der Server ab: %o", async (body) => {
    const cookie = await personAnmelden(u, `zeitfaktor${String(Object.values(body)[0]).replace(".", "")}`);

    const antwort = await u.anfrage("/api/ich", { cookie, methode: "PATCH", body });

    expect(antwort.status).toBe(400);
    expect((await ich(cookie)).zeitfaktor).toBe(1);
  });

  // Ticket 324: "Socken anzeigen" gab 500, weil der Datenbankrolle der App das Recht auf die neue Spalte fehlte
  // (GRANT UPDATE je Spalte, siehe drizzle/0001). Der Test schaltet jeden Schalter der Einstellungen einmal um, so fällt
  // ein fehlendes Recht auch bei künftigen Schaltern auf.
  const schalter = Object.entries(ichAendernSchema.shape)
    .filter(([, feld]) => feld instanceof z.ZodOptional && feld.unwrap() instanceof z.ZodBoolean)
    .map(([name]) => name);
  test.each(schalter)("die Person schaltet %s um, der Server speichert es", async (name) => {
    const cookie = await personAnmelden(u, `schalter${name.toLowerCase()}`);
    const vorher = (await ich(cookie))[name as keyof z.infer<typeof ichSchema>];

    const antwort = await u.anfrage("/api/ich", { cookie, methode: "PATCH", body: { [name]: !vorher } });

    expect(antwort.status).toBe(200);
    expect((await ich(cookie))[name as keyof z.infer<typeof ichSchema>]).toBe(!vorher);
  });

  test.each([{ zwischenfrageSekunden: 0 }, { zwischenfrageSekunden: 61 }, { zwischenfrageSekunden: 1.5 }, { sprache: "fr" }, { zusammenfassenAb: 7999 }, { zusammenfassenAb: 170_001 }, { uebersichtAusgeblendet: ["gespraech"] }])(
    "ausserhalb von 1 bis 60 Sekunden oder einer bekannten Sprache lehnt der Server ab: %o",
    async (body) => {
      const cookie = await personAnmelden(u, `wert${String(Object.values(body)[0]).replace(".", "")}`);

      const antwort = await u.anfrage("/api/ich", { cookie, methode: "PATCH", body });

      expect(antwort.status).toBe(400);
      expect(await ich(cookie)).toMatchObject({ sprache: "de", zwischenfrageSekunden: 5 });
    },
  );
});

describe("Turnys Art, Ticket 90", () => {
  // 04-oberflaeche.md, "Einstellungen": Häkchen "Begeistert" und "Ermutigend", frei kombinierbar, dazu "Ton".
  // Ohne Häkchen und Text spricht Turny sachlich.
  test("Startwert sachlich; die Person setzt beide Häkchen und einen eigenen Text, sie gelten bei jedem Laden", async () => {
    const cookie = await personAnmelden(u, "art");
    expect(await ich(cookie)).toMatchObject({ turnyBegeistert: false, turnyErmutigend: false, turnyEigenerText: "" });

    const antwort = await u.anfrage("/api/ich", {
      cookie,
      methode: "PATCH",
      body: { turnyBegeistert: true, turnyErmutigend: true, turnyEigenerText: "  Sprich mich mit Du an. " },
    });

    expect(antwort.status).toBe(200);
    expect(await ich(cookie)).toMatchObject({ turnyBegeistert: true, turnyErmutigend: true, turnyEigenerText: "Sprich mich mit Du an." });
  });

  test("einen eigenen Text über 500 Zeichen lehnt der Server ab", async () => {
    const cookie = await personAnmelden(u, "artlang");

    const antwort = await u.anfrage("/api/ich", { cookie, methode: "PATCH", body: { turnyEigenerText: "x".repeat(501) } });

    expect(antwort.status).toBe(400);
    expect((await ich(cookie)).turnyEigenerText).toBe("");
  });
});
