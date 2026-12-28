import type { Locator } from "@playwright/test";
import { de, eintrag, expect, kategorieWaehlen, ordnerAnlegen, leisteOeffnen, menuePunkt, reihenfolgeErwarten, test, themaVorbereiten } from "./fixtures";

/** Die Zeile eines Ordners: sein Name und daneben drei Punkte und Plus (Ticket 309). */
function ordnerZeile(nav: Locator, name: string): Locator {
  return eintrag(nav, name).locator("xpath=..");
}

test("Ordner anlegen, umbenennen und mit ↑ ↓ umsortieren, Reihenfolge bleibt nach Neuladen", async ({
  person: { page },
}) => {
  let nav = await leisteOeffnen(page);
  await ordnerAnlegen(nav, "Anatomie");
  await expect(page.getByRole("status")).toContainText("Anatomie");
  await ordnerAnlegen(nav, "Biochemie");
  await ordnerAnlegen(nav, "Chirurgie");
  await reihenfolgeErwarten(nav, ["Anatomie", "Biochemie", "Chirurgie"]);

  await menuePunkt(ordnerZeile(nav, "Biochemie"), de["leiste.ordner_umbenennen"]);
  const eingabe = nav.getByRole("textbox", { name: de["leiste.ordner_umbenennen"] });
  await eingabe.fill("Physiologie");
  await nav.getByRole("button", { name: de["leiste.ordner_umbenennen_fertig"] }).click();
  await expect(eintrag(nav, "Physiologie")).toBeVisible();
  await expect(eintrag(nav, "Biochemie")).toHaveCount(0);

  // Der erste Ordner hat kein ↑, der letzte kein ↓.
  await ordnerZeile(nav, "Anatomie").locator('button[aria-haspopup="menu"]').click();
  await expect(ordnerZeile(nav, "Anatomie").getByRole("menuitem", { name: de["leiste.ordner_nach_oben"], exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await ordnerZeile(nav, "Chirurgie").locator('button[aria-haspopup="menu"]').click();
  await expect(ordnerZeile(nav, "Chirurgie").getByRole("menuitem", { name: de["leiste.ordner_nach_unten"], exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await menuePunkt(ordnerZeile(nav, "Chirurgie"), de["leiste.ordner_nach_oben"]);
  await reihenfolgeErwarten(nav, ["Anatomie", "Chirurgie", "Physiologie"]);
  await menuePunkt(ordnerZeile(nav, "Anatomie"), de["leiste.ordner_nach_unten"]);
  await reihenfolgeErwarten(nav, ["Chirurgie", "Anatomie", "Physiologie"]);

  await page.reload();
  nav = await leisteOeffnen(page);
  await reihenfolgeErwarten(nav, ["Chirurgie", "Anatomie", "Physiologie"]);
});

test("Thema in einen Ordner verschieben und wieder heraus", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Herzinsuffizienz");
  let nav = await leisteOeffnen(page);
  await ordnerAnlegen(nav, "Kardiologie");
  const ordner = eintrag(nav, "Kardiologie");
  await expect(ordner).toContainText("0");
  await expect(nav.getByText(de["leiste.ordner_leer"])).toBeVisible();

  await menuePunkt(nav.locator(".leiste-thema > .zeile").filter({ hasText: "Herzinsuffizienz" }), de["leiste.verschieben"]);
  await eintrag(nav, "Kardiologie").last().click();
  await expect(ordner).toContainText("1");
  await expect(nav.getByText(de["leiste.ordner_leer"])).toBeHidden();

  await page.reload();
  nav = await leisteOeffnen(page);
  const ordnerNeu = eintrag(nav, "Kardiologie");
  await expect(ordnerNeu).toContainText("1");
  // Zugeklappt verschwindet das Thema mit dem Ordner.
  await ordnerNeu.click();
  await expect(eintrag(nav, "Herzinsuffizienz")).toBeHidden();
  await ordnerNeu.click();
  await menuePunkt(nav.locator(".leiste-thema > .zeile").filter({ hasText: "Herzinsuffizienz" }), de["leiste.verschieben"]);
  await nav.getByRole("button", { name: de["leiste.ohne_ordner"] }).click();
  await expect(ordnerNeu).toContainText("0");
  await expect(eintrag(nav, "Herzinsuffizienz")).toBeVisible();
});

// Ticket 98: Ordner liegen beliebig tief. Ein Ordner wandert mit dem Pfeil in einen anderen, nie in sich selbst.
test("Ordner in einen Ordner verschieben und zurück auf die oberste Ebene", async ({ person: { page } }) => {
  const nav = await leisteOeffnen(page);
  await ordnerAnlegen(nav, "Vorklinik");
  await ordnerAnlegen(nav, "Anatomie");

  await menuePunkt(ordnerZeile(nav, "Anatomie"), de["leiste.ordner_verschieben"]);
  await nav.locator(".auswahl").getByRole("button", { name: "Vorklinik" }).click();
  await expect(eintrag(nav, "Vorklinik")).toContainText("1");

  // Der Oberordner bietet seinen Unterordner nicht als Ziel an; ohne andere Ordner hat er keinen Pfeil.
  await ordnerZeile(nav, "Vorklinik").locator('button[aria-haspopup="menu"]').click();
  await expect(ordnerZeile(nav, "Vorklinik").getByRole("menuitem", { name: de["leiste.ordner_verschieben"], exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await menuePunkt(ordnerZeile(nav, "Anatomie"), de["leiste.ordner_verschieben"]);
  await nav.getByRole("button", { name: de["leiste.oberste_ebene"] }).click();
  await expect(eintrag(nav, "Vorklinik")).toContainText("0");
});

// Ticket 98: Eine eigene Notiz unter "Nicht zugeordnet" wandert mit dem Pfeil in einen Ordner. Seit Ticket 207 findet die
// Person sie über den Filter "Nicht zugeordnet" der Suche.
test("eigene Notiz aus Nicht zugeordnet in einen Ordner verschieben", async ({ person: { page } }) => {
  const kopf = { origin: process.env.TURNED_BROWSER_URL ?? "" };
  const notiz = await page.request.post("/api/notizen", { headers: kopf, data: {} });
  expect(notiz.ok()).toBe(true);
  const { id } = (await notiz.json()) as { id: string };
  expect((await page.request.patch(`/api/notizen/${id}`, { headers: kopf, data: { titel: "Herzzyklus" } })).ok()).toBe(true);
  await page.reload();
  const nav = await leisteOeffnen(page);
  await ordnerAnlegen(nav, "Physiologie");
  await expect(eintrag(nav, "Herzzyklus")).toHaveCount(0);
  const gross = nav.getByRole("button", { name: de["leiste.suche.gross"] });
  const klein = nav.getByRole("button", { name: de["leiste.suche.klein"] });
  await gross.click();
  await kategorieWaehlen(nav, de["leiste.nicht_zugeordnet"]);
  const abschnitt = nav.getByRole("region", { name: de["leiste.nicht_zugeordnet"] });
  await abschnitt.getByRole("button", { name: de["leiste.notiz_verschieben"] }).click();
  await abschnitt.locator(".auswahl").getByRole("button", { name: "Physiologie" }).click();

  await expect(abschnitt).toHaveText(de["leiste.suche.keine"]);
  await klein.click();
  await expect(eintrag(nav, "Physiologie")).toContainText("1");
  await expect(eintrag(nav.locator(".ordner-inhalt"), "Herzzyklus")).toBeVisible();
});

test("Ziehen und Ablegen: Thema in einen Ordner und zurück auf die oberste Ebene (Ticket 187)", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Herzinsuffizienz");
  const nav = await leisteOeffnen(page);
  await ordnerAnlegen(nav, "Kardiologie");
  const ordner = eintrag(nav, "Kardiologie");
  const thema = eintrag(nav, "Herzinsuffizienz");

  await thema.dragTo(ordner);
  await expect(ordner).toContainText("1");
  await expect(eintrag(nav.locator(".ordner-inhalt"), "Herzinsuffizienz")).toBeVisible();

  // Die freie Fläche unter dem Baum ist die oberste Ebene.
  const baum = nav.locator(".ordner-baum");
  const flaeche = await baum.boundingBox();
  await thema.dragTo(baum, { targetPosition: { x: (flaeche?.width ?? 0) / 2, y: (flaeche?.height ?? 0) - 4 } });
  await expect(ordner).toContainText("0");
  await expect(thema).toBeVisible();
});

/** Zieht `quelle` auf die obere oder untere Kante von `ziel`, also davor oder dahinter. */
async function nebenZiehen(quelle: Locator, ziel: Locator, kante: "oben" | "unten"): Promise<void> {
  const feld = await ziel.boundingBox();
  await quelle.dragTo(ziel, { targetPosition: { x: 20, y: kante === "oben" ? 2 : (feld?.height ?? 0) - 2 } });
}

test("Ziehen ordnet Themen, Ordner und Notizen neu, Rückgängig stellt die alte Reihenfolge her (Ticket 251)", async ({ person: { page } }) => {
  const kopf = { origin: process.env.TURNED_BROWSER_URL ?? "" };
  await themaVorbereiten(page, "Aorta");
  await themaVorbereiten(page, "Bronchien");
  await themaVorbereiten(page, "Cochlea");
  let nav = await leisteOeffnen(page);
  const knopf = (name: string) => nav.getByRole("button", { name, exact: true });

  await nebenZiehen(knopf("Cochlea"), knopf("Aorta"), "oben");
  await reihenfolgeErwarten(nav, ["Cochlea", "Aorta", "Bronchien"]);
  await page.reload();
  nav = await leisteOeffnen(page);
  await reihenfolgeErwarten(nav, ["Cochlea", "Aorta", "Bronchien"]);

  await nebenZiehen(knopf("Cochlea"), knopf("Bronchien"), "unten");
  await reihenfolgeErwarten(nav, ["Aorta", "Bronchien", "Cochlea"]);
  await page.getByRole("button", { name: de["leiste.abgelegt.zurueck"] }).click();
  await reihenfolgeErwarten(nav, ["Cochlea", "Aorta", "Bronchien"]);

  await ordnerAnlegen(nav, "Vorklinik");
  await ordnerAnlegen(nav, "Praxis");
  await nebenZiehen(eintrag(nav, "Praxis"), eintrag(nav, "Vorklinik"), "oben");
  await expect.poll(async () => nav.locator(".ordner-name .text").allInnerTexts()).toEqual(["Praxis", "Vorklinik"]);

  // Eine Notiz aus einem Thema landet im Ordner genau zwischen den zwei Notizen dort.
  const themen = (await (await page.request.get("/api/themen")).json()) as { ordner: { id: string; name: string }[]; themen: { id: string }[] };
  const ordnerId = themen.ordner.find((o) => o.name === "Praxis")?.id;
  for (const [titel, ort] of [["Erste", { ordnerId }], ["Zweite", { ordnerId }], ["Dritte", { themaId: themen.themen[0]?.id }]] as const) {
    const { id } = (await (await page.request.post("/api/notizen", { headers: kopf, data: {} })).json()) as { id: string };
    expect((await page.request.patch(`/api/notizen/${id}`, { headers: kopf, data: { titel, ...ort } })).ok()).toBe(true);
  }
  await page.reload();
  nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: de["leiste.sessions_zeigen"] }).click();
  await nebenZiehen(knopf("Dritte"), knopf("Zweite"), "oben");
  const imOrdner = nav.locator(".leiste-ordner").filter({ hasText: "Praxis" }).first().locator(".notiz-name");
  await expect(imOrdner).toHaveText(["Erste", "Dritte", "Zweite"]);
  await page.getByRole("button", { name: de["leiste.abgelegt.zurueck"] }).click();
  await expect(imOrdner).toHaveText(["Erste", "Zweite"]);
});

test("Ein Dokument geht per Ziehen in ein Thema und mit Rückgängig zurück, ein Ordner nimmt kein Thema als Ziel an (Ticket 251)", async ({
  person: { page },
}) => {
  const kopf = { origin: process.env.TURNED_BROWSER_URL ?? "" };
  await themaVorbereiten(page, "Herzinsuffizienz");
  const nav = await leisteOeffnen(page);
  await ordnerAnlegen(nav, "Skripte");
  const { ordner, themen } = (await (await page.request.get("/api/themen")).json()) as { ordner: { id: string }[]; themen: { id: string }[] };
  const hochgeladen = await page.request.post("/api/dokumente", {
    headers: kopf,
    multipart: { datei: { name: "ekg.txt", mimeType: "text/plain", buffer: Buffer.from("Das EKG misst.") }, nichtVertraulich: "true" },
  });
  expect(hochgeladen.ok(), await hochgeladen.text()).toBe(true);
  const { id } = (await hochgeladen.json()) as { id: string };
  expect((await page.request.patch(`/api/dokumente/${id}`, { headers: kopf, data: { ordnerId: ordner[0]?.id } })).ok()).toBe(true);
  await page.reload();
  await leisteOeffnen(page);

  const dokument = nav.locator(".leiste-dokument");
  const thema = eintrag(nav, "Herzinsuffizienz");
  await dokument.dragTo(thema);
  await expect(page.getByRole("status")).toContainText("Herzinsuffizienz");
  await expect(dokument).toHaveCount(0);
  const imThema = async () => ((await (await page.request.get(`/api/themen/${themen[0]?.id ?? ""}/dokumente`)).json()) as unknown[]).length;
  expect(await imThema()).toBe(1);
  await page.getByRole("button", { name: de["leiste.abgelegt.zurueck"] }).click();
  await expect(dokument).toHaveCount(1);
  expect(await imThema()).toBe(0);

  await eintrag(nav, "Skripte").hover();
  await page.mouse.down();
  await thema.hover();
  await thema.hover();
  await expect(nav.locator(".leiste-thema")).toHaveClass(/ablage-nein/);
  await page.mouse.up();
  await expect(nav.locator(".ablage-nein")).toHaveCount(0);
  await expect(nav.locator(".ordner-baum > .leiste-ordner")).toHaveCount(1);
});

test("Eine Session zieht erst nach der Meldung in ein anderes Thema, Abbrechen ändert nichts (Ticket 221)", async ({ person: { page } }) => {
  const kopf = { origin: process.env.TURNED_BROWSER_URL ?? "" };
  await themaVorbereiten(page, "Herz");
  await themaVorbereiten(page, "Niere");
  const { themen } = (await (await page.request.get("/api/themen")).json()) as { themen: { id: string; name: string }[] };
  const herz = themen.find((x) => x.name === "Herz")?.id ?? "";
  const lernziele = (await (
    await page.request.post(`/api/themen/${herz}/lernziele`, {
      headers: kopf,
      data: {
        lernziele: [
          { wortlaut: "die Vorlast erklären", denkstufe: "understand", erkennbarAn: "", grundlagen: [] },
          { wortlaut: "die Nachlast erklären", denkstufe: "understand", erkennbarAn: "", grundlagen: [] },
        ],
      },
    })
  ).json()) as { id: string; wortlaut: string }[];
  const id = (wortlaut: string) => lernziele.find((l) => l.wortlaut.includes(wortlaut))?.id ?? "";
  const starten = (schwerpunkt: string, lernzielIds: string[]) =>
    page.request.post("/api/sessions", { headers: kopf, data: { themaId: herz, lernzielIds, schwerpunkt } });
  expect((await starten("Druck verstehen", [id("Vorlast"), id("Nachlast")])).ok()).toBe(true);
  expect((await starten("Klappen", [id("Nachlast")])).ok()).toBe(true);
  await page.reload();

  const nav = await leisteOeffnen(page);
  const thema = (name: string) => nav.locator(".leiste-thema").filter({ has: page.locator(".thema-name", { hasText: name }) });
  await thema("Herz").getByRole("button", { name: de["leiste.sessions_zeigen"] }).click();
  const session = (ort: string) => thema(ort).locator(".leiste-session").filter({ hasText: "Druck verstehen" });
  const meldung = nav.getByRole("alertdialog");

  await session("Herz").locator(".session-name").dragTo(thema("Niere").locator(".thema-name"));
  await expect(meldung).toContainText("die Vorlast erklären");
  await expect(meldung).toContainText("die Nachlast erklären, auch in „Klappen“");
  await meldung.getByRole("button", { name: de["loeschen.abbrechen"] }).click();
  await expect(meldung).toHaveCount(0);
  await expect(session("Herz")).toHaveCount(1);

  // Der Pfeil führt zur selben Meldung.
  await menuePunkt(session("Herz"), de["leiste.session_ort"]);
  await session("Herz").locator(".auswahl").getByRole("button", { name: "Niere" }).click();
  await expect(meldung).toContainText("die Vorlast erklären");
  await meldung.getByRole("button", { name: de["umzug.bestaetigen"], exact: true }).click();
  await expect(session("Niere")).toHaveCount(1);
  await expect(session("Herz")).toHaveCount(0);
  await expect(meldung).toHaveCount(0);

  // Ticket 268: auf die oberste Ebene, die Lernziele gehen mit und gehören dann der Session.
  await menuePunkt(session("Niere"), de["leiste.session_ort"]);
  await session("Niere").locator(".auswahl").getByRole("button", { name: de["leiste.oberste_ebene"] }).click();
  await expect(meldung).toContainText(de["umzug.titel.oben"].replace("{name}", "Druck verstehen"));
  await expect(meldung).toContainText("die Vorlast erklären");
  await meldung.getByRole("button", { name: de["umzug.bestaetigen"], exact: true }).click();
  await expect(nav.locator(`.leiste-session[title="${de["leiste.session_ohne_thema"]}"]`).filter({ hasText: "Druck verstehen" })).toHaveCount(1);
  await expect(session("Niere")).toHaveCount(0);
});

// Ticket 576: Das Menü am Thema steht auch ohne Ordner da. Es benennt um und löscht.
test("Thema ohne Ordner: Menü, umbenennen, löschen", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Herzinsuffizienz");
  const nav = await leisteOeffnen(page);
  const zeile = (name: string) => nav.locator(".leiste-thema > .zeile").filter({ hasText: name });
  await zeile("Herzinsuffizienz").hover();
  await zeile("Herzinsuffizienz").locator('button[aria-haspopup="menu"]').click();
  await expect(zeile("Herzinsuffizienz").getByRole("menuitem")).toHaveText([de["thema.umbenennen"], de["leiste.ordner_im_thema"], de["leiste.thema_loeschen"]].map((x) => new RegExp(x)));
  if (process.env["BILDER"]) await page.screenshot({ path: `${process.env["BILDER"]}/thema-menue.png` });
  await page.keyboard.press("Escape");

  // Die offene Themenseite dahinter zeigt den neuen Namen, nach dem Löschen steht die Übersicht da.
  await zeile("Herzinsuffizienz").locator(".thema-name").click();
  await expect(page.getByRole("heading", { level: 1, name: "Herzinsuffizienz" })).toBeVisible();
  const wieder = await leisteOeffnen(page);
  await menuePunkt(zeile("Herzinsuffizienz"), de["thema.umbenennen"]);
  await wieder.getByRole("textbox", { name: de["thema.umbenennen"] }).fill("Herzschwäche");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Herzschwäche", includeHidden: true })).toHaveCount(1);
  await menuePunkt(zeile("Herzschwäche"), de["leiste.thema_loeschen"]);
  if (process.env["BILDER"]) await page.screenshot({ path: `${process.env["BILDER"]}/thema-loeschen.png` });
  await wieder.getByRole("alertdialog").getByRole("button", { name: de["loeschen"], exact: true }).click();
  await expect(zeile("Herzschwäche")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "Herzschwäche", includeHidden: true })).toHaveCount(0);
});
