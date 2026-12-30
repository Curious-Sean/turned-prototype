import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 704: Hochladen läuft nach dem Schliessen sichtbar weiter, der Papierkorb erscheint beim Darüberfahren, und
// Lernziele entstehen aus gewählten Dokumenten.

const ORIGIN = { origin: process.env.TURNED_BROWSER_URL ?? "" };
const ZIEL = { wortlaut: "die Herzklappen benennen", denkstufe: "remember", erkennbarAn: "", fundstelle: null, grundlagen: [] };

test("Ordner hochladen: schliessen, Kopfleiste, abbrechen, Papierkorb, Warnung und Auswahl für Lernziele", async ({ person: { page } }) => {
  const bild = async (name: string) => {
    if (process.env.TURNED_BILDER) await page.screenshot({ path: `${process.env.TURNED_BILDER}/704-${name}.png` });
  };
  const ordner = join(mkdtempSync(join(tmpdir(), "turned-704-")), "Skripte");
  mkdirSync(ordner);
  for (const name of ["a.txt", "b.txt", "c.txt", "d.txt"]) writeFileSync(join(ordner, name), `Inhalt von ${name}`);
  await page.request.post("/api/themen", { headers: ORIGIN, data: { name: "Herz" } });
  // Jede Datei wartet, bis der Test sie durchlässt.
  const offen: (() => void)[] = [];
  await page.route("**/api/themen/*/dokumente", async (route) => {
    if (route.request().method() === "POST") await new Promise<void>((weiter) => offen.push(weiter));
    await route.fallback();
  });
  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Herz", exact: true }).click();

  const dokumente = page.getByRole("region", { name: de["dokumente.titel"] });
  await dokumente.getByRole("button", { name: de["start.erstellen.dokument"] }).click();
  const dialog = page.getByRole("dialog", { name: de["upload.titel"] });
  await dialog.getByLabel(de["upload.ordner_waehlen"]).setInputFiles(ordner);
  await dialog.getByRole("checkbox", { name: de["zustimmung.nicht_vertraulich.text"] }).check();
  await dialog.getByRole("button", { name: de["upload.hochladen"], exact: true }).click();
  await expect.poll(() => offen.length).toBe(1);
  offen[0]?.();
  await expect(dialog.getByRole("status")).toHaveText(de["upload.laeuft"].replace("{n}", "1").replace("{von}", "4"));
  await bild("fenster");
  await dialog.getByRole("button", { name: de["upload.schliessen"] }).last().click();
  await expect(dialog).toBeHidden();

  // Ticket 710: Solange es läuft, fragt der Browser vor dem Neuladen nach.
  const gefragt = page.waitForEvent("dialog");
  const neuGeladen = page.evaluate(() => { location.reload(); }).catch(() => undefined);
  const frage = await gefragt;
  expect(frage.type()).toBe("beforeunload");
  await frage.dismiss();
  await neuGeladen;

  const anzeige = page.locator("button.hintergrundarbeit");
  await expect(anzeige).toHaveText(de["hintergrund.arbeit.laedt_hoch"]);
  const liste = page.getByRole("dialog", { name: de["hintergrund.arbeit.titel"] });
  await anzeige.click();
  await expect(liste.getByText(de["upload.ordner.fertig"].replace("{n}", "1").replace("{von}", "4"))).toBeVisible();
  await bild("liste");
  // Ein Klick daneben schliesst die Liste.
  await page.mouse.click(300, 600);
  await expect(liste).toBeHidden();

  // Solange es läuft, warnt das Fenster für Lernziele.
  const plus = page.getByRole("button", { name: de["lernziele.ergaenzen"], exact: true });
  const ergaenzen = page.getByRole("dialog", { name: de["lernziele.ergaenzen"] });
  await plus.click();
  await expect(ergaenzen.getByText(de["lernziele.warnung_laedt_hoch"])).toBeVisible();
  await ergaenzen.getByRole("button", { name: de["karten.abbrechen"], exact: true }).click();

  offen[1]?.();
  await expect.poll(() => offen.length).toBe(3);
  await anzeige.click();
  await liste.getByRole("button", { name: de["hintergrund.abbrechen"], exact: true }).click();
  // Ticket 707: Die laufende dritte Datei bricht mit ab.
  await expect(page.getByText(`${de["upload.ordner.fertig"].replace("{n}", "2").replace("{von}", "4")}. ${de["upload.abgebrochen"]}`)).toBeVisible();
  await expect(anzeige).toHaveCount(0);
  await expect(dokumente.getByRole("listitem")).toHaveCount(2);
  expect(offen).toHaveLength(3);

  // Auch eine einzelne Datei lässt sich abbrechen. Das Fenster bleibt mit der Wahl offen, der zweite Versuch gelingt.
  await dokumente.getByRole("button", { name: de["start.erstellen.dokument"] }).click();
  await dialog.locator('input[type="file"]').first().setInputFiles(join(ordner, "c.txt"));
  await dialog.getByRole("checkbox", { name: de["zustimmung.nicht_vertraulich.text"] }).check();
  await dialog.getByRole("button", { name: de["upload.hochladen"], exact: true }).click();
  await expect.poll(() => offen.length).toBe(4);
  await dialog.getByRole("button", { name: de["hintergrund.abbrechen"], exact: true }).click();
  await expect(page.getByText(de["upload.abgebrochen_eine"], { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: de["upload.hochladen"], exact: true }).click();
  await expect.poll(() => offen.length).toBe(5);
  offen[4]?.();
  await expect(dialog).toBeHidden();
  await expect(dokumente.getByRole("listitem")).toHaveCount(3);

  const kuebel = dokumente.getByRole("listitem").first().getByRole("button", { name: de["leiste.nicht_zugeordnet.loeschen"] });
  await page.mouse.move(0, 0);
  await expect(kuebel).toHaveCSS("opacity", "0");
  await dokumente.getByRole("listitem").first().hover();
  await expect(kuebel).toHaveCSS("opacity", "1");

  // Den Stand setzt der Test, nicht der Worker: b.txt gilt als noch nicht eingelesen, bis der Test es freigibt.
  let liestEin = true;
  await page.route("**/api/themen/*/dokumente", async (route) => {
    const antwort = await route.fetch();
    const json = (await antwort.json()) as { dateiname: string; status: string }[];
    await route.fulfill({ json: json.map((d) => ({ ...d, status: liestEin && d.dateiname.endsWith("b.txt") ? "wird_eingelesen" : "bereit" })) });
  });
  const gesendet: string[][] = [];
  await page.route("**/api/themen/*/lernziele/vorschlag", async (route) => {
    gesendet.push((route.request().postDataJSON() as { dokumentIds: string[] }).dokumentIds);
    await (liestEin ? route.fulfill({ status: 409, json: { code: "material_wird_eingelesen" } }) : route.fulfill({ json: [ZIEL] }));
  });
  await plus.click();
  await expect(ergaenzen.getByText(de["lernziele.warnung_liest_ein"].replace("{n}", "1").replace("{von}", "3"))).toBeVisible();
  await ergaenzen.getByRole("checkbox", { name: "c.txt" }).uncheck();
  await bild("auswahl");
  await ergaenzen.getByRole("button", { name: de["lernziele.weitere_vorschlagen"] }).click();
  await expect(ergaenzen.getByText(de["lernziele.wartet_auf_einlesen"])).toBeVisible();
  await expect.poll(() => gesendet.length).toBeGreaterThan(0);
  liestEin = false;
  await expect(ergaenzen.getByText(ZIEL.wortlaut)).toBeVisible();
  expect(gesendet.at(-1)).toHaveLength(2);
});
