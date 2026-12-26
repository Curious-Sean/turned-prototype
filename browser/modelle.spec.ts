import type { Locator, Page } from "@playwright/test";
import { administratorMachen } from "../src/server/konto";
import { modellseiteSchema } from "../src/shared/schemas";
import { de, expect, test } from "./fixtures";

// Ticket 50: Die Seite des Administrators, ADR 0007. Ticket 318: Aufbau nach dem Prototyp work/prototyp-admin-modelle.html,
// links "Einrichtung" und "Monitoring", in der Einrichtung der Weg einer Eingabe und darunter die Tafel der gewählten Station.

/** Ein Kasten im Weg einer Eingabe, etwa "Suche im Material". */
const station = (page: Page, name: string) => page.getByRole("group", { name: de["modelle.weg.titel"] }).getByRole("button", { name });

/** Die Zeile eines Schlüssels, ein Formular mit dem Namen des Anbieters oder Dienstes. */
const zeile = (page: Page, name: string) => page.getByRole("form", { name, exact: true });

/** Ticket 331: das Feld einer Modellwahl, ein Knopf, der das Suchfenster öffnet. */
const modellfeld = (page: Page, name: string) => page.getByRole("button", { name });

/** Öffnet das Suchfenster einer Modellwahl und gibt seine Liste zurück. */
async function modellliste(page: Page, name: string) {
  await modellfeld(page, name).click();
  return page.getByRole("listbox", { name });
}

/** Öffnet das Feld einer Schlüsselzeile, über "Ändern" oder "Eintragen". */
async function oeffnen(form: Locator) {
  await form.getByRole("button", { name: new RegExp(`^(${de["modelle.schluessel.aendern"]}|${de["modelle.schluessel.eintragen"]})$`) }).click();
}

/** Klappt "Weitere Anbieter" auf, dort stehen die Anbieter ohne Schlüssel. */
async function weitereAnbieter(page: Page) {
  await page.locator("summary").filter({ hasText: de["modelle.schluessel.weitere"].split(" (")[0] }).click();
}

test("der Administrator wählt ein starkes Modell, speichert, und nach dem Neuladen steht die Wahl", async ({ auth, person: { benutzername, page } }) => {
  await administratorMachen(auth, benutzername);
  await page.reload();
  await page.getByRole("link", { name: de["modelle.link"] }).click();
  await expect(page).toHaveURL(/\/admin$/);
  const wahl = page.getByRole("form", { name: de["modelle.station.sprach.name"] });
  const gut = wahl.getByRole("button", { name: de["modelle.sprach.gut"] });
  const wert = gut.locator(".modellwahl-wert");
  const speichern = wahl.getByRole("button", { name: de["modelle.sprach.speichern"] });
  await expect(wert).not.toHaveText("");
  await expect(speichern).toBeDisabled();
  const vorher = (await wert.textContent()) ?? "";

  // Ticket 331: Tippen filtert, ohne Treffer steht ein Hinweis, Escape schliesst ohne Wahl.
  await gut.click();
  const suche = wahl.getByRole("combobox", { name: de["modellwahl.suchen"] });
  await expect(suche).toBeFocused();
  const liste = wahl.getByRole("listbox", { name: de["modelle.sprach.gut"] });
  if ((await liste.getByRole("option").count()) < 2) throw new Error("Der Katalog bietet nur ein starkes Modell, der Test braucht zwei");
  await suche.fill("zzz kein modell");
  await expect(wahl.getByText(de["modellwahl.keine"])).toBeVisible();
  await suche.press("Escape");
  await expect(liste).toHaveCount(0);
  await expect(gut).toBeFocused();
  await expect(wert).toHaveText(vorher);

  // Pfeil nach unten markiert das nächste Modell, Enter wählt es.
  await gut.click();
  await suche.press("ArrowDown");
  const andere = (await liste.getByRole("option", { selected: true }).locator("span").first().textContent()) ?? "";
  expect(andere).not.toBe(vorher);
  await suche.press("Enter");
  await expect(liste).toHaveCount(0);
  await expect(wert).toHaveText(andere);
  await speichern.click();

  await expect(wahl.getByText(de["modelle.gespeichert"])).toBeVisible();
  await page.reload();
  await expect(wert).toHaveText(andere);
});

// Ticket 318: Die Modelle aller Anbieter mit Schlüssel stehen in zwei Listen, die Anbieter ohne Schlüssel eingeklappt.
test("ein neuer Schlüssel macht die Modelle seines Anbieters wählbar, gestrichelt ist, was keinen Schlüssel hat", async ({
  auth,
  person: { benutzername, page },
}) => {
  await administratorMachen(auth, benutzername);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { level: 1, name: de["modelle.menue.einrichtung"] })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: de["modelle.schluessel.titel"] })).toBeVisible();
  await expect(station(page, de["modelle.station.deepgram.name"])).toBeVisible();
  // Die Testumgebung hat einen Schlüssel für Anthropic, aber keinen für Tavily.
  await expect(station(page, de["modelle.station.sprach.name"])).toHaveAttribute("title", de["modelle.weg.an"]);
  await expect(station(page, de["modelle.station.tavily.name"])).toHaveAttribute("title", de["modelle.weg.aus"]);
  await expect(zeile(page, "Anthropic")).toBeVisible();
  await expect(zeile(page, "OpenAI")).toHaveCount(0);
  const liste = await modellliste(page, de["modelle.sprach.gut"]);
  await expect(liste.getByRole("group", { name: "OpenAI" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.screenshot({ path: test.info().outputPath("einrichtung.png"), fullPage: true });

  await weitereAnbieter(page);
  const openai = zeile(page, "OpenAI");
  await oeffnen(openai);
  await openai.getByLabel(de["modelle.schluessel.neu"].replace("{anbieter}", "OpenAI")).fill("openai-block-test-qrst");
  await openai.getByRole("button", { name: de["modelle.schluessel.speichern"], exact: true }).click();

  await modellliste(page, de["modelle.sprach.gut"]);
  await expect(liste.getByRole("group", { name: "OpenAI" }).getByRole("option")).not.toHaveCount(0);
  await page.keyboard.press("Escape");
  await oeffnen(openai);
  await openai.getByRole("button", { name: de["modelle.schluessel.loeschen_kurz"], exact: true }).click();
  await openai.getByRole("group", { name: de["modelle.schluessel.loeschen"] }).getByRole("button", { name: de["modelle.schluessel.loeschen"] }).click();
  await modellliste(page, de["modelle.sprach.gut"]);
  await expect(liste.getByRole("group", { name: "OpenAI" })).toHaveCount(0);
});

test("die Navigation trennt Einrichtung und Monitoring, die Meldungen stehen unter Monitoring", async ({ auth, person: { benutzername, page } }) => {
  await administratorMachen(auth, benutzername);
  await page.goto("/admin");
  const menue = page.getByRole("navigation", { name: de["modelle.titel"] });
  await expect(page.getByRole("region", { name: de["meldungen.titel"] })).toHaveCount(0);

  await station(page, de["modelle.station.cohere.name"]).click();
  await expect(page.getByRole("region", { name: de["modelle.station.cohere.name"] })).toBeVisible();
  await expect(zeile(page, "Cohere")).toBeVisible();
  await expect(zeile(page, "Anthropic")).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("suche.png"), fullPage: true });

  await menue.getByRole("button", { name: de["modelle.menue.monitoring"] }).click();
  await expect(page.getByRole("heading", { level: 1, name: de["modelle.menue.monitoring"] })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: de["meldungen.titel"] })).toBeVisible();
  await expect(page.getByText(de["meldungen.leer"])).toBeVisible();
  await expect(page.getByRole("group", { name: de["modelle.weg.titel"] })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("monitoring.png"), fullPage: true });

  await page.setViewportSize({ width: 420, height: 800 });
  await menue.getByRole("button", { name: de["modelle.menue.einrichtung"] }).click();
  // Die Einrichtung öffnet wieder die zuletzt gewählte Station, hier "Suche im Material".
  await station(page, de["modelle.station.sprach.name"]).click();
  await expect(modellfeld(page, de["modelle.sprach.gut"])).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("schmal.png") });
});

test("eine andere Person sieht die Seite nicht", async ({ person: { page } }) => {
  await expect(page.getByRole("link", { name: de["modelle.link"] })).toHaveCount(0);

  const antwort = await page.goto("/admin");

  expect(antwort?.status()).toBe(403);
  await expect(page.getByRole("heading", { name: de["modelle.menue.einrichtung"] })).toHaveCount(0);
  await expect(page.getByRole("button", { name: de["modelle.sprach.speichern"] })).toHaveCount(0);
});

test("ohne Anmeldung zeigt /admin die Anmeldung", async ({ page }) => {
  await page.goto("/admin");

  await expect(page.getByRole("heading", { name: de["login.titel"] })).toBeVisible();
  await expect(page.getByRole("button", { name: de["modelle.sprach.speichern"] })).toHaveCount(0);
});

// Ticket 70: Schlüssel je Anbieter im Browser eintragen und löschen. Die Seite zeigt nur die letzten vier Zeichen.
test("der Administrator trägt einen Schlüssel ein, sieht nur dessen Ende und löscht ihn wieder", async ({ auth, person: { benutzername, page } }) => {
  await administratorMachen(auth, benutzername);
  await page.goto("/admin");
  await weitereAnbieter(page);
  const mistral = zeile(page, "Mistral");
  const schluessel = "mistral-browser-test-wxyz";
  await expect(mistral.getByText(de["modelle.schluessel.keiner"])).toBeVisible();

  await oeffnen(mistral);
  await mistral.getByLabel(de["modelle.schluessel.neu"].replace("{anbieter}", "Mistral")).fill(schluessel);
  await mistral.getByRole("button", { name: de["modelle.schluessel.speichern"], exact: true }).click();

  await expect(mistral.getByText(de["modelle.schluessel.gespeichert"].replace("{endung}", "wxyz"))).toBeVisible();
  await page.reload();
  // Mit Schlüssel steht Mistral oben, nicht mehr unter "Weitere Anbieter".
  await expect(mistral.getByText(de["modelle.schluessel.gespeichert"].replace("{endung}", "wxyz"))).toBeVisible();
  await expect(page.locator("body")).not.toContainText(schluessel);
  const liste = await modellliste(page, de["modelle.sprach.gut"]);
  await expect(liste.getByRole("group", { name: "Mistral" }).getByRole("option")).not.toHaveCount(0);
  await page.keyboard.press("Escape");

  await oeffnen(mistral);
  await mistral.getByRole("button", { name: de["modelle.schluessel.loeschen_kurz"], exact: true }).click();
  await mistral.getByRole("group", { name: de["modelle.schluessel.loeschen"] }).getByRole("button", { name: de["modelle.schluessel.loeschen"] }).click();

  // Ohne Schlüssel steht Mistral wieder unter "Weitere Anbieter".
  await weitereAnbieter(page);
  await expect(mistral.getByText(de["modelle.schluessel.keiner"])).toBeVisible();
  await modellliste(page, de["modelle.sprach.gut"]);
  await expect(liste.getByRole("group", { name: "Mistral" })).toHaveCount(0);
});

// Ticket 261: Schlüssel für Cohere, Jev und Deepgram. Den Dienst fragt nur der Server, darum antwortet hier der Browser
// selbst auf das Speichern. Was der Server prüft und speichert, zeigt test/dienste-von-turned.test.ts.
test("der Administrator sieht je Station, wozu sie da ist, den Grund einer Ablehnung und danach das Ende des Schlüssels", async ({
  auth,
  person: { benutzername, page },
}) => {
  await administratorMachen(auth, benutzername);
  await page.goto("/admin");
  for (const [name, dienst] of [["typesafe", "Jev"], ["deepgram", "Deepgram"], ["tavily", "Tavily"]] as const) {
    await station(page, de[`modelle.station.${name}.name`]).click();
    await expect(page.getByText(de[`modelle.station.${name}.zweck`])).toBeVisible();
    await expect(zeile(page, dienst)).toBeVisible();
  }
  await station(page, de["modelle.station.cohere.name"]).click();
  await expect(page.getByText(de["modelle.station.cohere.zweck"])).toBeVisible();
  const cohere = zeile(page, "Cohere");
  const seite = modellseiteSchema.parse(await (await page.request.get("/api/admin/modelle")).json());
  const grund = "Cohere lehnt den Schlüssel ab: Cohere antwortete mit HTTP 401: invalid api token";
  let abgelehnt = true;
  await page.route("**/api/admin/dienste/cohere", (route) =>
    abgelehnt
      ? route.fulfill({ status: 400, json: { code: "schluessel_abgelehnt", meldung: grund } })
      : route.fulfill({
          json: { ...seite, dienste: seite.dienste.map((d) => (d.dienst === "cohere" ? { ...d, gilt: "gespeichert", gespeichert: { endung: "wxyz", lesbar: true } } : d)) },
        }),
  );
  const feld = cohere.getByLabel(de["modelle.schluessel.neu"].replace("{anbieter}", "Cohere"));
  const speichern = cohere.getByRole("button", { name: de["modelle.schluessel.speichern"], exact: true });

  await oeffnen(cohere);
  await feld.fill("cohere-browser-test-wxyz");
  await speichern.click();

  await expect(page.getByText(grund)).toBeVisible();
  await expect(cohere.getByText(de["modelle.schluessel.keiner"])).toBeVisible();

  abgelehnt = false;
  await feld.fill("cohere-browser-test-wxyz");
  await speichern.click();

  await expect(cohere.getByText(de["modelle.schluessel.gespeichert"].replace("{endung}", "wxyz"))).toBeVisible();
  await expect(page.getByText(grund)).toHaveCount(0);
  await expect(station(page, de["modelle.station.cohere.name"])).toHaveAttribute("title", de["modelle.weg.an"]);
});

// Ticket 287, entschieden am 20.12.2026 vom Gründer: Ein neuer Schlüssel ersetzt den alten erst nach einer Rückfrage,
// die sagt, dass der alte endgültig gelöscht ist. "Abbrechen" ändert nichts.
test("ein neuer Schlüssel ersetzt den gespeicherten erst nach der Rückfrage", async ({ auth, person: { benutzername, page } }, info) => {
  await administratorMachen(auth, benutzername);
  await page.goto("/admin");
  await weitereAnbieter(page);
  const openrouter = zeile(page, "OpenRouter");
  const feld = openrouter.getByLabel(de["modelle.schluessel.neu"].replace("{anbieter}", "OpenRouter"));
  const speichern = openrouter.getByRole("button", { name: de["modelle.schluessel.speichern"], exact: true });
  const frage = openrouter.getByRole("group", { name: de["modelle.schluessel.ersetzen"] });
  const stand = (endung: string) => openrouter.getByText(de["modelle.schluessel.gespeichert"].replace("{endung}", endung));
  await oeffnen(openrouter);
  await feld.fill("openrouter-erster-schluessel-aaaa");
  await speichern.click();
  await expect(stand("aaaa")).toBeVisible();
  await expect(frage).toHaveCount(0);

  await oeffnen(openrouter);
  await feld.fill("openrouter-zweiter-schluessel-bbbb");
  await speichern.click();
  await expect(frage.getByText(de["modelle.schluessel.ersetzen_frage"].replace("{anbieter}", "OpenRouter"))).toBeVisible();
  await page.screenshot({ path: info.outputPath("ersetzen-frage.png"), fullPage: true });
  await frage.getByRole("button", { name: de["einstellungen.abbrechen"] }).click();

  await expect(frage).toHaveCount(0);
  await page.reload();
  await expect(stand("aaaa")).toBeVisible();

  await oeffnen(openrouter);
  await feld.fill("openrouter-zweiter-schluessel-bbbb");
  await speichern.click();
  await frage.getByRole("button", { name: de["modelle.schluessel.ersetzen"] }).click();

  await expect(stand("bbbb")).toBeVisible();
  await page.reload();
  await expect(stand("bbbb")).toBeVisible();
});

// Ticket 279, entschieden am 20.12.2026 vom Gründer: Mit Cohere-Schlüssel und Dokumenten ohne Embeddings fragt die Seite,
// ob diese eingebettet werden sollen. Den Server spielt hier der Browser, was er tut, zeigt test/einbetten-anbieten.test.ts.
test("mit Dokumenten ohne Embeddings fragt die Seite; 'Nicht jetzt' schickt nichts, 'Einbetten' zeigt den Fortschritt", async ({
  auth,
  person: { benutzername, page },
}, info) => {
  await administratorMachen(auth, benutzername);
  const echt = modellseiteSchema.parse(await (await page.request.get("/api/admin/modelle")).json());
  let stand = { offen: 3, laeuft: false, eingebettet: 0 };
  await page.route("**/api/admin/modelle", (route) => route.fulfill({ json: { ...echt, einbetten: stand } }));
  const gestartet: string[] = [];
  await page.route("**/api/admin/einbetten", (route) => {
    gestartet.push(route.request().method());
    stand = { offen: 2, laeuft: true, eingebettet: 1 };
    return route.fulfill({ status: 202, json: { ...echt, einbetten: stand } });
  });
  await page.goto("/admin");
  await station(page, de["modelle.station.cohere.name"]).click();
  const frage = page.getByRole("group", { name: de["modelle.einbetten.titel"] });
  await expect(frage).toContainText(de["modelle.einbetten.frage"].replace("{anzahl}", "3"));
  await page.screenshot({ path: info.outputPath("einbetten-frage.png"), fullPage: true });

  await frage.getByRole("button", { name: de["modelle.einbetten.nein"] }).click();

  await expect(frage).toHaveCount(0);
  expect(gestartet).toEqual([]);

  await page.reload();
  await station(page, de["modelle.station.cohere.name"]).click();
  await page.getByRole("group", { name: de["modelle.einbetten.titel"] }).getByRole("button", { name: de["modelle.einbetten.ja"] }).click();

  const fortschritt = de["modelle.einbetten.laeuft"].replace("{gesamt}", "3");
  await expect(page.getByRole("status").filter({ hasText: fortschritt.replace("{eingebettet}", "1") })).toBeVisible();
  expect(gestartet).toEqual(["POST"]);
  await page.screenshot({ path: info.outputPath("einbetten-laeuft.png"), fullPage: true });
  stand = { offen: 0, laeuft: false, eingebettet: 3 };
  await expect(page.getByRole("status").filter({ hasText: de["modelle.einbetten.laeuft"].slice(0, 10) })).toHaveCount(0);
  await expect(page.getByRole("group", { name: de["modelle.einbetten.titel"] })).toHaveCount(0);
});
