import type { Locator, Page } from "@playwright/test";
import type { DienstschluesselStand, Entscheidermodelle, Modellzugang } from "../src/shared/schemas";
import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 51: eigener Schlüssel für die Sprachmodelle, ADR 0007. Seit Ticket 332 in der Tafel "Sprachmodell" unter dem Weg
// einer Eingabe, mit der Wahl der Verwaltung als Standard. Der Prüfaufruf beim Speichern ginge an einen echten Anbieter;
// die Tests beantworten PUT /api/modellzugang darum selbst. Löschen läuft über den echten Server.

async function oeffnen(page: Page) {
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: de["einstellungen.titel"] }).click();
  const fenster = page.getByRole("dialog", { name: de["einstellungen.titel"] });
  await expect(fenster).toBeVisible();
  await fenster.getByRole("navigation").getByRole("button", { name: de["einstellungen.bereich_schluessel"], exact: true }).click();
  return fenster;
}

/** Die Tafel der Station "Sprachmodell", ihr Formular heisst wie die Station. */
const tafel = (fenster: Locator) => fenster.getByRole("form", { name: de["modelle.station.sprach.name"], exact: true });
const speichern = (fenster: Locator) => tafel(fenster).getByRole("button", { name: de["modellzugang.speichern"] });

test("ohne eigenen Schlüssel gilt die Wahl der Verwaltung, gesperrt; jede Station hat eine Tafel", async ({ person: { page } }) => {
  const fenster = await oeffnen(page);
  const weg = fenster.getByRole("group", { name: de["modelle.weg.titel"] });
  await expect(weg).toBeVisible();
  // Kein Monitoring in den Einstellungen.
  await expect(fenster.getByText(de["modelle.menue.monitoring"])).toHaveCount(0);

  const standard = ((await (await page.request.get("/api/modellzugang")).json()) as Modellzugang).standard;
  expect(standard).not.toBeNull();
  const gut = tafel(fenster).getByRole("button", { name: de["modelle.sprach.gut"] });
  await expect(gut).toBeDisabled();
  await expect(gut).toContainText(standard?.gut.name ?? "");
  await expect(tafel(fenster).getByText(de["modellzugang.freigeben"])).toBeVisible();

  // Erst ein eingegebener Schlüssel gibt die Wahl frei.
  await tafel(fenster).getByLabel(de["modellzugang.schluessel"]).fill("sk-test-1234");
  await expect(gut).toBeEnabled();
  await expect(tafel(fenster).getByText(de["modellzugang.freigeben"])).toHaveCount(0);

  for (const station of ["deepgram", "typesafe", "cohere", "tavily"] as const) {
    await weg.getByRole("button", { name: de[`modelle.station.${station}.name`] }).click();
    await expect(fenster.getByRole("region", { name: de[`modelle.station.${station}.name`] })).toBeVisible();
  }
  await page.screenshot({ path: test.info().outputPath("weg.png") });
});

test("mit eigenem Schlüssel: Hinweis vor dem Speichern, danach nur die letzten vier Zeichen, Zurück zum Standard löscht ihn", async ({ person: { page } }) => {
  const fenster = await oeffnen(page);
  const modell = tafel(fenster);
  // Ticket 284: Die Tafel sagt, welcher Schlüssel gilt.
  await expect(modell.getByText(de["schluessel.gilt_vorgabe"])).toBeVisible();

  const anbieter = modell.getByRole("combobox", { name: de["modelle.anbieter"] });
  await expect(anbieter.locator("option")).toHaveText(["Anthropic", "OpenAI", "Mistral", "Google", "OpenRouter"]);
  await modell.getByLabel(de["modellzugang.schluessel"]).fill("sk-or-geheim-1234");
  await anbieter.selectOption("openrouter");
  // Ticket 331: Ein Modell ohne bekannten Preis steht ohne Preiszeile in der Liste.
  await modell.getByRole("button", { name: de["modelle.sprach.gut"] }).click();
  const liste = fenster.getByRole("listbox", { name: de["modelle.sprach.gut"] });
  await expect(liste.getByRole("option").filter({ hasNot: page.locator(".klein") })).not.toHaveCount(0);
  await fenster.getByRole("combobox", { name: de["modellwahl.suchen"] }).press("Escape");
  await expect(fenster.getByText(de["modellzugang.hinweis"].replaceAll("{anbieter}", "OpenRouter"))).toBeVisible();

  let gesendet: unknown = null;
  await page.route("/api/modellzugang", async (route) => {
    if (route.request().method() !== "PUT") return route.fallback();
    gesendet = route.request().postDataJSON();
    const echt = (await (await page.request.get("/api/modellzugang")).json()) as Modellzugang;
    const antwort: Modellzugang = {
      ...echt,
      stand: { modus: "eigenerSchluessel", anbieter: "openrouter", gut: "anthropic/claude-opus-5.5", guenstig: null, endung: "1234" },
    };
    return route.fulfill({ json: antwort });
  });
  await speichern(fenster).click();

  expect(gesendet).toMatchObject({ anbieter: "openrouter", guenstig: null, schluessel: "sk-or-geheim-1234" });
  await expect(fenster.getByText(de["modellzugang.gespeichert_endung"].replace("{endung}", "1234"))).toBeVisible();
  await expect(modell.getByLabel(de["modellzugang.schluessel"])).toHaveValue("");
  await expect(fenster.getByText("sk-or-geheim")).toHaveCount(0);
  await expect(modell.getByText(de["schluessel.gilt_eigener"])).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("eigener.png") });

  await modell.getByRole("button", { name: de["modellzugang.standard"] }).click();
  await fenster.getByRole("group", { name: de["modellzugang.loeschen"] }).getByRole("button", { name: de["modellzugang.loeschen"] }).click();

  await expect(fenster.getByText(de["modellzugang.gespeichert_endung"].replace("{endung}", "1234"))).toHaveCount(0);
  await expect(modell.getByText(de["schluessel.gilt_vorgabe"])).toBeVisible();
  await expect(modell.getByRole("button", { name: de["modelle.sprach.gut"] })).toBeDisabled();
  await page.screenshot({ path: test.info().outputPath("vorgabe.png") });
});

test("lehnt der Anbieter ab, zeigt die Tafel den Grund und es gilt weiter die Wahl der Verwaltung", async ({ person: { page } }) => {
  await page.route("/api/modellzugang", (route) =>
    route.request().method() === "PUT"
      ? route.fulfill({ status: 400, json: { code: "schluessel_abgelehnt", meldung: "anthropic lehnt Schlüssel oder Modell ab: invalid x-api-key" } })
      : route.fallback(),
  );
  const fenster = await oeffnen(page);
  await tafel(fenster).getByLabel(de["modellzugang.schluessel"]).fill("sk-falsch");
  await speichern(fenster).click();

  await expect(fenster.getByText("invalid x-api-key")).toBeVisible();
  expect(((await (await page.request.get("/api/modellzugang")).json()) as Modellzugang).stand).toEqual({ modus: "turned" });
});

// Ticket 287: Auch der eigene Schlüssel wird erst nach einer Rückfrage ersetzt. "Abbrechen" schickt nichts ab.
test("ein neuer eigener Schlüssel ersetzt den gespeicherten erst nach der Rückfrage", async ({ person: { page } }) => {
  const gesendet: unknown[] = [];
  await page.route("/api/modellzugang", async (route) => {
    if (route.request().method() !== "PUT") return route.fallback();
    const body = route.request().postDataJSON() as { anbieter: "anthropic"; gut: string; schluessel: string };
    gesendet.push(body);
    const echt = (await (await page.request.get("/api/modellzugang")).json()) as Modellzugang;
    return route.fulfill({
      json: { ...echt, stand: { modus: "eigenerSchluessel", anbieter: body.anbieter, gut: body.gut, guenstig: null, endung: body.schluessel.slice(-4) } },
    });
  });
  const fenster = await oeffnen(page);
  const feld = tafel(fenster).getByLabel(de["modellzugang.schluessel"]);
  const frage = fenster.getByRole("group", { name: de["modellzugang.ersetzen"] });
  await feld.fill("sk-ant-erster-aaaa");
  await speichern(fenster).click();
  await expect(fenster.getByText(de["modellzugang.gespeichert_endung"].replace("{endung}", "aaaa"))).toBeVisible();

  await feld.fill("sk-ant-zweiter-bbbb");
  await speichern(fenster).click();
  await expect(frage.getByText(de["modellzugang.ersetzen_frage"])).toBeVisible();
  await frage.getByRole("button", { name: de["einstellungen.abbrechen"] }).click();
  await expect(frage).toHaveCount(0);
  expect(gesendet).toHaveLength(1);

  await speichern(fenster).click();
  await frage.getByRole("button", { name: de["modellzugang.ersetzen"] }).click();

  await expect(fenster.getByText(de["modellzugang.gespeichert_endung"].replace("{endung}", "bbbb"))).toBeVisible();
  expect(gesendet).toHaveLength(2);
});

// Ticket 683. OpenRouter ist nachgestellt, der Weg vom Server dorthin steht in test/jev-schluessel.test.ts.
test("Entscheider: über OpenRouter ein kostenloses Modell wählen und speichern", async ({ person: { page } }) => {
  await page.route("/api/entscheidermodelle", (route) =>
    route.fulfill({
      json: {
        modelle: [
          { id: "perplexity/pplx-decider-v1.3:free", name: "Perplexity: pplx-decider v1.3 (free)", eingabeDollar: 0, gratis: true, bilder: true },
          { id: "liquid/d1.3", name: "Liquid: D1.3", eingabeDollar: 0.02, gratis: false, bilder: true },
        ],
      } satisfies Entscheidermodelle,
    }),
  );
  let gesendet: unknown = null;
  await page.route("/api/dienstschluessel/typesafe", async (route) => {
    gesendet = route.request().postDataJSON();
    const echt = (await (await page.request.get("/api/dienstschluessel")).json()) as DienstschluesselStand;
    return route.fulfill({ json: { ...echt, typesafe: { endung: "1234", modell: "perplexity/pplx-decider-v1.3:free" } } });
  });
  const fenster = await oeffnen(page);
  await fenster.getByRole("group", { name: de["modelle.weg.titel"] }).getByRole("button", { name: de["modelle.station.typesafe.name"] }).click();
  const entscheider = fenster.getByRole("region", { name: de["modelle.station.typesafe.name"] });
  await entscheider.getByRole("combobox", { name: de["modelle.anbieter"] }).selectOption("openrouter");
  const speichern = entscheider.getByRole("button", { name: de["modellzugang.speichern"] });
  await entscheider.getByLabel(de["openrouterentscheider.schluessel"]).fill("sk-or-geheim-1234");
  await expect(speichern).toBeDisabled();
  await entscheider.getByRole("button", { name: de["openrouterentscheider.modell"] }).click();
  await page.screenshot({ path: test.info().outputPath("entscheider-liste.png") });
  await fenster.getByRole("option", { name: /pplx-decider/ }).click();
  await expect(entscheider.getByText(de["openrouterentscheider.gratis_grenze"])).toBeVisible();
  await entscheider.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath("entscheider-gewaehlt.png") });
  await speichern.click();
  await expect(entscheider.getByText(de["openrouterentscheider.gespeichert"])).toBeVisible();
  expect(gesendet).toEqual({ schluessel: "sk-or-geheim-1234", modell: "perplexity/pplx-decider-v1.3:free" });
  // Danach genügt das Modell, der Schlüssel ist gespeichert.
  await expect(speichern).toBeEnabled();
  await page.screenshot({ path: test.info().outputPath("entscheider-gespeichert.png") });
});
