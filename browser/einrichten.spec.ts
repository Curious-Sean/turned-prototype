import type { Page } from "@playwright/test";
import { administratorMachen } from "../src/server/konto";
import type { ClaudeCodeVorgang, Modellzugang } from "../src/shared/schemas";
import { en } from "../src/shared/woerterbuch/en";
import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 610, entschieden am 28.12.2026 vom Gründer: Vor Film und Demo verbindet die Person Turny. Der Server der Tests hat
// einen Schlüssel, darum nehmen die Tests ihn aus den Antworten heraus. Dass ein Konto mit Modell gleich mit der Begrüssung
// beginnt, zeigen die Tests in begruessung.spec.ts. Kein Aufruf geht an einen Anbieter.

/** Bilder von Ticket 618, sonst wie unten. */
const BILDER_618 = process.env.TURNED_BILDER_618;
/** Bilder für den Nutzer, nur wenn `TURNED_BILDER_610` gesetzt ist, mit der Breite aus `TURNED_BREITE_610`. */
const BILDER = process.env.TURNED_BILDER_610;
const BREITE = Number(process.env.TURNED_BREITE_610 ?? "1280");
test.use({ viewport: { width: BREITE, height: BREITE < 600 ? 844 : 800 }, hasTouch: true });

async function knipsen(page: Page, name: string) {
  if (BILDER) await page.screenshot({ path: `${BILDER}/${String(BREITE)}-${name}.png` });
}

const schritt = (page: Page) => page.getByRole("dialog", { name: de["verbinden.titel"], exact: true });
const begruessung = (page: Page) => page.getByRole("dialog", { name: de["begruessung.titel"], exact: true });
/** Ticket 649: nur in der Desktop-App, nach dem Verbinden. */
const rolle = (page: Page) => page.getByRole("dialog", { name: de["rolle.titel"], exact: true });

/** Turned hat keinen eigenen Schlüssel. `aendern` stellt den Rest der Antwort. */
async function ohneModell(page: Page, aendern: (z: Modellzugang) => Modellzugang = (z) => z) {
  await page.route(/\/api\/modellzugang(\/claude-code)?$/, async (route) => {
    const antwort = await route.fetch();
    if (!antwort.ok()) return route.fulfill({ response: antwort });
    const z = (await antwort.json()) as Modellzugang;
    return route.fulfill({ response: antwort, json: aendern({ ...z, standard: z.standard && { ...z.standard, schluessel: false } }) });
  });
  await page.reload();
}

test("mit API-Schlüssel: Ein abgelehnter zeigt den Grund, ein gültiger führt von selbst zu Film und Demo", async ({ neuePerson: { page } }) => {
  await ohneModell(page);
  const dialog = schritt(page);
  await expect(dialog.getByRole("button", { name: "ChatGPT", exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Claude", exact: true })).toHaveCount(0);
  await expect(begruessung(page)).toHaveCount(0);
  await knipsen(page, "1-wahl");
  await dialog.getByRole("button", { name: de["verbinden.schluessel"], exact: true }).click();
  await dialog.getByLabel(de["modellzugang.schluessel"], { exact: true }).fill("sk-ant-1234");
  await page.route("**/api/modellzugang", async (route) => {
    if (route.request().method() !== "PUT") return route.fallback();
    const { gut, schluessel } = route.request().postDataJSON() as { gut: string; schluessel: string };
    if (schluessel === "sk-ant-1234") return route.fulfill({ status: 400, json: { code: "schluessel_abgelehnt", meldung: "invalid x-api-key" } });
    const echt = (await (await page.request.get("/api/modellzugang")).json()) as Modellzugang;
    return route.fulfill({ json: { ...echt, stand: { modus: "eigenerSchluessel", anbieter: "anthropic", gut, guenstig: null, endung: "5678" } } });
  });
  const speichern = dialog.getByRole("button", { name: de["modellzugang.speichern"], exact: true });
  await speichern.click();
  await expect(dialog.getByText("invalid x-api-key")).toBeInViewport();
  await knipsen(page, "2-schluessel-abgelehnt");
  await dialog.getByLabel(de["modellzugang.schluessel"], { exact: true }).fill("sk-ant-5678");
  await speichern.click();

  await expect(begruessung(page).getByRole("button", { name: de["begruessung.starten"] })).toBeVisible();
  await expect(dialog).toHaveCount(0);
});

test("Später führt zum Film ohne Demo und zurück zum Verbinden, mit der Tastatur und mit dem Finger", async ({ neuePerson: { page } }) => {
  await ohneModell(page);
  await expect(schritt(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(schritt(page)).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(schritt(page).getByRole("button", { name: "ChatGPT", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(schritt(page).getByRole("form", { name: "ChatGPT" })).toBeVisible();
  const spaeter = schritt(page).getByRole("button", { name: de["verbinden.spaeter"], exact: true });
  await spaeter.focus();
  await page.keyboard.press("Enter");

  const dialog = begruessung(page);
  await expect(dialog).toBeFocused();
  await expect(dialog.getByRole("button", { name: de["begruessung.starten"] })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: de["film.titel"] })).toBeVisible();
  await knipsen(page, "3-ohne-modell");
  await dialog.getByRole("button", { name: de["verbinden.titel"] }).tap();
  await schritt(page).getByRole("button", { name: de["verbinden.schluessel"], exact: true }).tap();
  await expect(schritt(page).getByLabel(de["modellzugang.schluessel"], { exact: true })).toBeVisible();
  await spaeter.tap();
  await expect(dialog).toBeVisible();
});

test("Claude: Der Administrator schaltet Claude Code ein und ist bei Film und Demo", async ({ auth, neuePerson: { benutzername, page } }) => {
  await administratorMachen(auth, benutzername);
  await ohneModell(page);
  await schritt(page).getByRole("button", { name: "Claude", exact: true }).click();
  await knipsen(page, "4-claude");
  let lehntAb = true;
  await page.route("**/api/modellzugang/claude-code", (route) =>
    lehntAb ? route.fulfill({ status: 400, json: { code: "schluessel_abgelehnt", meldung: "Not logged in" } }) : route.fallback(),
  );
  const einschalten = schritt(page).getByRole("button", { name: de["claudecode.einschalten"], exact: true });
  await einschalten.click();
  await expect(schritt(page).getByRole("alert")).toContainText("Not logged in");
  lehntAb = false;
  await einschalten.click();
  await expect(begruessung(page).getByRole("button", { name: de["begruessung.starten"] })).toBeVisible();
});

/** Ticket 618: die Desktop-App, nachgestellt. Ihr Server ist gegen das nachgestellte Claude Code in claude-code-desktop.test.ts geprüft. */
async function desktopApp(page: Page) {
  const lage: { cli: "fehlt" | "zu_alt" | "bereit"; angemeldet: boolean; vorgang: ClaudeCodeVorgang; anfragen: string[] } = { cli: "fehlt", angemeldet: false, vorgang: { art: "ruht", ergebnis: null }, anfragen: [] };
  await page.route(/\/claude-code\/(vorgang|holen|anmelden|fenster|abbrechen)$/, async (route) => {
    const weg = new URL(route.request().url()).pathname.split("/").at(-1) ?? "";
    if (weg !== "vorgang") lage.anfragen.push(weg + (route.request().postData() ?? ""));
    if (weg === "holen") lage.vorgang = { art: "holen", geladen: 0, groesse: null };
    if (weg === "anmelden") lage.vorgang = { art: "anmelden" };
    if (weg === "fenster") lage.vorgang = { art: "anmelden", fenster: "offen" };
    if (weg === "abbrechen") lage.vorgang = { art: "ruht", ergebnis: "abgebrochen" };
    await route.fulfill({ json: lage.vorgang });
  });
  await ohneModell(page, (z) => ({
    ...z,
    claudeCode: z.claudeCode && {
      ...z.claudeCode,
      stand: lage.cli,
      version: lage.cli === "fehlt" ? null : lage.cli === "zu_alt" ? "2.0.14" : "2.1.352",
      desktop: { angemeldet: lage.angemeldet, mb: 130, vorgang: lage.vorgang },
    },
  }));
  return lage;
}

test("Desktop-App: Claude Code holen, anmelden und ohne weiteren Klick bei Film und Demo sein", async ({ auth, neuePerson: { benutzername, page } }) => {
  const bild = async (name: string) => {
    if (BILDER_618) await page.screenshot({ path: `${BILDER_618}/${String(BREITE)}-${name}.png` });
  };
  await administratorMachen(auth, benutzername);
  const lage = await desktopApp(page);
  const dialog = schritt(page);
  await dialog.getByRole("button", { name: "Claude", exact: true }).click();
  const holen = dialog.getByRole("button", { name: de["claudecode.holen"].replace("{mb}", "130"), exact: true });
  // Der Hinweis zum Konto steht vor dem Klick da.
  await expect(dialog.getByText(de["claudecode.hinweis"])).toBeVisible();
  await holen.scrollIntoViewIfNeeded();
  await bild("1-fehlt");
  await holen.focus();
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("progressbar")).toBeVisible();
  lage.vorgang = { art: "holen", geladen: 45_000_000, groesse: 130_000_000 };
  await expect(dialog.getByText(de["claudecode.laedt_mb"].replace("{geladen}", "45").replace("{groesse}", "130"))).toBeVisible();
  await bild("2-laedt");
  await dialog.getByRole("button", { name: de["einstellungen.abbrechen"], exact: true }).click();
  await expect(holen).toBeEnabled();
  await expect(dialog.getByRole("alert")).toHaveCount(0);

  await holen.click();
  lage.vorgang = { art: "ruht", ergebnis: "pruefsumme" };
  await expect(dialog.getByRole("alert")).toHaveText(de["claudecode.fehler.pruefsumme"]);
  await dialog.getByRole("alert").scrollIntoViewIfNeeded();
  await bild("3-pruefsumme");

  await holen.click();
  lage.vorgang = { art: "pruefen" };
  await expect(dialog.getByText(de["claudecode.prueft"])).toBeVisible();
  Object.assign(lage, { cli: "bereit", vorgang: { art: "anmelden" } });
  await expect(dialog.getByText(de["claudecode.wartet"])).toBeVisible();
  // Bricht die Person hier ab, muss sie nicht nochmals laden.
  await expect(dialog.getByText(de["claudecode.stand.nicht_angemeldet"].replace("{version}", "2.1.352"))).toBeVisible();
  await bild("4-anmelden");
  // Ticket 622: Unter Windows blieb der Browser zu.
  lage.vorgang = { art: "anmelden", fenster: "moeglich" };
  const imFenster = dialog.getByRole("button", { name: de["claudecode.im_fenster"], exact: true });
  await imFenster.scrollIntoViewIfNeeded();
  await bild("8-fenster-moeglich");
  await imFenster.click();
  await expect(dialog.getByText(de["claudecode.wartet_fenster"])).toBeVisible();
  await expect(imFenster).toHaveCount(0);
  await bild("9-fenster-offen");
  Object.assign(lage, { angemeldet: true, vorgang: { art: "ruht", ergebnis: "fertig" } });
  await rolle(page).getByRole("button", { name: de["verbinden.weiter"], exact: true }).click();
  await expect(begruessung(page).getByRole("button", { name: de["begruessung.starten"] })).toBeVisible();
  expect(lage.anfragen).toEqual(["holen{}", "abbrechen{}", "holen{}", "holen{}", "fenster{}"]);
});

test("Desktop-App: zu alt, nicht angemeldet und bereit, je mit einem Knopf, der weiterführt", async ({ auth, neuePerson: { benutzername, page } }) => {
  await administratorMachen(auth, benutzername);
  const lage = await desktopApp(page);
  const dialog = schritt(page);
  await dialog.getByRole("button", { name: "Claude", exact: true }).click();
  const zustaende = [
    ["zu_alt", false, "claudecode.holen_neu"],
    ["bereit", false, "claudecode.anmelden"],
    ["bereit", true, "claudecode.einschalten"],
  ] as const;
  for (const [cli, angemeldet, knopf] of zustaende) {
    Object.assign(lage, { cli, angemeldet });
    await dialog.getByRole("button", { name: de["claudecode.erneut"], exact: true }).click();
    const weiter = dialog.getByRole("button", { name: de[knopf].replace("{mb}", "130"), exact: true });
    await expect(weiter).toBeEnabled();
    await weiter.scrollIntoViewIfNeeded();
    if (BILDER_618) await page.screenshot({ path: `${BILDER_618}/${String(BREITE)}-5-${cli}-${String(angemeldet)}.png` });
    if (knopf === "claudecode.anmelden") {
      await dialog.getByRole("button", { name: de["claudecode.anmelden_konsole"], exact: true }).click();
      await expect(dialog.getByText(de["claudecode.wartet"])).toBeVisible();
      await dialog.getByRole("button", { name: de["einstellungen.abbrechen"], exact: true }).click();
      await expect(weiter).toBeEnabled();
      expect(lage.anfragen.at(0)).toBe('anmelden{"konsole":true}');
    }
  }
  if (!BILDER_618) return;
  // Einstellungen und Englisch, nur für die Bilder.
  lage.angemeldet = false;
  const sprache = (wert: "de" | "en") => page.request.patch("/api/ich", { headers: { origin: new URL(page.url()).origin }, data: { sprache: wert } });
  await sprache("en");
  for (const [cli, knopf] of [["fehlt", "claudecode.holen"], ["bereit", "claudecode.anmelden"]] as const) {
    lage.cli = cli;
    await page.reload();
    const englisch = page.getByRole("dialog");
    await englisch.getByRole("button", { name: "Claude", exact: true }).click();
    await englisch.getByRole("button", { name: en[knopf].replace("{mb}", "130"), exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${BILDER_618}/${String(BREITE)}-7-englisch-${cli}.png` });
  }
  await sprache("de");
  lage.cli = "fehlt";
  await page.reload();
  await dialog.getByRole("button", { name: de["verbinden.spaeter"], exact: true }).click();
  await rolle(page).getByRole("button", { name: de["verbinden.weiter"], exact: true }).click();
  await begruessung(page).getByRole("button", { name: de["begruessung.selbst"], exact: true }).click();
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: de["einstellungen.titel"] }).click();
  const fenster = page.getByRole("dialog", { name: de["einstellungen.titel"] });
  await fenster.getByRole("navigation").getByRole("button", { name: de["einstellungen.bereich_schluessel"], exact: true }).click();
  await fenster.getByRole("button", { name: de["claudecode.holen"].replace("{mb}", "130"), exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${BILDER_618}/${String(BREITE)}-6-einstellungen.png` });
});

test("Desktop-App: Benutzer ist vorgewählt und blendet die Verwaltung aus, die Einstellungen holen sie zurück", async ({ auth, neuePerson: { benutzername, page } }) => {
  await administratorMachen(auth, benutzername);
  await desktopApp(page);
  await schritt(page).getByRole("button", { name: de["verbinden.spaeter"], exact: true }).click();
  const dialog = rolle(page);
  await expect(dialog).toBeFocused();
  await expect(dialog.getByRole("radio", { name: new RegExp(`^${de["rolle.benutzer"]}`) })).toBeChecked();
  await expect(dialog.getByText(de["rolle.benutzer_hilfe"])).toBeVisible();
  await expect(dialog.getByText(de["rolle.administrator_hilfe"])).toBeVisible();
  await knipsen(page, "5-rolle");
  await dialog.getByRole("button", { name: de["verbinden.weiter"], exact: true }).click();
  await begruessung(page).getByRole("button", { name: de["begruessung.selbst"], exact: true }).click();
  const verwaltung = page.getByRole("link", { name: de["modelle.link"] });
  await expect(verwaltung).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await expect(verwaltung).toHaveCount(0);
  // Die Rolle bleibt, sonst ginge Claude Code nicht mehr (ADR 0012).
  expect(((await (await page.request.get("/api/ich")).json()) as { administrator: boolean }).administrator).toBe(true);

  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: de["einstellungen.titel"] }).click();
  const fenster = page.getByRole("dialog", { name: de["einstellungen.titel"] });
  const schalter = fenster.getByRole("switch", { name: de["einstellungen.verwaltung"] });
  await expect(schalter).not.toBeChecked();
  await knipsen(page, "6-einstellung");
  await schalter.click();
  await fenster.getByRole("button", { name: de["einstellungen.schliessen"] }).click();
  await expect(verwaltung).toBeVisible();
});

test("Desktop-App: Wer Administrator wählt, sieht die Verwaltung", async ({ auth, neuePerson: { benutzername, page } }) => {
  await administratorMachen(auth, benutzername);
  await desktopApp(page);
  await schritt(page).getByRole("button", { name: de["verbinden.spaeter"], exact: true }).click();
  await rolle(page).getByRole("radio", { name: new RegExp(`^${de["rolle.administrator"]}`) }).check();
  await rolle(page).getByRole("button", { name: de["verbinden.weiter"], exact: true }).click();
  await begruessung(page).getByRole("button", { name: de["begruessung.selbst"], exact: true }).click();
  await expect(page.getByRole("link", { name: de["modelle.link"] })).toBeVisible();
});

test("ChatGPT: Nach einer Ablehnung steht der Grund da, nach der Anmeldung im Browser geht es von selbst weiter", async ({ neuePerson: { page } }) => {
  let lage: "echt" | "tausch" | "test" | "fertig" = "echt";
  await page.context().route("https://auth.openai.com/**", async (route) => {
    const adresse = new URL(route.request().url());
    const zurueck = new URL(adresse.searchParams.get("redirect_uri") ?? "");
    zurueck.search = new URLSearchParams({ error: "access_denied", state: adresse.searchParams.get("state") ?? "" }).toString();
    await route.fulfill({ contentType: "text/html", body: `<a href="${zurueck.toString().replaceAll("&", "&amp;")}">Ablehnen</a>` });
  });
  await ohneModell(page, (z) => {
    if (lage === "echt" || !z.chatgpt) return z;
    if (lage === "tausch") return { ...z, chatgpt: { ...z.chatgpt, anmeldungOffen: true } };
    const ergebnisse = lage === "fertig" ? [{ modell: "m1", punkt: "text" as const, geht: "ja" as const, meldung: null }] : [];
    return {
      ...z,
      stand: { modus: "chatgpt", gut: "m1", guenstig: "m1" },
      chatgpt: { ...z.chatgpt, stand: "angemeldet", email: "a@beispiel.ch", anmeldungOffen: false, hinweis: null, modelle: [{ id: "m1", name: "GPT" }], test: { laeuft: lage === "test", zeitpunkt: null, ergebnisse } },
    };
  });
  const dialog = schritt(page);
  await dialog.getByRole("button", { name: "ChatGPT", exact: true }).click();
  await expect(dialog.getByRole("note")).toHaveText(de["chatgpt.kurz"]);
  await knipsen(page, "5-chatgpt");
  const anmelden = dialog.getByRole("button", { name: de["chatgpt.anmelden"], exact: true });
  const [tab] = await Promise.all([page.waitForEvent("popup"), anmelden.click()]);
  await tab.getByRole("link", { name: "Ablehnen" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(de["chatgpt.hinweis.abgelehnt"]);

  lage = "tausch";
  await Promise.all([page.waitForEvent("popup"), anmelden.click()]);
  await expect(dialog.getByText(de["chatgpt.wartet"])).toBeVisible();
  lage = "test";
  await expect(dialog.getByText(de["chatgpt.test_laeuft"])).toBeVisible();
  lage = "fertig";
  await expect(begruessung(page).getByRole("button", { name: de["begruessung.starten"] })).toBeVisible();
});

test("In der Hilfe führt der Eintrag ohne Modell zum Verbinden statt zur Demo", async ({ person: { page } }) => {
  await ohneModell(page);
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: de["einstellungen.titel"] }).click();
  const fenster = page.getByRole("dialog", { name: de["einstellungen.titel"] });
  await fenster.getByRole("navigation").getByRole("button", { name: de["hilfe.titel"], exact: true }).click();
  await expect(fenster.getByRole("button", { name: de["hilfe.demo"], exact: true })).toHaveCount(0);
  await fenster.getByRole("button", { name: de["verbinden.titel"], exact: true }).click();
  await expect(fenster.getByRole("form", { name: de["modelle.station.sprach.name"], exact: true })).toBeVisible();
});
