import type { Page } from "@playwright/test";
import type { Modellzugang } from "../src/shared/schemas";
import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 51: Bereich "Modell" in den Einstellungen, ADR 0007. Der Prüfaufruf beim Speichern ginge an einen echten
// Anbieter; die Tests beantworten PUT /api/modellzugang darum selbst. Löschen läuft über den echten Server.

async function oeffnen(page: Page) {
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: de["einstellungen.titel"] }).click();
  const fenster = page.getByRole("dialog", { name: de["einstellungen.titel"] });
  await expect(fenster).toBeVisible();
  return fenster;
}

test("mit eigenem Schlüssel: Hinweis vor dem Speichern, danach nur die letzten vier Zeichen, Löschen schaltet zurück", async ({ person: { page } }) => {
  const fenster = await oeffnen(page);
  await expect(fenster.getByRole("radio", { name: de["modellzugang.turned"] })).toBeChecked();
  await fenster.getByRole("radio", { name: de["modellzugang.eigener"] }).check();

  const anbieter = fenster.getByRole("combobox", { name: de["modelle.anbieter"] });
  await expect(anbieter.locator("option")).toHaveText(["anthropic", "openai", "mistral", "google", "openrouter"]);
  await anbieter.selectOption("openrouter");
  await expect(fenster.getByRole("combobox", { name: de["modelle.gut"] }).locator("option", { hasText: de["modellzugang.preis_unbekannt"] })).not.toHaveCount(0);
  await expect(fenster.getByText(de["modellzugang.hinweis"].replaceAll("{anbieter}", "openrouter"))).toBeVisible();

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
  await fenster.getByLabel(de["modellzugang.schluessel"]).fill("sk-or-geheim-1234");
  await fenster.getByRole("button", { name: de["modellzugang.speichern"] }).click();

  expect(gesendet).toMatchObject({ anbieter: "openrouter", guenstig: null, schluessel: "sk-or-geheim-1234" });
  await expect(fenster.getByText(de["modellzugang.gespeichert_endung"].replace("{endung}", "1234"))).toBeVisible();
  await expect(fenster.getByLabel(de["modellzugang.schluessel"])).toHaveValue("");
  await expect(fenster.getByText("sk-or-geheim")).toHaveCount(0);

  await fenster.getByRole("button", { name: de["modellzugang.loeschen"] }).click();
  await fenster.getByRole("group", { name: de["modellzugang.loeschen"] }).getByRole("button", { name: de["modellzugang.loeschen"] }).click();

  await expect(fenster.getByRole("radio", { name: de["modellzugang.turned"] })).toBeChecked();
  await expect(fenster.getByText(de["modellzugang.gespeichert_endung"].replace("{endung}", "1234"))).toHaveCount(0);
});

test("lehnt der Anbieter ab, zeigt der Bereich den Grund und bleibt bei Modell von Turned", async ({ person: { page } }) => {
  await page.route("/api/modellzugang", (route) =>
    route.request().method() === "PUT"
      ? route.fulfill({ status: 400, json: { code: "schluessel_abgelehnt", meldung: "anthropic lehnt Schlüssel oder Modell ab: invalid x-api-key" } })
      : route.fallback(),
  );
  const fenster = await oeffnen(page);
  await fenster.getByRole("radio", { name: de["modellzugang.eigener"] }).check();
  await fenster.getByLabel(de["modellzugang.schluessel"]).fill("sk-falsch");
  await fenster.getByRole("button", { name: de["modellzugang.speichern"] }).click();

  await expect(fenster.getByText("invalid x-api-key")).toBeVisible();
  expect(((await (await page.request.get("/api/modellzugang")).json()) as Modellzugang).stand).toEqual({ modus: "turned" });
});
