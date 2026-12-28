import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 35: Themenseite komplett. Lernziele mit Stand, Spalte "Wichtig" und Haken "Kann ich", Plan der Lernziele,
// Minuten bis alles sitzt und Grafik "Sicherheit gegen Ergebnis", wie im Mockup.

const LERNZIELE = [
  { wortlaut: "die Ursachen der Herzinsuffizienz nennen", denkstufe: "remember", erkennbarAn: "", grundlagen: [] },
  { wortlaut: "die Stadien nach NYHA einteilen", denkstufe: "apply", erkennbarAn: "", grundlagen: [0] },
];

test("Lernziele mit Stand, Priorität per Klick, selbst abhaken, Plan und Minuten bis alles sitzt", async ({
  person: { page },
  baseURL,
}) => {
  const kopf = { origin: baseURL ?? "" };
  const thema = await page.request.post("/api/themen", { headers: kopf, data: { name: "Kardiologie" } });
  const { id } = (await thema.json()) as { id: string };
  await page.request.post(`/api/themen/${id}/lernziele`, { headers: kopf, data: { lernziele: LERNZIELE } });
  await page.reload();
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: "Kardiologie", exact: true }).click();

  const lernziele = page.getByRole("region", { name: de["lernziele.titel"] });
  const zeilen = lernziele.getByRole("listitem");
  await expect(zeilen).toHaveCount(2);
  await expect(zeilen.nth(0)).toContainText(de["stand.open"]);
  // Zwei offene Lernziele zu je 15 Minuten.
  await expect(page.getByTitle(de["thema.bis_alles_sitzt"].replace("{zeit}", "30 min"))).toHaveText(/30 min/);

  const wichtig = zeilen.nth(0).getByRole("button", { name: new RegExp(de["lernziele.wichtig"]) });
  await expect(wichtig).toHaveText(de["prioritaet.normal"]);
  await wichtig.click();
  await expect(wichtig).toHaveText(de["prioritaet.hoch"]);
  await wichtig.click();
  await expect(wichtig).toHaveText(de["prioritaet.niedrig"]);

  const haken = zeilen.nth(0).getByRole("checkbox", { name: de["lernziele.kann_ich"] });
  await haken.click();
  await expect(haken).toBeChecked();
  await expect(zeilen.nth(0)).toContainText(de["stand.selbst"]);
  await expect(page.getByTitle(de["thema.bis_alles_sitzt"].replace("{zeit}", "15 min"))).toBeVisible();

  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Kardiologie", exact: true }).click();
  const zeilenNeu = page.getByRole("region", { name: de["lernziele.titel"] }).getByRole("listitem");
  await expect(zeilenNeu.nth(0).getByRole("button", { name: new RegExp(de["lernziele.wichtig"]) })).toHaveText(
    de["prioritaet.niedrig"],
  );
  await expect(zeilenNeu.nth(0).getByRole("checkbox", { name: de["lernziele.kann_ich"] })).toBeChecked();
  await zeilenNeu.nth(0).getByRole("checkbox", { name: de["lernziele.kann_ich"] }).click();
  await expect(zeilenNeu.nth(0)).toContainText(de["stand.open"]);

  // Plan: ein Kasten pro Lernziel, L2 baut auf L1 auf. Seit Ticket 300 als Netz mit Kurznummer und Wortlaut.
  await page.getByRole("button", { name: de["lernziele.plan"] }).click();
  const plan = page.getByRole("group", { name: de["lernziele.plan"] });
  await expect(plan.locator("[data-lz]").filter({ hasText: LERNZIELE[0]?.wortlaut ?? "" })).toContainText("L1");
  await expect(plan.locator("title").filter({ hasText: /^L1 → L2/ })).toHaveCount(1);

  const grafik = page.getByRole("region", { name: de["sicherheit.titel"] });
  await expect(grafik.getByText(de["sicherheit.zu_wenig"])).toBeVisible();
});

// Ticket 168, seit Ticket 301 mit den Gesten des Netzes: Den Punkt eines Lernziels auf ein anderes ziehen setzt einen
// Pfeil, antippen entfernt ihn. Klick auf ein Schritticon öffnet den Pfad als Liste, Pfeiltasten verschieben. Doppelklick
// ändert den Namen. Der Pfeil zurück nimmt die letzte Änderung zurück, "Vorschlag von Turny" setzt zurück.
test("Plan direkt ändern: verbinden, Pfeil entfernen, Pfad ordnen, umbenennen, zurück und zurücksetzen", async ({
  person: { page },
  baseURL,
}) => {
  const kopf = { origin: baseURL ?? "" };
  const thema = await page.request.post("/api/themen", { headers: kopf, data: { name: "Nephrologie" } });
  const { id } = (await thema.json()) as { id: string };
  const ohneGrundlagen = LERNZIELE.map((l) => ({ ...l, grundlagen: [] }));
  await page.request.post(`/api/themen/${id}/lernziele`, { headers: kopf, data: { lernziele: ohneGrundlagen } });
  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Nephrologie", exact: true }).click();
  await page.getByRole("button", { name: de["lernziele.plan"] }).click();
  const plan = page.getByRole("group", { name: de["lernziele.plan"] });
  const kasten = (kurz: string) => plan.locator("[data-lz]").filter({ hasText: new RegExp(`^${kurz} `) });
  const zurueck = page.getByRole("button", { name: de["lernziele.plan_zuruecksetzen"] });
  await expect(zurueck).toBeHidden();

  // Ticket 605: Ein Klick wählt das Lernziel und ändert nichts, alles andere geht ohne Stift. Ticket 592: ohne Tabelle darunter.
  await kasten("L2").click();
  await expect(kasten("L2")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("group", { name: de["netz.gewaehlt"] })).toHaveCount(0);
  await expect(page.getByRole("button", { name: de["netz.zurueck"] })).toHaveCount(0);
  await expect(kasten("L1").locator("[data-punkt]")).toHaveCSS("opacity", "0");

  // Punkt von L2 auf L1 ziehen: L1 baut auf L2 auf.
  await kasten("L2").hover();
  const plus = await kasten("L2").locator("[data-punkt]").boundingBox();
  const nach = await kasten("L1").boundingBox();
  if (!plus || !nach) throw new Error("Kein Kasten");
  await page.mouse.move(plus.x + plus.width / 2, plus.y + plus.height / 2);
  await page.mouse.down();
  await page.mouse.move(nach.x + nach.width / 2, nach.y + nach.height / 2, { steps: 5 });
  await page.mouse.up();
  const pfeil = plan.getByRole("button", { name: /L2 → L1/ });
  await expect(pfeil).toHaveCount(1);
  await expect(zurueck).toBeVisible();
  await pfeil.focus();
  await page.keyboard.press("Enter");
  await expect(pfeil).toHaveCount(0);

  // Ticket 550: Verbinden mit der Tastatur, Punkt und dann Lernziel mit Enter.
  await kasten("L2").locator("[data-punkt]").focus();
  await page.keyboard.press("Enter");
  await kasten("L1").focus();
  await page.keyboard.press("Enter");
  await expect(pfeil).toHaveCount(1);
  // Mit der Maus: Punkt und dann Lernziel anklicken.
  await pfeil.focus();
  await page.keyboard.press("Enter");
  await expect(pfeil).toHaveCount(0);
  await kasten("L2").hover();
  await kasten("L2").locator("[data-punkt]").click();
  await kasten("L1").click();
  await expect(pfeil).toHaveCount(1);
  // Ticket 605: Ein Klick auf den Pfeil entfernt ihn sofort, der Pfeil zurück steht da.
  // Eine senkrechte Linie hat keine Breite, darum gilt sie für Playwright als unsichtbar.
  const linie = await pfeil.boundingBox();
  if (!linie) throw new Error("Kein Pfeil");
  await page.mouse.click(linie.x + linie.width / 2, linie.y + linie.height / 2);
  await expect(pfeil).toHaveCount(0);
  await expect(page.getByRole("button", { name: de["netz.zurueck"] })).toBeVisible();

  // Pfad als Liste: L2 eins nach oben.
  await plan.getByRole("button", { name: new RegExp(`^L2: `) }).click();
  const pfad = page.getByRole("group", { name: de["netz.pfad"] });
  // Ticket 550: Zwei Klicks auf Zeilen tauschen nichts.
  await pfad.getByRole("listitem", { name: /^1\. L1 / }).click();
  await pfad.getByRole("listitem", { name: /^2\. L2 / }).click();
  await expect(pfad.getByRole("listitem", { name: /^1\. L1 / })).toBeVisible();
  await page.keyboard.press("ArrowUp");
  await expect(pfad.getByRole("listitem", { name: /^1\. L2 / })).toBeVisible();
  await expect(zurueck).toBeVisible();
  await page.getByRole("button", { name: de["netz.zurueck"] }).click();
  await expect(pfad.getByRole("listitem", { name: /^1\. L1 / })).toBeVisible();
  await expect(zurueck).toBeHidden();

  // Ticket 463: Scheitert der Pfeil zurück, geht er danach noch einmal. Eine gescheiterte Änderung nimmt er nicht zurück,
  // sondern die gelungene davor.
  const speichernScheitert = () => page.route("**/api/themen/*/lernzielplan", (route) => route.fulfill({ status: 500, json: { code: "fehler" } }));
  const zurueckPfeil = page.getByRole("button", { name: de["netz.zurueck"] });
  const antwort = () => page.waitForResponse((r) => r.url().endsWith("/lernzielplan") && r.request().method() === "PUT");
  await speichernScheitert();
  await Promise.all([antwort(), zurueckPfeil.click()]);
  await expect(pfeil).toHaveCount(0);
  await page.unroute("**/api/themen/*/lernzielplan");
  await Promise.all([antwort(), zurueckPfeil.click()]);
  await expect(pfeil).toHaveCount(1);
  await speichernScheitert();
  await pfeil.focus();
  await Promise.all([antwort(), page.keyboard.press("Enter")]);
  await expect(pfeil).toHaveCount(1);
  await page.unroute("**/api/themen/*/lernzielplan");
  await Promise.all([antwort(), zurueckPfeil.click()]);
  await expect(pfeil).toHaveCount(0);

  // Doppelklick ändert den Namen.
  await kasten("L1").dblclick();
  await page.getByRole("textbox", { name: de["netz.name"] }).fill("Ursachen der Herzinsuffizienz aufzählen");
  await page.keyboard.press("Enter");
  await expect(kasten("L1")).toContainText("Ursachen der Herzinsuffizienz aufzählen");
});

// Ticket 304: Löschen steht hinter dem Stift eines Lernziels, fragt nach und legt das Lernziel in den Papierkorb.
test("Lernziel löschen hinter dem Stift, mit Rückfrage", async ({ person: { page }, baseURL }) => {
  const kopf = { origin: baseURL ?? "" };
  const { id } = (await (await page.request.post("/api/themen", { headers: kopf, data: { name: "Nephrologie" } })).json()) as { id: string };
  await page.request.post(`/api/themen/${id}/lernziele`, { headers: kopf, data: { lernziele: LERNZIELE } });
  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Nephrologie", exact: true }).click();

  const zeilen = page.getByRole("region", { name: de["lernziele.titel"] }).getByRole("listitem");
  await expect(zeilen).toHaveCount(2);
  await expect(zeilen.getByRole("button", { name: de["loeschen"] })).toHaveCount(0);
  await zeilen.nth(0).getByRole("button", { name: de["lernziele.bearbeiten"] }).click();
  await zeilen.nth(0).getByRole("button", { name: de["loeschen"] }).click();
  const rueckfrage = page.getByRole("alertdialog", { name: de["loeschen"] });
  await expect(rueckfrage).toContainText(de["lernziel.loeschen_frage"].replace("{kurz}", "L1"));
  await rueckfrage.getByRole("button", { name: de["loeschen"] }).click();

  await expect(zeilen).toHaveCount(1);
  await expect(zeilen.nth(0)).toContainText("L2");
  const papierkorb = (await (await page.request.get("/api/papierkorb")).json()) as { art: string; titel: string }[];
  expect(papierkorb).toEqual([expect.objectContaining({ art: "lernziel", titel: LERNZIELE[0]?.wortlaut })]);
});
