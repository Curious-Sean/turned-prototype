import type { Page } from "@playwright/test";
import { TERMINART_TEXT } from "../src/shared/termine";
import { en } from "../src/shared/woerterbuch/en";
import { de, expect, test } from "./fixtures";

const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };

// Ticket 583: die Planung vom Knopf im Kalender bis zu den Lernterminen, bei 1280 und 390 px.

/** Bilder für die Durchsicht von Hand, nur mit BILDER=<Ordner>. */
async function bild(page: Page, name: string) {
  if (process.env["BILDER"]) await page.screenshot({ path: `${process.env["BILDER"]}/${name}.png`, fullPage: true });
}

async function planungOeffnen(page: Page, w: Record<"kalender.titel" | "planung.planen", string> = de) {
  await page.getByRole("button", { name: w["kalender.titel"], exact: true }).click();
  await page.getByRole("dialog", { name: w["kalender.titel"] }).getByRole("button", { name: w["planung.planen"], exact: true }).click();
}

function inTagen(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${String(d.getFullYear())}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

for (const breite of [1280, 390]) {
  test(`Planung bei ${String(breite)} px: Schritte, Vergleich, Vorschlag erst nach Bestätigung im Kalender`, async ({ person: { page } }) => {
    await page.request.post("/api/themen", { headers: ursprung, data: { name: "Brotbacken" } });
    await page.request.post("/api/themen", { headers: ursprung, data: { name: "Kardiologie" } });
    await page.reload();
    await page.setViewportSize({ width: breite, height: 844 });
    const weiter = page.getByRole("button", { name: de["planung.weiter"], exact: true });

    await planungOeffnen(page);
    await page.getByRole("checkbox", { name: "Brotbacken" }).check();
    await expect(weiter).toBeDisabled();
    await page.getByLabel(de["planung.stunden"]).fill("6");
    await bild(page, `${String(breite)}-1-themen`);

    await weiter.click();
    await page.getByRole("button", { name: de["termin.hinzufuegen"] }).click();
    const formular = page.getByRole("dialog", { name: de["termin.titel_neu"] });
    await formular.getByLabel(de["termin.name"], { exact: true }).fill("Prüfung Brot");
    await formular.getByLabel(de["termin.datum"], { exact: true }).fill(inTagen(8));
    await formular.getByRole("button", { name: de["termin.speichern"] }).click();
    await expect(page.getByText("Prüfung Brot").first()).toBeVisible();
    await bild(page, `${String(breite)}-2-termine`);

    await weiter.click();
    await page.getByLabel(de["planung.frage.zielErkennbar"]).fill("Ich backe allein ein Sauerteigbrot.");
    // Ticket 648: Stern an den wichtigen Fragen, die übrigen eingeklappt, bis jemand sie öffnet oder schon beantwortet hat.
    await expect(page.getByRole("img", { name: de["planung.wichtig"] })).toHaveCount(2);
    await expect(page.getByLabel(de["planung.frage.zielProblem"])).toBeHidden();
    await bild(page, `${String(breite)}-3-ziel`);
    await page.getByText(de["planung.weitere_fragen"].replace("{n}", "2")).click();
    await page.getByLabel(de["planung.frage.zielProblem"]).fill("Gekauftes Brot schmeckt nicht.");
    await bild(page, `${String(breite)}-3-ziel-offen`);
    await weiter.click();
    await bild(page, `${String(breite)}-4-material`);
    // Ein externer Kalender, dessen letzter Abruf scheiterte. Attrappe wie in kalender-extern.spec.ts.
    const extern = { kalender: [{ id: "6f1c1d1e-0000-4000-8000-000000000001", name: "Stundenplan", veraltet: true }], termine: [] };
    await page.route("**/api/kalender-extern", (route) => route.fulfill({ json: extern }));
    await page.route("**/api/kalender-extern/aktualisieren", (route) => route.fulfill({ json: extern }));
    await page.waitForTimeout(1500);
    await page.reload();
    await planungOeffnen(page);

    // Ticket 595: Vorausgewählt sind 8 bis 22 Uhr und zwei Stunden am Tag, beides lässt sich ändern.
    await page.getByRole("button", { name: de["planung.schritt.zeit"], exact: true }).click();
    const zelle = (stunde: number) =>
      page.getByRole("button", { name: de["planung.raster_zelle"].replace("{tag}", "Mo").replace("{stunde}", String(stunde)), exact: true });
    for (const [stunde, gesperrt] of [[7, "true"], [8, "false"], [21, "false"], [22, "true"]] as const) {
      await expect(zelle(stunde)).toHaveAttribute("aria-pressed", gesperrt);
    }
    await expect(page.getByLabel(de["planung.hoechstens"])).toHaveValue("2");
    await page.getByRole("button", { name: de["planung.raster_stunde"].replace("{stunde}", "2"), exact: true }).click();
    await expect(page.getByText("Das reicht", { exact: false }).first()).toBeVisible();
    await expect(page.getByText(de["planung.extern_veraltet"].replace("{name}", "Stundenplan"))).toBeVisible();
    const montag = page.getByRole("button", { name: "Mo 2 Uhr gesperrt", exact: true });
    await expect(montag).toHaveAttribute("aria-pressed", "false");
    await montag.click();
    await expect(montag).toHaveAttribute("aria-pressed", "true");
    await bild(page, `${String(breite)}-5-zeit`);
    await page.getByLabel(de["planung.hoechstens"]).selectOption("0.5");
    await expect(page.getByText("Es fehlen", { exact: false }).first()).toBeVisible();
    await bild(page, `${String(breite)}-5-zeit-knapp`);
    await page.getByLabel(de["planung.hoechstens"]).selectOption("2");
    await weiter.click();
    await expect(page.getByRole("img", { name: de["planung.wichtig"] })).toHaveCount(3);
    await page.getByLabel(de["planung.frage.naechsterSchritt"]).fill("Mehl abwiegen");
    await bild(page, `${String(breite)}-6-umsetzung`);
    await weiter.click();
    await bild(page, `${String(breite)}-7-plan`);

    // Ticket 670: "Am Anfang mehr" ist vorausgewählt, die andere Wahl rechnet sofort neu.
    const verteilung = page.getByRole("group", { name: de["planung.verteilung"] });
    await expect(verteilung.getByRole("button", { name: de["planung.verteilung.anfang"] })).toHaveAttribute("aria-pressed", "true");
    const zeiten = () => page.locator(".planung-wann").allTextContents();
    const vorher = await zeiten();
    await verteilung.getByRole("button", { name: de["planung.verteilung.gleichmaessig"] }).click();
    await expect.poll(zeiten).not.toEqual(vorher);

    const lerntermine = async () => ((await (await page.request.get("/api/termine")).json()) as { art: string }[]).filter((x) => x.art === "lerntermin").length;
    expect(await lerntermine()).toBe(0);
    await page.getByRole("button", { name: de["planung.in_kalender"] }).click();
    // Ticket 661: Beim ersten Plan fragt Turned einmal, was daneben gilt. Das Routineziel ist vorausgewählt.
    const zielfrage = page.getByRole("dialog", { name: de["profil.ziel_setzen"] });
    await expect(zielfrage.getByRole("button", { name: de["profil.routineziel_behalten"] })).toHaveAttribute("aria-pressed", "true");
    await expect(zielfrage.getByTestId("ziel-wert")).toHaveText("15");
    await bild(page, `${String(breite)}-8-zielfrage`);
    await zielfrage.getByRole("button", { name: de["profil.nur_plan"] }).click();
    await expect(zielfrage.getByTestId("ziel-wert")).toBeHidden();
    await bild(page, `${String(breite)}-9-nur-plan`);
    await zielfrage.getByRole("button", { name: de["profil.ziel_speichern"] }).click();
    await expect(zielfrage).toBeHidden();
    // Ticket 648: Der Abschluss nennt den Anfang, "Fertig" führt zur Übersicht.
    await expect(page.getByRole("heading", { name: de["planung.steht"] })).toBeVisible();
    await expect(page.getByText("Mehl abwiegen")).toBeVisible();
    await bild(page, `${String(breite)}-7-steht`);
    expect(await lerntermine()).toBeGreaterThan(2);
    // Nichts ragt über den Rand.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    await page.getByRole("button", { name: de["planung.fertig"] }).click();
    await expect(page.locator(".planung-seite")).toHaveCount(0);

    // Der Plan bleibt: Er öffnet sich mit der Zusammenfassung und allen Angaben.
    await page.reload();
    await planungOeffnen(page);
    await expect(page.getByText("Brotbacken: Ich backe allein ein Sauerteigbrot.")).toBeVisible();
    await bild(page, `${String(breite)}-8-wieder`);

    // Ticket 595: "Erledigt" an der einzigen Prüfung sagt, dass die Planung morgen in den Papierkorb kommt.
    await page.getByRole("button", { name: de["planung.schritt.termine"], exact: true }).click();
    await page.getByRole("button", { name: "Prüfung Brot" }).click();
    await page.getByRole("button", { name: de["termin.erledigt"], exact: true }).click();
    await expect(page.getByText(de["termin.erledigt_planung"].replace("{name}", "Prüfung Brot").replace("{thema}", "Brotbacken"))).toBeVisible();
    await bild(page, `${String(breite)}-9-erledigt`);
  });
}

for (const breite of [1280, 390]) {
  test(`Planung bei ${String(breite)} px: angelegte Termine stehen in der Liste, Verlassen behält alles, Abbrechen fragt nach`, async ({ person: { page } }) => {
    for (const name of ["Brotbacken", "Kardiologie"]) await page.request.post("/api/themen", { headers: ursprung, data: { name } });
    await page.reload();
    await page.setViewportSize({ width: breite, height: 844 });
    await planungOeffnen(page);
    await expect(page.getByRole("checkbox", { name: "Brotbacken" })).toBeVisible();
    await expect(page.getByRole("button", { name: de["planung.abbrechen"] })).toBeHidden();
    await page.getByRole("checkbox", { name: "Brotbacken" }).check();
    await page.getByLabel(de["planung.stunden"]).fill("6");
    await page.getByRole("button", { name: de["planung.weiter"], exact: true }).click();

    // Jede Art, dazu ein geplantes, ein anderes und kein Thema und ein Tag in der Vergangenheit.
    const faelle = [
      ["pruefung", "Brotbacken", 8],
      ["abgabe", "Kardiologie", 9],
      ["lerntermin", "Brotbacken", 3],
      ["lerntermin", "Kardiologie", 4],
      ["meilenstein", de["termin.ohne_thema"], 5],
      ["uebrige", de["termin.ohne_thema"], -2],
    ] as const;
    const liste = page.locator(".planung-termine");
    for (const [i, [art, thema, tage]] of faelle.entries()) {
      await page.getByRole("button", { name: de["termin.hinzufuegen"] }).click();
      const formular = page.getByRole("dialog", { name: de["termin.titel_neu"] });
      await formular.getByLabel(de["termin.name"], { exact: true }).fill(`Eintrag ${String(i)}`);
      await formular.getByLabel(de["termin.thema"], { exact: true }).selectOption(thema);
      await formular.getByRole("radio", { name: de[TERMINART_TEXT[art]], exact: true }).click();
      await formular.getByLabel(de["termin.datum"], { exact: true }).fill(inTagen(tage));
      await formular.getByRole("button", { name: de["termin.speichern"] }).click();
      await expect(liste.getByText(`Eintrag ${String(i)}`)).toBeVisible();
    }
    await expect(liste.locator(".termin")).toHaveCount(faelle.length);
    // Der vergangene zeigt sein Datum, nicht "heute".
    await expect(liste.getByText(de["termin.heute"], { exact: true })).toHaveCount(0);
    await bild(page, `${String(breite)}-600-termine`);

    // Verlassen gleich nach einer Eingabe: Sie steht nach dem Öffnen noch da.
    await page.getByRole("button", { name: de["planung.weiter"], exact: true }).click();
    await page.getByLabel(de["planung.frage.zielErkennbar"]).fill("Ein Sauerteigbrot");
    const gespeichert = page.waitForResponse((r) => r.url().includes("/api/planung/themen/") && r.request().method() === "PATCH");
    await page.getByRole("button", { name: de["profil.zurueck"], exact: true }).click();
    await gespeichert;
    await expect(page.getByRole("heading", { name: de["planung.titel"], exact: true })).toBeHidden();
    await planungOeffnen(page);
    await expect(page.getByLabel(de["planung.stunden"])).toHaveValue("6");
    await page.getByRole("button", { name: de["planung.schritt.ziel"], exact: true }).click();
    await expect(page.getByLabel(de["planung.frage.zielErkennbar"])).toHaveValue("Ein Sauerteigbrot");

    // Mit der Tastatur: Escape lässt alles stehen, erst der zweite Knopf bricht ab.
    const abbrechen = page.getByRole("button", { name: de["planung.abbrechen"], exact: true });
    await abbrechen.focus();
    await page.keyboard.press("Enter");
    const frage = page.getByRole("alertdialog", { name: de["planung.abbrechen"] });
    await expect(frage.getByRole("button", { name: de["planung.weiter_planen"] })).toBeFocused();
    await bild(page, `${String(breite)}-600-abbrechen`);
    await page.keyboard.press("Escape");
    await expect(frage).toBeHidden();
    await expect(abbrechen).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(page.getByText(de["planung.abgebrochen"])).toBeVisible();
    await expect(page.getByRole("heading", { name: de["planung.titel"], exact: true })).toBeHidden();
    await planungOeffnen(page);
    await expect(page.getByRole("checkbox", { name: "Brotbacken" })).not.toBeChecked();
  });
}

for (const breite of [1280, 390]) {
  test(`Planung bei ${String(breite)} px: Die Reserve geht erst nach der Warnung aus, mit Maus und Tastatur (Ticket 598)`, async ({ person: { page } }) => {
    await page.request.post("/api/themen", { headers: ursprung, data: { name: "Kardiologie" } });
    await page.reload();
    await page.setViewportSize({ width: breite, height: 844 });
    await planungOeffnen(page);
    await page.getByRole("checkbox", { name: "Kardiologie" }).check();
    await page.getByLabel(de["planung.stunden"]).fill("10");
    const zumSchritt = () => page.getByRole("button", { name: de["planung.schritt.zeit"], exact: true }).click();
    await zumSchritt();
    const schalter = page.getByRole("switch", { name: de["planung.reserve"] });
    const warnung = page.getByRole("alert").filter({ hasText: de["planung.reserve_warnung"] });
    const behalten = warnung.getByRole("button", { name: de["planung.reserve_behalten"] });
    await expect(schalter).toBeChecked();
    await expect(page.getByText("12 h nötig", { exact: false }).first()).toBeVisible();
    await expect(page.getByText(de["planung.balken_reserve"].replace("{zeit}", "2 h")).first()).toBeVisible();
    await page.locator(".planung-vergleich").scrollIntoViewIfNeeded();
    await bild(page, `${String(breite)}-598-reserve`);

    // Mit der Tastatur: Der erste Knopf behält sie.
    await schalter.focus();
    await page.keyboard.press("Space");
    await expect(behalten).toBeFocused();
    await expect(schalter).toBeChecked();
    await bild(page, `${String(breite)}-598-warnung`);
    await page.keyboard.press("Enter");
    await expect(warnung).toBeHidden();
    await expect(schalter).toBeFocused();
    await expect(schalter).toBeChecked();
    await page.keyboard.press("Space");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(schalter).not.toBeChecked();

    // Einschalten ohne Frage, dann mit der Maus wieder aus. Der Stand übersteht das Neuladen.
    await schalter.click();
    await expect(schalter).toBeChecked();
    await expect(warnung).toBeHidden();
    await schalter.click();
    await warnung.getByRole("button", { name: de["planung.reserve_aus"] }).click();
    await expect(page.getByText("10 h nötig", { exact: false }).first()).toBeVisible();
    await expect(page.getByText(de["notiz.gespeichert"], { exact: true })).toBeVisible();
    await page.reload();
    await planungOeffnen(page);
    await zumSchritt();
    await expect(schalter).not.toBeChecked();
    await schalter.click();
    await expect(schalter).toBeChecked();
    await expect(page.getByText(de["notiz.gespeichert"], { exact: true })).toBeVisible();

    // Englisch, mit Warnung.
    await page.request.patch("/api/ich", { headers: ursprung, data: { sprache: "en" } });
    await page.reload();
    await planungOeffnen(page, en);
    await page.getByRole("button", { name: en["planung.schritt.zeit"], exact: true }).click();
    await page.getByRole("switch", { name: en["planung.reserve"] }).click();
    await expect(page.getByText(en["planung.reserve_warnung"])).toBeVisible();
    await page.locator(".planung-vergleich").scrollIntoViewIfNeeded();
    await bild(page, `${String(breite)}-598-englisch`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByRole("button", { name: en["planung.abbrechen"], exact: true }).click();
    await bild(page, `${String(breite)}-600-englisch`);
  });
}

// Ticket 661: Der Server bietet "Neu verteilen" nur am Sonntag an, darum kommt das Angebot hier aus einer Attrappe.
test("die Übersicht bietet offene Planzeit an, der Vorschlag kommt zu den Lernterminen dazu", async ({ person: { page } }) => {
  const thema = (await (await page.request.post("/api/themen", { headers: ursprung, data: { name: "Kardiologie" } })).json()) as { id: string };
  const plan = (await (await page.request.post("/api/planung/themen", { headers: ursprung, data: { themaId: thema.id } })).json()) as { teile: { id: string }[] };
  await page.request.patch(`/api/planung/themen/${plan.teile[0]?.id ?? ""}`, { headers: ursprung, data: { stunden: 6 } });
  await page.request.patch("/api/planung/zeit", { headers: ursprung, data: { maxStunden: 2 } });
  await page.request.put("/api/planung/lerntermine", { headers: ursprung, data: { lerntermine: [{ themaId: thema.id, name: "Lernen: Kardiologie", datum: inTagen(2), uhrzeit: "10:00", endeUhrzeit: "11:00" }] } });
  await page.request.patch("/api/ich", { headers: ursprung, data: { zielWahl: "routine" } });
  let offen = true;
  await page.route("**/api/profil", async (route) => {
    const antwort = await route.fetch();
    await route.fulfill({ json: { ...((await antwort.json()) as object), nachholen: offen } });
  });
  await page.route("**/api/planung", async (route) => {
    const antwort = await route.fetch();
    await route.fulfill({ json: { ...((await antwort.json()) as object), nachholen: offen ? [{ themaId: thema.id, minuten: 90 }] : [] } });
  });
  await page.reload();
  await expect(page.getByText(de["planung.nachholen_uebersicht"])).toBeVisible();
  await bild(page, "661-uebersicht");
  await page.getByRole("button", { name: de["planung.nachholen_knopf"] }).click();
  await expect(page.getByText("Vom Plan noch offen: Kardiologie 1.5 h")).toBeVisible();
  await bild(page, "661-angebot");
  await page.getByRole("button", { name: de["planung.nachholen_knopf"] }).click();
  await bild(page, "661-vorschlag");
  offen = false;
  await page.getByRole("button", { name: de["planung.in_kalender"] }).click();
  await expect(page.getByText(/^Im Kalender stehen [2-9] künftige Lerntermine/)).toBeVisible();
  await expect(page.getByRole("dialog", { name: de["profil.ziel_setzen"] })).toBeHidden();
  // Anfragen, die noch durch die Attrappen laufen, brächen sonst am Ende des Tests ab.
  await page.unrouteAll({ behavior: "wait" });
});
