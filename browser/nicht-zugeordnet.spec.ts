import type { Page } from "@playwright/test";
import { dokumentHochgeladenSchema, dokumentSchema, lernzielListeSchema, sessionSchema, themaSchema } from "../src/shared/schemas";
import { pdfBauen } from "../test/pdf";
import { de, einlesestatusSetzen, hochladenBisBereit, TEXTSEITE, expect, kategorieChip, kategorieWaehlen, leisteOeffnen, sucheImVollbildOeffnen, test } from "./fixtures";

// Ticket 81: "Nicht zugeordnet". Dokumente, die bei Thema "Keine" hochgeladen sind und keiner gestarteten Session gehören,
// zeigt seit Ticket 247 nur die Suche im Vollbild mit dem Filter "Nicht zugeordnet" (02-datenmodell.md, "Ordnung",
// 04-oberflaeche.md). Von dort öffnet, löscht und ordnet die Person sie ein. "Neue Session" warnt beim Schliessen, solange ein Upload eingelesen wird.

const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };

/** Lädt ein PDF mit `seiten` Seiten über die API nach `pfad` hoch und wartet, bis der Worker es eingelesen hat. */
async function hochladenUndWarten(page: Page, pfad: string, name: string, seiten: number): Promise<string> {
  const daten = pdfBauen(Array.from({ length: seiten }, () => TEXTSEITE));
  return hochladenBisBereit(page, pfad, { name, buffer: daten });
}

/** Lädt ein PDF über die API unter "Nicht zugeordnet" hoch und wartet, bis der Worker es eingelesen hat. */
function nichtZugeordnetHochladen(page: Page, name: string, seiten = 1): Promise<string> {
  return hochladenUndWarten(page, "/api/dokumente", name, seiten);
}

async function einlesestatus(page: Page, id: string) {
  const antwort = (await (await page.request.get(`/api/dokumente/${id}`)).json()) as { dokument: unknown };
  return dokumentSchema.parse(antwort.dokument).status;
}

/** Legt über die API ein Thema mit einem Lernziel an. */
async function themaAnlegen(page: Page, name: string) {
  const thema = themaSchema.parse(await (await page.request.post("/api/themen", { headers: ursprung, data: { name } })).json());
  const ziele = lernzielListeSchema.parse(
    await (
      await page.request.post(`/api/themen/${thema.id}/lernziele`, {
        headers: ursprung,
        data: { lernziele: [{ wortlaut: "den Kreislauf beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] }] },
      })
    ).json(),
  );
  return { thema, ziel: ziele[0]?.id ?? "" };
}

/** Öffnet die Suche im Vollbild mit dem Filter "Nicht zugeordnet" an (Tickets 207 und 247). */
async function nichtZugeordnetZeigen(page: Page) {
  const nav = await sucheImVollbildOeffnen(page);
  await kategorieWaehlen(nav, de["leiste.nicht_zugeordnet"]);
  return nav;
}

async function nichtZugeordnetIds(page: Page): Promise<string[]> {
  return dokumentSchema
    .array()
    .parse(await (await page.request.get("/api/dokumente")).json())
    .map((d) => d.id);
}

// Ticket 207: Der Reiter "Ordner" zeigt "Nicht zugeordnet" nicht mehr. Die Suche lässt sich darauf einschränken, auch ohne Anfrage.
test("der Filter Nicht zugeordnet zeigt ein nie gestartetes Dokument, der Reiter Ordner zeigt es nicht (Ticket 207)", async ({ person: { page } }) => {
  await nichtZugeordnetHochladen(page, "skript.pdf");
  const nav = await leisteOeffnen(page);
  await expect(nav.getByRole("tab", { name: de["leiste.reiter.ordner"] })).toHaveAttribute("aria-selected", "true");
  await expect(nav.getByText("skript.pdf")).toHaveCount(0);

  // Ticket 247: Die Suche der Seitenleiste bietet den Filter nicht an, erst die Suche im Vollbild.
  // Ticket 320: Dort stehen die Kategorien erst nach einem Klick auf das Filter-Symbol, ein Punkt zeigt einen aktiven Filter.
  const symbol = nav.getByRole("button", { name: de["leiste.suche.filter"], exact: true });
  const filter = kategorieChip(nav, de["leiste.nicht_zugeordnet"]);
  await expect(symbol).toHaveCount(0);
  await nav.getByRole("button", { name: de["leiste.suche.gross"] }).click();
  await expect(filter).toHaveCount(0);
  await symbol.click();
  await expect(symbol).toHaveAttribute("aria-expanded", "true");
  await expect(filter).toHaveAttribute("aria-pressed", "false");
  await expect(symbol).not.toHaveClass(/punkt/);
  await filter.click();
  await expect(filter).toHaveAttribute("aria-pressed", "true");
  await expect(symbol).toHaveClass(/punkt/);
  const liste = nav.getByRole("region", { name: de["leiste.nicht_zugeordnet"] });
  await expect(liste.getByRole("button", { name: "skript.pdf", exact: true })).toBeVisible();

  // Zurück in der schmalen Leiste gilt der Filter nicht mehr, auch nicht beim nächsten Vergrössern.
  await nav.getByRole("button", { name: de["leiste.suche.klein"] }).click();
  await expect(symbol).toHaveCount(0);
  await expect(liste).toHaveCount(0);
  await expect(nav.getByRole("tab", { name: de["leiste.reiter.ordner"] })).toBeVisible();
  await nav.getByRole("button", { name: de["leiste.suche.gross"] }).click();
  await expect(filter).toHaveCount(0);
  await symbol.click();
  await expect(filter).toHaveAttribute("aria-pressed", "false");
  await filter.click();
  await liste.getByRole("button", { name: "skript.pdf", exact: true }).click();
  await expect(nav).toBeHidden();
  await expect(page.getByRole("heading", { level: 1, name: "skript.pdf" })).toBeVisible();
});

test("der Filter Nicht zugeordnet findet ohne solche Dokumente nichts und zeigt sie, sobald es eines gibt", async ({ person: { page } }) => {
  let nav = await nichtZugeordnetZeigen(page);
  await expect(nav.getByRole("region", { name: de["leiste.nicht_zugeordnet"] })).toHaveText(de["leiste.suche.keine"]);
  await nav.getByRole("button", { name: de["leiste.schliessen"] }).click();

  await nichtZugeordnetHochladen(page, "skript.pdf");
  nav = await nichtZugeordnetZeigen(page);
  const abschnitt = nav.getByRole("region", { name: de["leiste.nicht_zugeordnet"] });
  await expect(abschnitt.getByRole("button", { name: "skript.pdf", exact: true })).toBeVisible();

  await abschnitt.getByRole("button", { name: "skript.pdf", exact: true }).click();
  await expect(nav).toBeHidden();
  await expect(page.getByRole("heading", { level: 1, name: "skript.pdf" })).toBeVisible();
});

test("Löschen fragt nach und legt das Dokument in den Papierkorb, danach findet der Filter nichts", async ({ person: { page } }) => {
  const id = await nichtZugeordnetHochladen(page, "skript.pdf");
  const nav = await nichtZugeordnetZeigen(page);
  const abschnitt = nav.getByRole("region", { name: de["leiste.nicht_zugeordnet"] });

  await abschnitt.getByRole("button", { name: de["leiste.nicht_zugeordnet.loeschen"] }).click();
  const rueckfrage = abschnitt.getByRole("alertdialog");
  await expect(rueckfrage).toContainText("„skript.pdf“ kommt mit Markierungen und Notizen in den Papierkorb.");
  await abschnitt.getByRole("button", { name: de["leiste.nicht_zugeordnet.abbrechen"] }).click();
  expect(await nichtZugeordnetIds(page)).toEqual([id]);

  await abschnitt.getByRole("button", { name: de["leiste.nicht_zugeordnet.loeschen"] }).click();
  await rueckfrage.getByRole("button", { name: de["leiste.nicht_zugeordnet.loeschen_ja"] }).click();
  await expect(page.getByRole("status")).toHaveText("„skript.pdf“ liegt im Papierkorb");
  await expect(abschnitt).toHaveText(de["leiste.suche.keine"]);
  expect(await nichtZugeordnetIds(page)).toEqual([]);
  expect((await page.request.get(`/api/dokumente/${id}/datei`)).status()).toBe(404);
});

test("einem Thema hinzufügen: das Dokument liegt danach im Thema", async ({ person: { page } }) => {
  const id = await nichtZugeordnetHochladen(page, "skript.pdf");
  const { thema } = await themaAnlegen(page, "Herz");
  await page.reload();
  const nav = await nichtZugeordnetZeigen(page);
  const abschnitt = nav.getByRole("region", { name: de["leiste.nicht_zugeordnet"] });

  await abschnitt.getByRole("button", { name: de["leiste.nicht_zugeordnet.hinzufuegen"] }).click();
  await abschnitt.getByRole("button", { name: /Herz/ }).click();

  await expect(page.getByRole("status")).toHaveText("„skript.pdf“ liegt jetzt in „Herz“");
  await expect(abschnitt).toHaveText(de["leiste.suche.keine"]);
  const imThema = dokumentSchema.array().parse(await (await page.request.get(`/api/themen/${thema.id}/dokumente`)).json());
  expect(imThema.map((d) => d.id)).toEqual([id]);
});

test("einer offenen Session hinzufügen; über 200 Seiten zusammen lehnt die Seitenleiste ab", async ({ person: { page } }) => {
  const { thema, ziel } = await themaAnlegen(page, "Herz");
  const imThemaId = await hochladenUndWarten(page, `/api/themen/${thema.id}/dokumente`, "skript.pdf", 1);
  const session = sessionSchema.parse(
    await (
      await page.request.post("/api/sessions", {
        headers: ursprung,
        data: { themaId: thema.id, lernzielIds: [ziel], schwerpunkt: "EKG", dokumentIds: [imThemaId] },
      })
    ).json(),
  );
  const gross = await nichtZugeordnetHochladen(page, "gross.pdf", 200);
  const klein = await nichtZugeordnetHochladen(page, "klein.pdf");
  await page.reload();
  const nav = await nichtZugeordnetZeigen(page);
  const abschnitt = nav.getByRole("region", { name: de["leiste.nicht_zugeordnet"] });

  const zeileGross = abschnitt.getByRole("listitem").filter({ hasText: "gross.pdf" });
  await zeileGross.getByRole("button", { name: de["leiste.nicht_zugeordnet.hinzufuegen"] }).click();
  await zeileGross.getByRole("button", { name: /EKG/ }).click();
  await expect(page.getByRole("status")).toHaveText(de["leiste.nicht_zugeordnet.zu_viele_seiten"]);
  expect(await nichtZugeordnetIds(page)).toEqual([gross, klein]);

  const zeileKlein = abschnitt.getByRole("listitem").filter({ hasText: "klein.pdf" });
  await zeileKlein.getByRole("button", { name: de["leiste.nicht_zugeordnet.hinzufuegen"] }).click();
  await zeileKlein.getByRole("button", { name: /EKG/ }).click();
  await expect(page.getByRole("status")).toHaveText("„klein.pdf“ ist jetzt Material von „EKG“");
  await expect(abschnitt.getByRole("listitem").filter({ hasText: "klein.pdf" })).toHaveCount(0);
  const gelesen = sessionSchema.parse(await (await page.request.get(`/api/sessions/${session.id}`)).json());
  expect(gelesen.dokumentIds.toSorted()).toEqual([imThemaId, klein].toSorted());
  const imThema = dokumentSchema.array().parse(await (await page.request.get(`/api/themen/${thema.id}/dokumente`)).json());
  expect(imThema.map((d) => d.id)).toEqual([imThemaId, klein]);
});

test("eine zweite Person sieht die nicht zugeordneten Dokumente der ersten nicht", async ({ person: { page }, zweitePerson }) => {
  await nichtZugeordnetHochladen(page, "geheim.pdf");
  await expect((await nichtZugeordnetZeigen(page)).getByRole("button", { name: "geheim.pdf", exact: true })).toBeVisible();

  const andere = await zweitePerson();
  const nav = await nichtZugeordnetZeigen(andere.page);
  await expect(nav.getByRole("region", { name: de["leiste.nicht_zugeordnet"] })).toHaveText(de["leiste.suche.keine"]);
  await expect(nav.getByRole("button", { name: "geheim.pdf" })).toHaveCount(0);
});

async function neueSessionOeffnen(page: Page) {
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.session"] }).click();
  return page.getByRole("dialog", { name: de["neue_session.titel"] });
}

/** Lädt in "Neue Session" bei Thema "Keine" eine Textdatei hoch und gibt das Dokument zurück. */
async function imDialogHochladen(page: Page) {
  const dialog = await neueSessionOeffnen(page);
  await dialog.getByRole("button", { name: de["neue_session.hochladen"] }).click();
  const upload = page.getByRole("dialog", { name: de["upload.titel"] });
  await upload.getByLabel(de["upload.datei_waehlen"]).setInputFiles({
    name: "notizen.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Das EKG misst die elektrische Aktivität des Herzens."),
  });
  await upload.getByRole("checkbox", { name: de["zustimmung.nicht_vertraulich.text"] }).check();
  const hochgeladen = page.waitForResponse((r) => r.url().endsWith("/dokumente") && r.request().method() === "POST");
  await upload.getByRole("button", { name: de["upload.hochladen"] }).click();
  const dokument = dokumentHochgeladenSchema.parse(await (await hochgeladen).json());
  await expect(upload).toBeHidden();
  return { dialog, dokument };
}

test("Neue Session schliessen mit fertigem Upload: kurzer Hinweis ohne Rückfrage, das Dokument liegt unter Nicht zugeordnet", async ({
  person: { page },
}) => {
  const { dialog, dokument } = await imDialogHochladen(page);
  await expect.poll(() => einlesestatus(page, dokument.id), { timeout: 30_000 }).toBe("bereit");

  await dialog.getByRole("button", { name: de["neue_session.schliessen"] }).click();

  await expect(dialog).toBeHidden();
  await expect(page.getByRole("status")).toHaveText(
    "„notizen.txt“ findest du über die Lupe oben rechts mit dem Filter „Nicht zugeordnet“. Du kannst es später einem Thema oder einer Session hinzufügen.",
  );
  expect(await nichtZugeordnetIds(page)).toEqual([dokument.id]);
});

test("Neue Session schliessen, solange ein Upload eingelesen wird: Warnung, nach Bestätigung ist das Dokument gelöscht", async ({
  person: { page },
}) => {
  const { dialog, dokument } = await imDialogHochladen(page);
  await expect.poll(() => einlesestatus(page, dokument.id), { timeout: 30_000 }).toBe("bereit");
  await einlesestatusSetzen(dokument.id, "wird_eingelesen");

  await dialog.getByRole("button", { name: de["neue_session.abbrechen"] }).click();
  await expect(dialog.getByText("„notizen.txt“ wird noch eingelesen. Schliessen löscht es. Sicher?")).toBeVisible();
  await dialog.getByRole("button", { name: de["neue_session.verwerfen_nein"] }).click();
  await expect(dialog.getByText("„notizen.txt“ wird noch eingelesen. Schliessen löscht es. Sicher?")).toHaveCount(0);
  expect(await nichtZugeordnetIds(page)).toEqual([dokument.id]);

  await dialog.getByRole("button", { name: de["neue_session.schliessen"] }).click();
  await dialog.getByRole("button", { name: de["neue_session.verwerfen_ja"] }).click();
  await expect(dialog).toBeHidden();
  expect(await nichtZugeordnetIds(page)).toEqual([]);
});

// Ticket 82: Die Suche der Seitenleiste findet Dokumente unter "Nicht zugeordnet" nach Inhalt und Name, gekennzeichnet in
// der Zeile unter dem Namen. Ein Treffer im Text öffnet den Viewer an der Fundstelle, einer im Namen auf Seite 1.

test("die Suche findet ein Dokument unter Nicht zugeordnet im Text und im Namen, ein Klick öffnet es", async ({ person: { page } }) => {
  await nichtZugeordnetHochladen(page, "Vorrat Kardio.pdf", 2);
  const nav = await leisteOeffnen(page);
  const suchfeld = nav.getByRole("searchbox", { name: de["leiste.suche"] });
  const treffer = nav.getByRole("list", { name: de["leiste.suche.treffer"] }).getByRole("button");

  await suchfeld.fill("Herzinsuffizienz");
  await expect(treffer).toHaveCount(2);
  await expect(treffer.first()).toContainText("Vorrat Kardio.pdf");
  await expect(treffer.first().locator(".treffer-unter")).toHaveText(/^Nicht zugeordnet · S\. \d · Herzinsuffizienz/);
  await treffer.first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Vorrat Kardio.pdf" })).toBeVisible();
  await expect(page.locator(".fundstelle")).toHaveCount(1);

  await leisteOeffnen(page);
  await suchfeld.fill("kardio");
  await expect(treffer).toHaveCount(1);
  await expect(treffer.locator(".treffer-unter")).toHaveText("Nicht zugeordnet · PDF · 2 S.");
  await treffer.click();
  await expect(page.getByRole("heading", { level: 1, name: "Vorrat Kardio.pdf" })).toBeVisible();
  await expect(page.locator(".fundstelle")).toHaveCount(0);
});
