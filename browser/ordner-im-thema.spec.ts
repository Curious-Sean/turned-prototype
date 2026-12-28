import { de, eintrag, expect, leisteOeffnen, menuePunkt, test, themaVorbereiten } from "./fixtures";

// Ticket 577: Ein Thema hat eigene Ordner für seine Sessions, eigenen Notizen und Skizzen.
test("Ordner im Thema: anlegen, Session hinein und heraus, ordnen, löschen und wiederherstellen", async ({ person: { page } }) => {
  const kopf = { origin: process.env["TURNED_BROWSER_URL"] ?? "" };
  await themaVorbereiten(page, "Herz");
  const { themen } = (await (await page.request.get("/api/themen")).json()) as { themen: { id: string }[] };
  const lernziele = [{ wortlaut: "die Vorlast erklären", denkstufe: "understand", erkennbarAn: "", grundlagen: [] }];
  const angelegt = await page.request.post(`/api/themen/${themen[0]?.id ?? ""}/lernziele`, { headers: kopf, data: { lernziele } });
  const lernzielIds = ((await angelegt.json()) as { id: string }[]).map((l) => l.id);
  for (const schwerpunkt of ["Klappen", "Vorlast"]) {
    const data = { themaId: themen[0]?.id, lernzielIds, schwerpunkt };
    expect((await page.request.post("/api/sessions", { headers: kopf, data })).ok()).toBe(true);
  }
  await page.reload();
  let nav = await leisteOeffnen(page);
  const thema = nav.locator(".leiste-thema");
  const ordner = (name: string) => thema.locator(".leiste-ordner").filter({ has: page.locator(".ordner-name", { hasText: name }) });
  const zeile = (name: string) => eintrag(nav, name).locator("xpath=..");
  const session = (name: string) => nav.locator(".leiste-session").filter({ hasText: name });
  const reihenfolge = () => thema.locator(".ordner-name .text").allInnerTexts();
  const name = nav.getByRole("textbox", { name: de["leiste.ordnername"] });

  // Mit der Tastatur: Menü am Thema, Name, Enter. Das Thema klappt auf.
  await thema.locator("> .zeile").locator('button[aria-haspopup="menu"]').focus();
  await page.keyboard.press("Enter");
  await thema.getByRole("menuitem", { name: de["leiste.ordner_im_thema"] }).focus();
  if (process.env["BILDER"]) await page.screenshot({ path: `${process.env["BILDER"]}/ordner-im-thema-menue.png` });
  await page.keyboard.press("Enter");
  await name.fill("Klinik");
  await page.keyboard.press("Enter");
  await expect(ordner("Klinik")).toContainText(de["leiste.ordner_im_thema_leer"]);

  // Mit der Maus hinein, ohne Rückfrage, und mit "Rückgängig" zurück.
  await session("Vorlast").locator(".session-name").dragTo(eintrag(nav, "Klinik"));
  await expect(ordner("Klinik").locator(".leiste-session")).toHaveText(/Vorlast/);
  await expect(nav.getByRole("alertdialog")).toHaveCount(0);
  await page.getByRole("button", { name: de["leiste.abgelegt.zurueck"] }).click();
  await expect(ordner("Klinik").locator(".leiste-session")).toHaveCount(0);

  // Über das Menü hinein, die andere Session in einen zweiten Ordner.
  await menuePunkt(session("Vorlast"), de["leiste.session_ort"]);
  await session("Vorlast").locator(".auswahl").getByRole("button", { name: "Klinik" }).click();
  await expect(ordner("Klinik").locator(".leiste-session")).toHaveText(/Vorlast/);
  await menuePunkt(thema.locator("> .zeile"), de["leiste.ordner_im_thema"]);
  await name.fill("Anatomie");
  await page.keyboard.press("Enter");
  await menuePunkt(session("Klappen"), de["leiste.session_ort"]);
  await session("Klappen").locator(".auswahl").getByRole("button", { name: "Anatomie" }).click();
  await expect(ordner("Anatomie").locator(".leiste-session")).toHaveText(/Klappen/);
  if (process.env["BILDER"]) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await page.screenshot({ path: `${process.env["BILDER"]}/ordner-im-thema-${String(width)}.png` });
    }
    await page.setViewportSize({ width: 1280, height: 800 });
  }

  // Ordnen und heraus: Das eigene Thema ist das Ziel.
  expect(await reihenfolge()).toEqual(["Klinik", "Anatomie"]);
  await menuePunkt(zeile("Anatomie"), de["leiste.ordner_nach_oben"]);
  await expect.poll(reihenfolge).toEqual(["Anatomie", "Klinik"]);
  await menuePunkt(session("Klappen"), de["leiste.session_ort"]);
  await session("Klappen").locator(".auswahl").getByRole("button", { name: "Herz" }).click();
  await expect(ordner("Anatomie").locator(".leiste-session")).toHaveCount(0);
  await expect(thema.locator("> .ordner-inhalt > .leiste-session")).toHaveText(/Klappen/);

  // Umbenennen, dann löschen: Die Session geht mit und kommt mit dem Ordner zurück in ihr Thema.
  await menuePunkt(zeile("Klinik"), de["leiste.ordner_umbenennen"]);
  await nav.getByRole("textbox", { name: de["leiste.ordner_umbenennen"] }).fill("Station");
  await page.keyboard.press("Enter");
  await menuePunkt(zeile("Station"), de["leiste.ordner_loeschen"]);
  await expect(nav.getByRole("alertdialog")).toContainText(de["leiste.ordner_im_thema_loeschen_frage"].replace("{name}", "Station"));
  if (process.env["BILDER"]) await page.screenshot({ path: `${process.env["BILDER"]}/ordner-im-thema-loeschen.png` });
  await nav.getByRole("alertdialog").getByRole("button", { name: de["loeschen"], exact: true }).click();
  await expect(ordner("Station")).toHaveCount(0);
  await expect(session("Vorlast")).toHaveCount(0);
  const [weg] = (await (await page.request.get("/api/papierkorb")).json()) as { id: string }[];
  expect((await page.request.post(`/api/papierkorb/ordner/${weg?.id ?? ""}/wiederherstellen`, { headers: kopf, data: {} })).ok()).toBe(true);
  await page.reload();
  nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: de["leiste.sessions_zeigen"] }).click();
  await expect(ordner("Station").locator(".leiste-session")).toHaveText(/Vorlast/);
});
