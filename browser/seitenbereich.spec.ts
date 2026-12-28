import type { Page } from "@playwright/test";
import { pdfSchneiden, pdfSeitenzahl } from "../src/shared/pdf-schneiden";
import { dokumentInhaltSchema, dokumentSchema } from "../src/shared/schemas";
import { pdfBauen } from "../test/pdf";
import { de, expect, leisteOeffnen, test, themaVorbereiten } from "./fixtures";

// Ticket 66: nur einen Seitenbereich eines PDFs hochladen. Siehe 02-datenmodell.md, "Dokumente in einer Session".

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

test("bei einem PDF stehen die Felder von Seite und bis Seite unter der Dateiwahl, bei Text nicht", async ({ person: { page } }) => {
  const { dialog } = await dialogOeffnen(page, "Pharmakologie");
  const von = dialog.getByRole("spinbutton", { name: de["upload.von_seite"] });
  const bis = dialog.getByRole("spinbutton", { name: de["upload.bis_seite"] });

  await expect(von).toBeHidden();
  await dialog.getByLabel(de["upload.datei_waehlen"]).setInputFiles(FUENF_SEITEN);
  await expect(von).toHaveValue("");
  await expect(bis).toHaveValue("");

  await dialog.getByLabel(de["upload.datei_waehlen"]).setInputFiles({ name: "notizen.txt", mimeType: "text/plain", buffer: Buffer.from("Notiz") });
  await expect(von).toBeHidden();
  await expect(bis).toBeHidden();
});

test("ein Bereich ausserhalb des PDFs oder mit von grösser als bis ist vor dem Upload abgelehnt", async ({ person: { page } }) => {
  const { dialog, dokumente } = await dialogOeffnen(page, "Anatomie");
  await dialog.getByLabel(de["upload.datei_waehlen"]).setInputFiles(FUENF_SEITEN);
  await dialog.getByRole("checkbox", { name: de["zustimmung.nicht_vertraulich.text"] }).check();
  const von = dialog.getByRole("spinbutton", { name: de["upload.von_seite"] });
  const bis = dialog.getByRole("spinbutton", { name: de["upload.bis_seite"] });
  const hochladen = dialog.getByRole("button", { name: de["upload.hochladen"] });

  await von.fill("4");
  await bis.fill("9");
  await hochladen.click();
  await expect(dialog.getByRole("alert")).toHaveText("Das PDF hat 5 Seiten. Wähle Seiten von 1 bis 5.");

  await bis.fill("2");
  await hochladen.click();
  await expect(dialog.getByRole("alert")).toHaveText("„von Seite“ ist grösser als „bis Seite“.");
  await expect(dialog).toBeVisible();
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
  await dialog.getByRole("spinbutton", { name: de["upload.von_seite"] }).fill("2");
  await dialog.getByRole("spinbutton", { name: de["upload.bis_seite"] }).fill("4");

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
      // Das Logo kehrt im ganzen PDF auf 5 Seiten wieder, im Bereich nur auf 2. Es zählt trotzdem nicht als eigenes Bild.
      [2, "Kapitel 2", false],
      [3, "Kapitel 3", true],
      [4, "Kapitel 4", false],
    ]);
});

/** Seiten 22 bis 24 eines Skripts mit 40 Seiten. Auf Seite n steht "Kapitel n", auf Seite 24 dazu "Pumpschwaeche". */
async function seiten22bis24(): Promise<Buffer> {
  const ganz = pdfBauen(
    Array.from({ length: 40 }, (_, i) => ({ zeilen: [`Kapitel ${String(i + 1)}`, ...(i === 23 ? ["Pumpschwaeche des Herzens"] : [])] })),
  );
  return Buffer.from(await pdfSchneiden(ganz, { von: 22, bis: 24 }));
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
