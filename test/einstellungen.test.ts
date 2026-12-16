import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { ichSchema } from "../src/shared/schemas";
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

    expect(await ich(cookie)).toMatchObject({ zwischenfrage: true, zwischenfrageSekunden: 5, xpAnzeigen: true, nachfrageBeiStille: true, stricken: true });
  });

  test("die Person ändert Sprache, Zwischenfrage, XP und Nachfrage bei Stille, sie gelten bei jedem Laden", async () => {
    const cookie = await personAnmelden(u, "lou");

    const antwort = await u.anfrage("/api/ich", {
      cookie,
      methode: "PATCH",
      body: { sprache: "en", zwischenfrage: false, zwischenfrageSekunden: 12, xpAnzeigen: false, nachfrageBeiStille: false, stricken: false },
    });

    expect(antwort.status).toBe(200);
    expect(await ich(cookie)).toMatchObject({
      sprache: "en",
      zwischenfrage: false,
      zwischenfrageSekunden: 12,
      xpAnzeigen: false,
      nachfrageBeiStille: false,
      stricken: false,
    });
  });

  test.each([{ zwischenfrageSekunden: 0 }, { zwischenfrageSekunden: 61 }, { zwischenfrageSekunden: 1.5 }, { sprache: "fr" }])(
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
  // 04-oberflaeche.md, "Einstellungen": Häkchen "Begeistert" und "Ermutigend", frei kombinierbar, dazu "Eigener Text".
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
