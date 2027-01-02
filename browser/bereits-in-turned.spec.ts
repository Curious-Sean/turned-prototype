import type { Page } from "@playwright/test";
import { dokumentHochgeladenSchema, dokumentSchema, sessionSchema, themaSchema } from "../src/shared/schemas";
import { pdfBauen } from "../test/pdf";
import { de, expect, test } from "./fixtures";

// Ticket 760: "Dokument hinzufügen" hat in "Neues Thema" und "Neue Session" den Reiter "Bereits in Turned".

const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };

async function themaMitDokument(page: Page, name: string, datei: string) {
  const thema = themaSchema.parse(await (await page.request.post("/api/themen", { headers: ursprung, data: { name } })).json());
  const antwort = await page.request.post(`/api/themen/${thema.id}/dokumente`, {
    headers: ursprung,
    multipart: { datei: { name: datei, mimeType: "application/pdf", buffer: Buffer.from(pdfBauen([{ zeilen: ["Vorlast"] }])) }, nichtVertraulich: "true" },
  });
  const { id } = dokumentHochgeladenSchema.parse(await antwort.json());
  await expect.poll(async () => (await dokumente(page, thema.id)).map((d) => d.status), { timeout: 30_000 }).toEqual(["bereit"]);
  return { themaId: thema.id, id };
}
const dokumente = async (page: Page, themaId: string) =>
  dokumentSchema.array().parse(await (await page.request.get(`/api/themen/${themaId}/dokumente`)).json());

test("ein Dokument aus einem anderen Thema kommt in ein neues Thema und in eine neue Session", async ({ person: { page } }, info) => {
  const herz = await themaMitDokument(page, "Herz", "herz.pdf");
  const niere = await themaMitDokument(page, "Niere", "niere.pdf");
  await page.reload();

  // Neues Thema: Das Dokument gehört danach zu beiden.
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.thema"] }).click();
  const neu = page.getByRole("dialog", { name: de["neues_thema.titel"] });
  await neu.getByRole("textbox", { name: de["neues_thema.name"], exact: true }).fill("Kreislauf");
  for (let i = 0; i < 2; i++) await neu.getByRole("button", { name: de["neues_thema.weiter"] }).click();
  await neu.getByRole("tab", { name: de["evidenz.reiter.bereits"] }).click();
  await neu.getByRole("searchbox", { name: de["bereits.suche"] }).fill("herz");
  await expect(neu.getByRole("checkbox")).toHaveCount(1);
  await neu.getByRole("checkbox", { name: /herz\.pdf/ }).check();
  await page.screenshot({ path: info.outputPath("neues-thema.png") });
  const angelegt = page.waitForResponse((r) => r.url().endsWith("/api/themen") && r.request().method() === "POST");
  await neu.getByRole("button", { name: de["neues_thema.weiter"] }).click();
  const kreislauf = themaSchema.parse(await (await angelegt).json());
  await expect(neu.getByText("herz.pdf").first()).toBeVisible();
  expect((await dokumente(page, kreislauf.id)).map((d) => [d.id, d.auchIn])).toEqual([[herz.id, ["Herz"]]]);
  await neu.getByRole("button", { name: de["neues_thema.schliessen"] }).click();

  // Neue Session: Das Dokument kommt ins Material und bleibt in seinem Thema.
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.session"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neue_session.titel"] });
  await dialog.getByRole("combobox", { name: de["neue_session.thema"] }).selectOption({ label: "Herz" });
  await expect(dialog.getByRole("button", { name: /herz\.pdf/ })).toHaveAttribute("aria-pressed", "true");
  await dialog.getByRole("button", { name: de["upload.titel"] }).click();
  const hinzu = page.getByRole("dialog", { name: de["upload.titel"] });
  await hinzu.getByRole("tab", { name: de["evidenz.reiter.bereits"] }).click();
  await expect(hinzu.getByRole("checkbox", { name: /herz\.pdf/ })).toBeDisabled();
  await hinzu.getByRole("checkbox", { name: /niere\.pdf/ }).check();
  await page.screenshot({ path: info.outputPath("neue-session.png") });
  await hinzu.getByRole("button", { name: de["bereits.hinzufuegen"], exact: true }).click();
  await expect(hinzu).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: /niere\.pdf/ })).toHaveAttribute("aria-pressed", "true");

  await dialog.getByRole("textbox", { name: de["neue_session.schwerpunkt"] }).fill("Vorlast");
  await dialog.getByRole("textbox", { name: de["lernziele.eigenes_platzhalter"] }).fill("Vorlast erklären");
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  const gestartet = page.waitForResponse((r) => r.url().endsWith("/api/sessions") && r.request().method() === "POST");
  await dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] }).click();
  await page.getByRole("dialog", { name: de["ablenkung.titel"] }).getByRole("button", { name: de["ablenkung.trotzdem"] }).click();
  const session = sessionSchema.parse(await (await gestartet).json());
  expect(session.dokumentIds.toSorted()).toEqual([herz.id, niere.id].toSorted());
  expect((await dokumente(page, niere.themaId)).map((d) => d.id)).toEqual([niere.id]);
  expect((await dokumente(page, herz.themaId)).map((d) => d.id)).toEqual([herz.id]);
});
