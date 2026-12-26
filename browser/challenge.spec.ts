import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 39: XP-Challenge in der Ansicht "Gemeinsam lernen" wie im Mockup (04-oberflaeche.md, "Challenge"). Die
// erstellende Person lädt einen Freund ein. Er sieht vor dem Beitritt die Namen und den Hinweis, wer was sieht, danach
// Balken mit "XP/Ziel XP" wie "320/500 XP".

// Ordner für die Screenshots zu Ticket 273.
const BILDER = process.env.TURNED_BILDER_273 ?? "browser/ergebnisse/bilder-273";

// Schreibende Anfragen an /api brauchen den Kopf Origin (Herkunftsprüfung in src/server/app.ts). Der Browser setzt ihn
// selbst, page.request nicht (Ticket 177).
const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };

test("Challenge erstellen, Freund einladen, Beitreten, beide sehen einander mit XP", async ({ person, zweitePerson }) => {
  const a = person;
  const b = await zweitePerson();
  const einladung = await a.page.request.post("/api/freunde/einladungen", { headers: ursprung });
  const { token } = (await einladung.json()) as { token: string };
  expect((await b.page.request.post(`/api/einladung/${token}`, { headers: ursprung })).status()).toBe(204);

  await a.page.getByRole("button", { name: de["gemeinsam.oeffnen"] }).click();
  await expect(a.page.getByRole("heading", { name: de["gemeinsam.titel"] })).toBeVisible();
  const neu = a.page.getByRole("region", { name: de["challenge.neu"] });
  await neu.getByRole("spinbutton", { name: de["challenge.ziel"] }).fill("500");
  await neu.getByRole("button", { name: de["challenge.erstellen"] }).click();

  const karte = a.page.getByRole("region", { name: de["challenge.titel"], exact: true });
  await expect(karte).toContainText("0/500 XP");
  await karte.getByRole("combobox", { name: de["challenge.freund_waehlen"] }).selectOption(b.benutzername);
  await karte.getByRole("button", { name: de["challenge.einladen"] }).click();
  await expect(a.page.getByRole("status")).toHaveText(`${b.benutzername} ist eingeladen`);

  await b.page.getByRole("button", { name: de["gemeinsam.oeffnen"] }).click();
  const karteB = b.page.getByRole("region", { name: de["challenge.titel"], exact: true });
  await expect(karteB).toContainText(a.benutzername);
  await expect(karteB.getByText(de["challenge.hinweis_vorher"])).toBeVisible();
  await karteB.getByRole("button", { name: de["challenge.beitreten"] }).click();

  await expect(karteB.getByRole("button", { name: de["challenge.austreten"] })).toBeVisible();
  await expect(karteB.getByText(a.benutzername)).toBeVisible();
  await expect(karteB.getByText("0/500 XP")).toHaveCount(2);

  await a.page.reload();
  await a.page.getByRole("button", { name: de["gemeinsam.oeffnen"] }).click();
  await expect(a.page.getByRole("region", { name: de["challenge.titel"], exact: true })).toContainText(b.benutzername);
});

// Ticket 169: Lernziel-Challenge wie die Karte im Mockup ("Drachenkunde · alle Lernziele bis 12.12.", "0/2"). Die
// erstellende Person wählt Lernziele aus einem eigenen Thema. Wer beitritt, bekommt ein neues Thema mit einer Kopie.
test("Lernziel-Challenge aus eigenen Lernzielen, Beitreten legt ein eigenes Thema an", async ({ person, zweitePerson }) => {
  const a = person;
  const b = await zweitePerson();
  const einladung = await a.page.request.post("/api/freunde/einladungen", { headers: ursprung });
  const { token } = (await einladung.json()) as { token: string };
  expect((await b.page.request.post(`/api/einladung/${token}`, { headers: ursprung })).status()).toBe(204);
  const thema = await a.page.request.post("/api/themen", { headers: ursprung, data: { name: "Drachen" } });
  const { id: themaId } = (await thema.json()) as { id: string };
  const lernziele = ["Feuer erklären", "Flug erklären"].map((wortlaut) => ({ wortlaut, denkstufe: "understand", erkennbarAn: "" }));
  expect((await a.page.request.post(`/api/themen/${themaId}/lernziele`, { headers: ursprung, data: { lernziele } })).status()).toBe(201);

  await a.page.reload();
  await a.page.getByRole("button", { name: de["gemeinsam.oeffnen"] }).click();
  const neu = a.page.getByRole("region", { name: de["challenge.neu"] });
  await neu.getByRole("radio", { name: de["challenge.art_lernziele"] }).click();
  await neu.getByRole("textbox", { name: de["challenge.name"] }).fill("Drachenkunde");
  await neu.getByRole("combobox", { name: de["challenge.thema_waehlen"] }).selectOption({ label: "Drachen" });
  await neu.getByRole("checkbox", { name: "Feuer erklären" }).check();
  await neu.getByRole("checkbox", { name: "Flug erklären" }).check();
  await neu.getByRole("button", { name: de["challenge.erstellen"] }).click();

  const karte = a.page.getByRole("region", { name: de["challenge.titel"], exact: true });
  await expect(karte).toContainText("Drachenkunde · alle Lernziele bis");
  await expect(karte.getByText("0/2")).toBeVisible();
  await karte.getByRole("combobox", { name: de["challenge.freund_waehlen"] }).selectOption(b.benutzername);
  await karte.getByRole("button", { name: de["challenge.einladen"] }).click();
  await expect(a.page.getByRole("status")).toHaveText(`${b.benutzername} ist eingeladen`);

  await b.page.getByRole("button", { name: de["gemeinsam.oeffnen"] }).click();
  const karteB = b.page.getByRole("region", { name: de["challenge.titel"], exact: true });
  await karteB.getByText(de["challenge.lernziele"]).click();
  await expect(karteB.getByText("Flug erklären")).toBeVisible();
  await karteB.getByRole("button", { name: de["challenge.beitreten"] }).click();

  await expect(karteB.getByText("0/2")).toHaveCount(2);
  const nav = await leisteOeffnen(b.page);
  await expect(nav.getByRole("button", { name: "Drachenkunde", exact: true })).toBeVisible();
});

// Ticket 273: Die anlegende Person korrigiert ihre Challenge, solange sie allein ist. Tritt jemand bei, während das
// Formular offen ist, liest sie den Grund, und "Ändern" ist weg.
test("Challenge ändern, bis jemand beitritt", async ({ person, zweitePerson }) => {
  const a = person;
  const b = await zweitePerson();
  const einladung = await a.page.request.post("/api/freunde/einladungen", { headers: ursprung });
  const { token } = (await einladung.json()) as { token: string };
  expect((await b.page.request.post(`/api/einladung/${token}`, { headers: ursprung })).status()).toBe(204);
  const angelegt = await a.page.request.post("/api/challenges", { headers: ursprung, data: { zielXp: 5000, ende: "2099-12-13" } });
  const { id } = (await angelegt.json()) as { id: string };
  expect((await a.page.request.post(`/api/challenges/${id}/einladen`, { headers: ursprung, data: { benutzername: b.benutzername } })).status()).toBe(204);

  await a.page.getByRole("button", { name: de["gemeinsam.oeffnen"] }).click();
  const karte = a.page.getByRole("region", { name: de["challenge.titel"], exact: true });
  await karte.screenshot({ path: `${BILDER}/app-karte.png` });
  await karte.getByRole("button", { name: de["challenge.aendern"] }).click();
  const formular = karte.getByRole("form", { name: de["challenge.aendern"] });
  await formular.getByRole("spinbutton", { name: de["challenge.ziel"] }).fill("500");
  await formular.getByLabel(de["challenge.ende"]).fill("2099-12-12");
  await a.page.screenshot({ path: `${BILDER}/app-formular.png`, fullPage: true });
  await formular.getByRole("button", { name: de["challenge.lernziel_speichern"] }).click();
  await expect(karte).toContainText("500 XP bis 12.12.");
  await expect(formular).toHaveCount(0);

  await karte.getByRole("button", { name: de["challenge.aendern"] }).click();
  expect((await b.page.request.post(`/api/challenges/${id}/beitreten`, { headers: ursprung })).status()).toBe(204);
  await formular.getByRole("spinbutton", { name: de["challenge.ziel"] }).fill("900");
  await formular.getByRole("button", { name: de["challenge.lernziel_speichern"] }).click();
  await expect(a.page.getByText(de["challenge.schon_beigetreten"])).toBeVisible();
  await a.page.screenshot({ path: `${BILDER}/app-abgelehnt.png`, fullPage: true });
  await expect(karte).toContainText(b.benutzername);
  await expect(karte).toContainText("500 XP bis 12.12.");
  await expect(karte.getByRole("button", { name: de["challenge.aendern"] })).toHaveCount(0);
});

test("Lernziel-Challenge umbenennen, das eigene Thema heisst mit", async ({ person: { page } }) => {
  const thema = await page.request.post("/api/themen", { headers: ursprung, data: { name: "Drachen" } });
  const { id: themaId } = (await thema.json()) as { id: string };
  const lernziele = [{ wortlaut: "Feuer erklären", denkstufe: "understand", erkennbarAn: "" }];
  const gespeichert = await page.request.post(`/api/themen/${themaId}/lernziele`, { headers: ursprung, data: { lernziele } });
  const [lernziel] = (await gespeichert.json()) as { id: string }[];
  const data = { name: "Drachenkudne", ende: "2099-12-12", lernziele: [lernziel?.id] };
  expect((await page.request.post("/api/challenges", { headers: ursprung, data })).status()).toBe(201);
  await page.reload();
  await page.getByRole("button", { name: de["gemeinsam.oeffnen"] }).click();
  const karte = page.getByRole("region", { name: de["challenge.titel"], exact: true });
  await karte.getByRole("button", { name: de["challenge.aendern"] }).click();
  await karte.getByRole("textbox", { name: de["challenge.name"] }).fill("Drachenkunde");
  await page.screenshot({ path: `${BILDER}/app-formular-lernziele.png`, fullPage: true });
  await karte.getByRole("button", { name: de["challenge.lernziel_speichern"] }).click();
  await expect(karte).toContainText("Drachenkunde · alle Lernziele bis 12.12.");
  const nav = await leisteOeffnen(page);
  await expect(nav.getByRole("button", { name: "Drachenkunde", exact: true })).toBeVisible();
});
