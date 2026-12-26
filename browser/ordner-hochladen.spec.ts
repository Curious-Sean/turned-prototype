import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pdfBauen } from "../test/pdf";
import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 395: Der Dialog zum Hochladen nimmt einen ganzen Ordner. Ohne Thema und Session entsteht die Ordnerstruktur in
// der Seitenleiste. Nicht lesbare Formate und versteckte Dateien überspringt er und nennt sie vor dem Hochladen.

/** Ordner "Skripte" mit einem PDF von zwei Seiten, einem Bild, einer versteckten Datei und dem Unterordner "Teil 2" mit einem Text. */
function ordnerBauen(): string {
  const wurzel = join(mkdtempSync(join(tmpdir(), "turned-395-")), "Skripte");
  mkdirSync(join(wurzel, "Teil 2"), { recursive: true });
  writeFileSync(join(wurzel, "herz.pdf"), Buffer.from(pdfBauen([{ zeilen: ["Herzinsuffizienz"] }, { zeilen: ["Therapie"] }])));
  writeFileSync(join(wurzel, "bild.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  writeFileSync(join(wurzel, ".DS_Store"), "x");
  writeFileSync(join(wurzel, "Teil 2", "notizen.txt"), "Die Niere filtert das Blut.");
  return wurzel;
}

test("Ordner hochladen auf Heute: Ordner und Unterordner in der Seitenleiste, Bild und versteckte Datei übersprungen", async ({
  person: { page },
}) => {
  await page.getByRole("button", { name: de["start.erstellen"] }).click();
  await page.getByRole("menu", { name: de["start.erstellen"] }).getByRole("menuitem", { name: de["start.erstellen.dokument"] }).click();
  const dialog = page.getByRole("dialog", { name: de["upload.titel"] });

  await dialog.getByLabel(de["upload.ordner_waehlen"]).setInputFiles(ordnerBauen());
  await expect(dialog.getByText(de["upload.ordner.umfang"].replace("{dateien}", "2").replace("{seiten}", "3"))).toBeVisible();
  await expect(dialog.getByText(de["upload.ordner.uebersprungen"].replace("{namen}", ".DS_Store, bild.png"))).toBeVisible();
  await dialog.getByRole("checkbox", { name: de["zustimmung.nicht_vertraulich.text"] }).check();
  await dialog.getByRole("button", { name: de["upload.hochladen"] }).click();

  await expect(dialog).toBeHidden();
  await expect(page.getByRole("status")).toHaveText(de["upload.ordner.fertig"].replace("{n}", "2").replace("{von}", "2"));
  const nav = await leisteOeffnen(page);
  const skripte = nav.locator(".leiste-ordner", { has: page.getByText("Skripte", { exact: true }) }).first();
  await expect(skripte.getByText("herz.pdf")).toBeVisible();
  const teil2 = skripte.locator(".leiste-ordner", { has: page.getByText("Teil 2", { exact: true }) });
  await expect(teil2.getByText("notizen.txt")).toBeVisible();
  await expect(nav.getByText("bild.png")).toHaveCount(0);
});
