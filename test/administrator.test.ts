import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { alsPerson } from "../src/server/db/client";
import { modellwahl as modellwahlTabelle, person } from "../src/server/db/schema";
import { gatewayMitWahl, kostenlimitAusDatenbank, verbrauchInDatenbank, type Auftrag } from "../src/server/gateway";
import { administratorMachen, kontoAnlegen } from "../src/server/konto";
import { modellwahlErstellen } from "../src/server/modellwahl";
import { ichSchema, modellseiteSchema } from "../src/shared/schemas";
import { wiedergabe } from "../scripts/aufnahme";
import { cookieAus, personAnmelden, TESTKATALOG, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 50: Die Rolle Administrator und ihre Seite, auf der sie das gute und das günstige Modell wählt (ADR 0007).

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

async function istAdministrator(cookie: string): Promise<boolean> {
  const antwort = await u.anfrage("/api/ich", { cookie });
  return ichSchema.parse(await antwort.json()).administrator;
}

describe("Rolle Administrator", () => {
  test("ein neues Konto ist kein Administrator", async () => {
    const cookie = await personAnmelden(u, "nora");

    expect(await istAdministrator(cookie)).toBe(false);
  });

  test("konto:anlegen legt ein Konto als Administrator an", async () => {
    await kontoAnlegen(u.auth, { benutzername: "ada", startpasswort: "start-passwort-a", administrator: true });
    const login = await u.anfrage("/api/auth/sign-in/username", { body: { username: "ada", password: "start-passwort-a" } });

    expect(await istAdministrator(cookieAus(login))).toBe(true);
  });

  test("ein bestehendes Konto wird zum Administrator", async () => {
    const cookie = await personAnmelden(u, "bea");

    await administratorMachen(u.auth, "Bea");

    expect(await istAdministrator(cookie)).toBe(true);
  });

  test("einen unbekannten Benutzernamen macht niemand zum Administrator", async () => {
    await expect(administratorMachen(u.auth, "niemand")).rejects.toThrow("Kein Konto mit Benutzername niemand");
  });
});

async function administratorAnmelden(benutzername: string): Promise<string> {
  const cookie = await personAnmelden(u, benutzername);
  await administratorMachen(u.auth, benutzername);
  return cookie;
}

describe("Nur der Administrator erreicht die Seite Modelle", () => {
  test("andere bekommen 403 auf Seite und Schnittstelle", async () => {
    const cookie = await personAnmelden(u, "otto");
    const gut = { anbieter: "anthropic", modell: "claude-sonnet-5-5" };

    expect((await u.anfrage("/admin", { cookie })).status).toBe(403);
    expect((await u.anfrage("/api/admin/modelle", { cookie })).status).toBe(403);
    expect((await u.anfrage("/api/admin/rolle", { cookie })).status).toBe(403);
    const speichern = await u.anfrage("/api/admin/modelle", { cookie, methode: "PUT", body: { gut, guenstig: gut } });
    expect(speichern.status).toBe(403);
    expect(await speichern.json()).toMatchObject({ code: "kein_administrator" });
  });

  test("ohne Anmeldung antwortet /admin wie jede andere Seite, die Oberfläche zeigt dort die Anmeldung", async () => {
    const startseite = await u.anfrage("/");

    expect((await u.anfrage("/admin")).status).toBe(startseite.status);
    expect((await u.anfrage("/api/admin/modelle")).status).toBe(401);
  });

  test("der Administrator bekommt die Seite und die Auswahl", async () => {
    const cookie = await administratorAnmelden("carla");

    expect((await u.anfrage("/admin", { cookie })).status).toBe((await u.anfrage("/", { cookie })).status);
    expect((await u.anfrage("/api/admin/modelle", { cookie })).status).toBe(200);
    expect((await u.anfrage("/api/admin/rolle", { cookie })).status).toBe(204);
  });
});

describe("Auswahllisten der Seite Modelle", () => {
  test("nur Anbieter mit Schlüssel, nur Modelle mit Preis und nötigen Fähigkeiten, je mit Preis pro Million Tokens", async () => {
    const cookie = await administratorAnmelden("dora");

    const seite = modellseiteSchema.parse(await (await u.anfrage("/api/admin/modelle", { cookie })).json());

    // Die Testumgebung hat Schlüssel für Anthropic und OpenRouter, nicht für OpenAI, Mistral und Google.
    expect(seite.auswahl.gut.map((a) => a.anbieter)).toEqual(["anthropic", "openrouter"]);
    expect(seite.auswahl.guenstig.map((a) => a.anbieter)).toEqual(["anthropic", "openrouter"]);
    // Ohne Preis fällt openrouter/auto weg. Die beiden Nemotron-Modelle lesen keine Bilder und stehen darum am Schluss (Ticket 264).
    expect(seite.auswahl.gut[1]?.modelle.map((m) => m.id)).toEqual([
      "anthropic/claude-opus-5.5",
      "anthropic/claude-sonnet-5.5",
      "anthropic/claude-haiku-5.5",
      "qwen/qwen3.7-flash",
      "nvidia/nemotron-3.5-lightning",
      "nvidia/nemotron-3.5-lightning:free",
    ]);
    expect(seite.auswahl.guenstig[1]?.modelle.map((m) => m.id)).not.toContain("nvidia/nemotron-3.5-lightning");
    expect(seite.auswahl.gut[0]?.modelle).toContainEqual({ id: "claude-opus-5-5", name: expect.any(String) as string, eingabe: 4, ausgabe: 20, bilder: true });
  });

  // Ticket 288: Je Anbieter ein Block mit Schlüssel und Modellen. Modelle ohne Schlüssel sind sichtbar, aber nicht wählbar.
  test("nennt die Modelle jedes Anbieters, auch ohne Schlüssel, die Auswahl bleibt bei den Anbietern mit Schlüssel", async () => {
    const cookie = await administratorAnmelden("dana");

    const seite = modellseiteSchema.parse(await (await u.anfrage("/api/admin/modelle", { cookie })).json());

    expect(seite.modelle.map((a) => a.anbieter)).toEqual(["anthropic", "openai", "mistral", "google", "openrouter"]);
    expect(seite.modelle[0]?.gut).toEqual(seite.auswahl.gut[0]?.modelle);
    expect(seite.modelle[4]?.guenstig).toEqual(seite.auswahl.guenstig[1]?.modelle);
    expect(seite.modelle[3]?.gut.map((m) => m.id)).toContain("gemini-flash-latest");
    expect(seite.auswahl.gut.map((a) => a.anbieter)).toEqual(["anthropic", "openrouter"]);
  });

  test("nennt neben den Sprachmodellen die festen Preise von Cohere für Embeddings und Reranker (Ticket 158)", async () => {
    const cookie = await administratorAnmelden("ella");

    const seite = modellseiteSchema.parse(await (await u.anfrage("/api/admin/modelle", { cookie })).json());

    expect(seite.festpreise).toEqual([
      { aufgabe: "embeddings", anbieter: "cohere", modell: "embed-v5.0-fast", eingabe: 0.08 },
      { aufgabe: "reranker", anbieter: "cohere", modell: "rerank-v5.0-fast", eingabe: 0.02 },
    ]);
  });

  test("das günstige Modell braucht nur Bildeingabe, das gute dazu Werkzeugaufrufe", async () => {
    const umgebung = { GOOGLE_GENERATIVE_AI_API_KEY: "google-test", TURNY_ANBIETER: "google", TURNY_MODELL: "gemini-flash-latest" };
    const modellwahl = modellwahlErstellen({ db: u.db, umgebung, katalog: TESTKATALOG });
    const bildmodell = { anbieter: "google", modell: "gemini-3.1-flash-image" };

    const seite = await modellwahl.seite();

    expect(seite.auswahl.gut[0]?.modelle.map((m) => m.id)).toEqual(["gemini-flash-latest"]);
    expect(seite.auswahl.guenstig[0]?.modelle.map((m) => m.id)).toEqual(["gemini-flash-latest", "gemini-3.1-flash-image"]);
    await expect(modellwahl.speichern("niemand", { gut: bildmodell, guenstig: bildmodell })).rejects.toThrow("Gutes Modell: gemini-3.1-flash-image");
  });

  test("ohne gespeicherte Wahl zeigt die Seite die Startwerte aus .env", async () => {
    const seite = await u.modellwahl.seite();

    expect(seite.wahl).toEqual({
      gut: { anbieter: "anthropic", modell: "claude-opus-5-5" },
      guenstig: { anbieter: "anthropic", modell: "claude-opus-5-5" },
    });
  });
});

describe("Wahl speichern", () => {
  const sonnet = { anbieter: "openrouter", modell: "anthropic/claude-sonnet-5.5" };
  const haiku = { anbieter: "anthropic", modell: "claude-haiku-5-5" };

  async function speichern(cookie: string, gut: object, guenstig: object = haiku): Promise<Response> {
    return u.anfrage("/api/admin/modelle", { cookie, methode: "PUT", body: { gut, guenstig } });
  }

  let nr = 0;

  test.each([
    ["ein Modell ohne Preis", { anbieter: "openrouter", modell: "openrouter/auto" }, "nennt der Modellkatalog keinen Preis"],
    ["einen Anbieter ohne Schlüssel", { anbieter: "openai", modell: "gpt-5.6" }, "OPENAI_API_KEY fehlt"],
    ["ein Modell, das der Katalog nicht kennt", { anbieter: "anthropic", modell: "mein-modell" }, "keinen Preis"],
    ["einen unbekannten Anbieter", { anbieter: "acme", modell: "x" }, "Anbieter acme ist unbekannt"],
  ])("der Server lehnt %s mit Meldung ab und speichert nichts", async (_fall, gut, meldung) => {
    const cookie = await administratorAnmelden(`erik${String(++nr)}`);
    const vorher = await u.modellwahl.seite();

    const antwort = await speichern(cookie, gut);

    expect(antwort.status).toBe(400);
    const fehler = (await antwort.json()) as { code: string; meldung: string };
    expect(fehler.code).toBe("ungueltige_wahl");
    expect(fehler.meldung).toContain("Gutes Modell");
    expect(fehler.meldung).toContain(meldung);
    expect((await u.modellwahl.seite()).wahl).toEqual(vorher.wahl);
  });

  test("das günstige Modell braucht Bildeingabe, das gute nicht (Ticket 264)", async () => {
    const cookie = await administratorAnmelden("wanda");
    const ohneBilder = { anbieter: "openrouter", modell: "nvidia/nemotron-3.5-lightning" };

    const antwort = await speichern(cookie, ohneBilder, ohneBilder);

    expect(antwort.status).toBe(400);
    const { meldung } = (await antwort.json()) as { meldung: string };
    expect(meldung).toContain("Günstiges Modell");
    expect(meldung).toContain("nicht die Fähigkeiten");
  });

  test("auch das günstige Modell wird geprüft", async () => {
    const cookie = await administratorAnmelden("frida");

    const antwort = await speichern(cookie, sonnet, { anbieter: "openrouter", modell: "openrouter/auto" });

    expect(antwort.status).toBe(400);
    expect(((await antwort.json()) as { meldung: string }).meldung).toMatch(/^Günstiges Modell: /);
  });

  test("eine gültige Wahl liegt danach in der Datenbank und gilt auch nach einem Neustart", async () => {
    const cookie = await administratorAnmelden("greta");

    const antwort = await speichern(cookie, sonnet, haiku);

    expect(antwort.status).toBe(200);
    expect(modellseiteSchema.parse(await antwort.json()).wahl).toEqual({ gut: sonnet, guenstig: haiku });
    u = await u.neustarten();
    expect((await u.modellwahl.seite()).wahl).toEqual({ gut: sonnet, guenstig: haiku });
  });
});

describe("Das Gateway nutzt die Wahl beim nächsten Aufruf", () => {
  test("ohne Neustart antwortet nach dem Speichern das neu gewählte Modell", async () => {
    const api = wiedergabe(["hallo.sse", "openrouter/hallo.sse"]);
    const gateway = gatewayMitWahl({
      zugang: () => u.modellwahl.zugang("gut"),
      fetch: api.fetch,
      katalog: TESTKATALOG,
      protokoll: verbrauchInDatenbank(u.db),
      kostenlimit: kostenlimitAusDatenbank(u.db, { startwert: 1000, zeitzone: "Europe/Zurich" }),
    });
    const { personId } = await kontoAnlegen(u.auth, { benutzername: "hanna", startpasswort: "start-passwort-h" });
    const auftrag: Auftrag = { personId, zweck: "gespraech", regeln: "Regeln", rahmen: "", verlauf: [{ rolle: "person", text: "Hallo" }] };
    const cookie = await administratorAnmelden("ida");
    const gut = { anbieter: "anthropic", modell: "claude-opus-5-5" };
    await u.anfrage("/api/admin/modelle", { cookie, methode: "PUT", body: { gut, guenstig: gut } });

    await gateway.antworten(auftrag, () => Promise.resolve());
    const sonnet = { anbieter: "openrouter", modell: "anthropic/claude-sonnet-5.5" };
    await u.anfrage("/api/admin/modelle", { cookie, methode: "PUT", body: { gut: sonnet, guenstig: gut } });
    await gateway.antworten(auftrag, () => Promise.resolve());

    expect(api.anfragen).toMatchObject([{ model: "claude-opus-5-5" }, { model: "anthropic/claude-sonnet-5.5" }]);
  });
});

describe("Rechte in der Datenbank", () => {
  test("eine Person kann sich nicht selbst zum Administrator machen", async () => {
    const { personId } = await kontoAnlegen(u.auth, { benutzername: "jan", startpasswort: "start-passwort-j" });

    await expect(
      alsPerson(u.db, personId, (tx) => tx.update(person).set({ administrator: true }).where(eq(person.id, personId))),
    ).rejects.toMatchObject({ cause: { message: "permission denied for table person" } });
  });

  test("PATCH /api/ich setzt die Rolle nicht", async () => {
    const cookie = await personAnmelden(u, "ivo");

    await u.anfrage("/api/ich", { cookie, methode: "PATCH", body: { hintergrund: "Hintergrund", administrator: true } });

    expect(await istAdministrator(cookie)).toBe(false);
  });

  test("auch über update-user von Better Auth macht sich niemand zum Administrator", async () => {
    // Der Webserver leitet nur die Wege zur Anmeldung an Better Auth weiter. Better Auth selbst nimmt die Spalte mit
    // `input: false` aus keiner Anfrage an.
    const cookie = await personAnmelden(u, "jule");

    const antwort = await u.anfrage("/api/auth/update-user", { cookie, body: { administrator: true } });

    expect(antwort.ok).toBe(false);
    expect(await istAdministrator(cookie)).toBe(false);
  });

  const wahl = { art: "gut", anbieter: "anthropic", modell: "claude-haiku-5-5" } as const;

  test("eine Person ohne Rolle schreibt nicht direkt in modellwahl, die Datenbank weist sie ab", async () => {
    const { personId } = await kontoAnlegen(u.auth, { benutzername: "kai", startpasswort: "start-passwort-k" });

    await expect(alsPerson(u.db, personId, (tx) => tx.insert(modellwahlTabelle).values(wahl))).rejects.toMatchObject({
      cause: { message: 'new row violates row-level security policy for table "modellwahl"' },
    });
  });

  test("eine Person ohne Rolle ändert eine gespeicherte Wahl nicht", async () => {
    const { personId: adminId } = await kontoAnlegen(u.auth, { benutzername: "lia", startpasswort: "start-passwort-l", administrator: true });
    await alsPerson(u.db, adminId, (tx) => tx.insert(modellwahlTabelle).values(wahl).onConflictDoNothing());
    const { personId } = await kontoAnlegen(u.auth, { benutzername: "mia", startpasswort: "start-passwort-m" });

    const geaendert = await alsPerson(u.db, personId, (tx) =>
      tx.update(modellwahlTabelle).set({ modell: "claude-opus-5-5" }).returning({ art: modellwahlTabelle.art }),
    );

    expect(geaendert).toEqual([]);
  });

  test("ohne Person schreibt niemand in modellwahl", async () => {
    await expect(u.db.pool.query("INSERT INTO modellwahl (art, anbieter, modell) VALUES ('guenstig', 'anthropic', 'x')")).rejects.toThrow(
      'new row violates row-level security policy for table "modellwahl"',
    );
  });

  test("der Administrator schreibt direkt in modellwahl, jede Person liest die Wahl", async () => {
    const { personId: adminId } = await kontoAnlegen(u.auth, { benutzername: "nils", startpasswort: "start-passwort-n", administrator: true });
    const opus = { ...wahl, modell: "claude-opus-5-5" };

    await alsPerson(u.db, adminId, (tx) =>
      tx.insert(modellwahlTabelle).values(opus).onConflictDoUpdate({ target: modellwahlTabelle.art, set: { modell: opus.modell } }),
    );

    const { rows } = await u.db.pool.query<{ modell: string }>("SELECT modell FROM modellwahl WHERE art = 'gut'");
    expect(rows).toEqual([{ modell: "claude-opus-5-5" }]);
  });
});

describe("Startwerte aus .env", () => {
  test("ohne gespeicherte Wahl gelten TURNY_*, mit gespeicherter Wahl die Wahl", async () => {
    const frisch = await umgebungErstellen();
    try {
      const umgebung = {
        OPENROUTER_API_KEY: "sk-or-test",
        TURNY_ANBIETER: "openrouter",
        TURNY_MODELL: "anthropic/claude-opus-5.5",
        TURNY_MODELL_GUENSTIG: "qwen/qwen3.7-flash",
      };
      const modellwahl = modellwahlErstellen({ db: frisch.db, umgebung, katalog: TESTKATALOG });

      expect(await modellwahl.zugang("gut")).toEqual({ anbieter: "openrouter", modell: "anthropic/claude-opus-5.5", schluessel: "sk-or-test" });
      expect(await modellwahl.zugang("guenstig")).toMatchObject({ anbieter: "openrouter", modell: "qwen/qwen3.7-flash" });

      const haiku = { anbieter: "openrouter", modell: "anthropic/claude-haiku-5.5" };
      const { personId } = await kontoAnlegen(frisch.auth, { benutzername: "olga", startpasswort: "start-passwort-o", administrator: true });
      await modellwahl.speichern(personId, { gut: haiku, guenstig: haiku });

      expect(await modellwahl.zugang("gut")).toMatchObject({ modell: "anthropic/claude-haiku-5.5" });
      expect(await modellwahl.zugang("guenstig")).toMatchObject({ modell: "anthropic/claude-haiku-5.5" });
    } finally {
      await frisch.schliessen();
    }
  });
});
