import type { Page } from "@playwright/test";
import { pdfSchneiden, pdfSeitenzahl } from "../src/shared/pdf-schneiden";
import { dokumentInhaltSchema, dokumentSchema } from "../src/shared/schemas";
import { pdfBauen } from "../test/pdf";
import { de, expect, leisteOeffnen, test, themaVorbereiten } from "./fixtures";

// Tickets 66 und 629: nur gewählte Seiten eines PDFs hochladen. Siehe 02-datenmodell.md, "Dokumente in einer Session".

/** Ein PDF mit fünf Seiten, auf Seite n steht "Kapitel n". */
const FUENF_SEITEN = {
  name: "skript.pdf",
  mimeType: "application/pdf",
  buffer: Buffer.from(pdfBauen(Array.from({ length: 5 }, (_, i) => ({ zeilen: [`Kapitel ${String(i + 1)}`] })))),
};

async function dialogOeffnen(page: Page, thema: string) {
  await themaVorbereiten(page, thema);
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: thema, exact: true }).click();
  const dokumente = page.getByRole("region", { name: de["dokumente.titel"] });
  await dokumente.getByRole("button", { name: de["start.erstellen.dokument"] }).click();
  return { dokumente, dialog: page.getByRole("dialog", { name: de["upload.titel"] }) };
}

// Ticket 629
test("Seiten lassen sich tippen und in der Vorschau anklicken, beide zeigen dieselbe Auswahl", async ({ person: { page } }) => {
  const { dialog } = await dialogOeffnen(page, "Pharmakologie");
  const feld = dialog.getByRole("textbox", { name: de["upload.seiten"] });
  const seite = (n: number) => dialog.getByRole("button", { name: `Seite ${String(n)}`, exact: true });

  await expect(feld).toBeHidden();
  await dialog.getByLabel(de["upload.datei_waehlen"]).setInputFiles(FUENF_SEITEN);
  await expect(feld).toHaveValue("");
  await expect(seite(5)).toBeAttached();
  // Die Vorschau zeichnet die Seite, das leere Feld hat keine Breite.
  await expect.poll(() => seite(1).locator("canvas").evaluate((c) => (c as HTMLCanvasElement).width)).toBeGreaterThan(0);

  await feld.fill("1-2, 5");
  await expect(seite(2)).toHaveAttribute("aria-pressed", "true");
  await expect(seite(3)).toHaveAttribute("aria-pressed", "false");
  await seite(2).click();
  await expect(feld).toHaveValue("1, 5");
  await seite(3).click();
  await seite(5).click({ modifiers: ["Shift"] });
  await expect(feld).toHaveValue("1, 3-5");

  await dialog.getByLabel(de["upload.datei_waehlen"]).setInputFiles({ name: "notizen.txt", mimeType: "text/plain", buffer: Buffer.from("Notiz") });
  await expect(feld).toBeHidden();
});

// Tickets 682 und 685
test("Ziehen mit der Maus wählt einen Bereich dazu oder ab und rollt am Rand mit", async ({ person: { page } }) => {
  const { dialog } = await dialogOeffnen(page, "Histologie");
  const feld = dialog.getByRole("textbox", { name: de["upload.seiten"] });
  const seite = (n: number) => dialog.getByRole("button", { name: `Seite ${String(n)}`, exact: true });
  const mitte = async (n: number) => {
    const k = await seite(n).boundingBox();
    if (!k) throw new Error(`Seite ${String(n)} fehlt`);
    return [k.x + k.width / 2, k.y + k.height / 2] as const;
  };
  await dialog.getByLabel(de["upload.datei_waehlen"]).setInputFiles({
    ...FUENF_SEITEN,
    buffer: Buffer.from(pdfBauen(Array.from({ length: 40 }, (_, i) => ({ zeilen: [`Kapitel ${String(i + 1)}`] })))),
  });
  await expect(seite(40)).toBeAttached();
  await seite(1).scrollIntoViewIfNeeded();

  await seite(1).click();
  await page.mouse.move(...(await mitte(2)));
  await page.mouse.down();
  await page.mouse.move(...(await mitte(3)), { steps: 4 });
  await expect(feld).toHaveValue("1-3");
  // Zurück zum Anfang: Der Bereich schrumpft, und das Loslassen wählt Seite 2 nicht wieder ab.
  await page.mouse.move(...(await mitte(2)), { steps: 4 });
  await page.mouse.up();
  await expect(feld).toHaveValue("1-2");
  await seite(2).click();
  await expect(feld).toHaveValue("1");

  const kasten = await dialog.getByRole("group", { name: de["upload.seiten_vorschau"] }).boundingBox();
  if (!kasten) throw new Error("Vorschau fehlt");
  await page.mouse.move(...(await mitte(3)));
  await page.mouse.down();
  await page.mouse.move(kasten.x + kasten.width / 2, kasten.y + kasten.height + 5, { steps: 5 });
  await expect(seite(40)).toHaveAttribute("aria-pressed", "true");
  await page.mouse.up();
  await expect(feld).toHaveValue("1, 3-40");

  // Auf einer gewählten Seite begonnen, wählt das Ziehen ab, auch rückwärts.
  await seite(1).scrollIntoViewIfNeeded();
  await page.mouse.move(...(await mitte(4)));
  await page.mouse.down();
  await page.mouse.move(...(await mitte(3)), { steps: 4 });
  await page.mouse.up();
  await expect(feld).toHaveValue("1, 5-40");
});

test("eine Seite, die es im PDF nicht gibt, ist vor dem Upload abgelehnt", async ({ person: { page } }) => {
  const { dialog, dokumente } = await dialogOeffnen(page, "Anatomie");
  await dialog.getByLabel(de["upload.datei_waehlen"]).setInputFiles(FUENF_SEITEN);
  await dialog.getByRole("checkbox", { name: de["zustimmung.nicht_vertraulich.text"] }).check();
  await dialog.getByRole("textbox", { name: de["upload.seiten"] }).fill("4, 9");
  await expect(dialog.getByRole("status")).toHaveText("Das PDF hat 5 Seiten. Schreib sie etwa als 1-3, 7.");
  await dialog.getByRole("button", { name: de["upload.hochladen"] }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Das PDF hat 5 Seiten. Schreib sie etwa als 1-3, 7.");
  await dialog.getByRole("button", { name: de["upload.abbrechen"] }).click();
  await expect(dialog).toBeHidden();
  await expect(dokumente.getByText("skript.pdf")).toBeHidden();
});

/** Sechs Folien mit Logo auf jeder Seite, Folie 3 hat statt des Logos ein eigenes Bild. */
const FOLIEN = {
  name: "folien.pdf",
  mimeType: "application/pdf",
  buffer: Buffer.from(
    pdfBauen(Array.from({ length: 6 }, (_, i) => ({ zeilen: [`Kapitel ${String(i + 1)}`], bild: i === 2 ? true : ("gemeinsam" as const) }))),
  ),
};

test("der Server erhält nur die gewählten Seiten, mit den Seitenzahlen des Originals", async ({ person: { page } }) => {
  const { dialog } = await dialogOeffnen(page, "Physiologie");
  await dialog.getByLabel(de["upload.datei_waehlen"]).setInputFiles(FOLIEN);
  await dialog.getByRole("checkbox", { name: de["zustimmung.nicht_vertraulich.text"] }).check();
  await dialog.getByRole("textbox", { name: de["upload.seiten"] }).fill("2-3, 5");

  const hochgeladen = page.waitForResponse((r) => r.request().method() === "POST" && /\/dokumente$/.test(r.url()));
  await dialog.getByRole("button", { name: de["upload.hochladen"] }).click();
  const antwort = await hochgeladen;
  expect(antwort.status()).toBe(201);
  const { id } = dokumentSchema.parse(await antwort.json());

  const datei = await page.request.get(`/api/dokumente/${id}/datei`);
  expect(await pdfSeitenzahl(new Uint8Array(await datei.body()))).toBe(3);
  await expect
    .poll(async () => {
      const inhalt = dokumentInhaltSchema.parse(await (await page.request.get(`/api/dokumente/${id}`)).json());
      return inhalt.seiten.map((s) => [s.nr, s.text, s.bildlastig]);
    })
    .toEqual([
      // Das Logo kehrt im ganzen PDF auf 5 Seiten wieder, in der Auswahl nur auf 2. Es zählt trotzdem nicht als eigenes Bild.
      [2, "Kapitel 2", false],
      [3, "Kapitel 3", true],
      [5, "Kapitel 5", false],
    ]);
});

/** Seiten 22 bis 24 eines Skripts mit 40 Seiten. Auf Seite n steht "Kapitel n", auf Seite 24 dazu "Pumpschwaeche". */
async function seiten22bis24(): Promise<Buffer> {
  const ganz = pdfBauen(
    Array.from({ length: 40 }, (_, i) => ({ zeilen: [`Kapitel ${String(i + 1)}`, ...(i === 23 ? ["Pumpschwaeche des Herzens"] : [])] })),
  );
  return Buffer.from(await pdfSchneiden(ganz, [22, 23, 24]));
}

// Ticket 194: Der Kopf nennt bei einem Seitenbereich die Seite und den Bereich. Ein ganzes Dokument zeigt "S. 3 / 3", siehe
// schritt.spec.ts.
test("der Viewer zeigt die Seitenzahlen des Originals: Kopf, Treffer, Markierungen und Fundstellen", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Kardiologie");
  const themen = (await (await page.request.get("/api/themen")).json()) as { themen: { id: string; name: string }[] };
  const themaId = themen.themen.find((t) => t.name === "Kardiologie")?.id ?? "";
  const ursprung = { origin: new URL(page.url()).origin };
  const antwort = await page.request.post(`/api/themen/${themaId}/dokumente`, {
    headers: ursprung,
    multipart: {
      datei: { name: "skript.pdf", mimeType: "application/pdf", buffer: await seiten22bis24() },
      nichtVertraulich: "true",
      ersteSeite: "22",
      bildseiten: "[]",
    },
  });
  const { id } = dokumentSchema.parse(await antwort.json());
  await expect
    .poll(async () => dokumentInhaltSchema.parse(await (await page.request.get(`/api/dokumente/${id}`)).json()).dokument.status)
    .toBe("bereit");
  // Eine Markierung auf der zweiten Seite der Datei, also S. 23 im Original.
  const markiert = await page.request.post(`/api/dokumente/${id}/markierungen`, {
    headers: ursprung,
    data: { seite: 2, rechtecke: [{ left: 10, top: 10, width: 50, height: 12 }], text: "Kapitel 23", notiz: "", farbe: "gruen" },
  });
  expect(markiert.status()).toBe(201);

  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: "Kardiologie", exact: true }).click();
  await page.getByRole("region", { name: de["dokumente.titel"] }).getByRole("button", { name: "skript.pdf" }).click();
  await expect(page.getByText("skript.pdf · S. 22 (22 bis 24) · Fundstellen gelb")).toBeVisible();

  await page.getByRole("searchbox", { name: de["dokument.suche"] }).fill("Kapitel 23");
  const treffer = page.getByRole("list", { name: de["dokument.suche.treffer_liste"] }).getByRole("button");
  await expect(treffer).toHaveCount(1);
  await expect(treffer).toContainText("S. 23");
  await expect(page.getByRole("list", { name: de["markierung.liste"] }).getByRole("button", { name: /^S\. / })).toHaveText(/^S\. 23/);

  // Ein Treffer der Suche in der Seitenleiste öffnet das Dokument an der Fundstelle auf S. 24.
  const leiste = await leisteOeffnen(page);
  await leiste.getByRole("searchbox", { name: de["leiste.suche"] }).fill("Pumpschwaeche");
  await leiste.getByRole("list", { name: de["leiste.suche.treffer"] }).getByRole("button").first().click();
  await expect(page.locator(".fundstelle")).toHaveCount(1);
  await expect(page.locator(".fundstelle")).toBeInViewport();
  await expect(page.getByText("skript.pdf · S. 24 (22 bis 24) · Fundstellen gelb")).toBeVisible();
});

// Ticket 629: Bei Lücken nennt der Kopf jede Gruppe von Seiten, und ein Treffer springt auf die richtige Seite der Datei.
test("der Viewer zählt auch bei Seiten mit Lücken wie das Original", async ({ person: { page } }) => {
  const { dialog, dokumente } = await dialogOeffnen(page, "Neurologie");
  await dialog.getByLabel(de["upload.datei_waehlen"]).setInputFiles(FUENF_SEITEN);
  await dialog.getByRole("checkbox", { name: de["zustimmung.nicht_vertraulich.text"] }).check();
  await dialog.getByRole("textbox", { name: de["upload.seiten"] }).fill("1-2, 5");
  await dialog.getByRole("button", { name: de["upload.hochladen"] }).click();
  await dokumente.getByRole("button", { name: "skript.pdf" }).click();
  await expect(page.getByText("skript.pdf · S. 1 (1 bis 2, 5) · Fundstellen gelb")).toBeVisible();
  await page.getByRole("searchbox", { name: de["dokument.suche"] }).fill("Kapitel 5");
  const treffer = page.getByRole("list", { name: de["dokument.suche.treffer_liste"] }).getByRole("button");
  await expect(treffer).toContainText("S. 5");
  await treffer.click();
  await expect(page.getByText("skript.pdf · S. 5 (1 bis 2, 5) · Fundstellen gelb")).toBeVisible();
});

// Ticket 681
test("auch in Neues Thema gehen nur die gewählten Seiten hoch, falsche Seiten legen kein Thema an", async ({ person: { page } }) => {
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.thema"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neues_thema.titel"] });
  await dialog.getByRole("textbox", { name: de["neues_thema.name"] }).fill("Botanik");
  const weiter = dialog.getByRole("button", { name: de["neues_thema.weiter"] });
  await weiter.click();
  await weiter.click();
  await dialog.getByLabel(de["neues_thema.material_datei"]).setInputFiles(FUENF_SEITEN);
  await dialog.getByRole("checkbox", { name: de["zustimmung.nicht_vertraulich.text"] }).check();
  const feld = dialog.getByRole("textbox", { name: de["upload.seiten"] });
  await feld.fill("9");
  await weiter.click();
  await expect(dialog.getByRole("alert")).toContainText("Das PDF hat 5 Seiten.");
  await feld.fill("");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Seite 2", exact: true }).click();
  await dialog.getByRole("button", { name: "Seite 4", exact: true }).click();
  await expect(feld).toHaveValue("2, 4");
  if (process.env.TURNED_BILDER) await page.screenshot({ path: `${process.env.TURNED_BILDER}/681-seiten.png` });
  const hochgeladen = page.waitForResponse((r) => r.request().method() === "POST" && /\/dokumente$/.test(r.url()));
  await weiter.click();
  const { id } = dokumentSchema.parse(await (await hochgeladen).json());
  const datei = await page.request.get(`/api/dokumente/${id}/datei`);
  expect(await pdfSeitenzahl(new Uint8Array(await datei.body()))).toBe(2);
});
