import type { MikrofonStand } from "../src/shared/schemas";
import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 662: Die Person wählt, worüber das Mikrofon umschreibt. Ein Modell lädt hier niemand wirklich herunter, darum
// antwortet der Browser selbst auf /api/mikrofon. Was der Server tut, zeigt test/mikrofon.test.ts.

const MB = 1_000_000;
const modell = (id: string, name: string, mehr: object) => ({ id, name, groesse: 528 * MB, lizenz: "apache-2.0", rollen: [], note: "A-", sekunden: 1.6, geladen: false, ...mehr });

test("Umschrift auf diesem Computer: Modell wählen, laden mit Fortschritt, abbrechen, löschen", async ({ person: { page } }) => {
  let stand: MikrofonStand = {
    weg: "deepgram",
    modell: null,
    rechner: {
      sprache: "de",
      sprachen: ["de", "en", "fr"],
      modell: "gross",
      modelle: [modell("gross", "Transcribe", { groesse: 2352 * MB, rollen: ["best", "accurate"], note: "A", sekunden: 5.9 }), modell("klein", "Transcribe Nano", { rollen: ["fast"] }), modell("anderes", "Whisper", {})],
      vorgang: null,
    },
  };
  const rechner = (neu: Partial<NonNullable<MikrofonStand["rechner"]>>) => { if (stand.rechner) stand = { ...stand, rechner: { ...stand.rechner, ...neu } }; };
  await page.route("**/api/mikrofon**", async (route) => {
    const anfrage = route.request();
    const pfad = new URL(anfrage.url()).pathname;
    if (anfrage.method() === "PATCH") {
      const { weg, ...rest } = anfrage.postDataJSON() as { weg?: MikrofonStand["weg"]; sprache?: string; modell?: string };
      if (weg) stand = { ...stand, weg };
      rechner(rest);
    } else if (anfrage.method() === "POST") rechner({ vorgang: { modell: "klein", geladen: 120 * MB, groesse: 528 * MB, fehler: null } });
    else if (anfrage.method() === "DELETE" && pfad.endsWith("/vorgang")) rechner({ vorgang: null });
    else if (anfrage.method() === "DELETE") rechner({ modelle: stand.rechner?.modelle.map((m) => ({ ...m, geladen: false })) ?? [] });
    await route.fulfill({ json: stand });
  });

  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: de["einstellungen.titel"] }).click();
  const fenster = page.getByRole("dialog", { name: de["einstellungen.titel"] });
  await fenster.getByRole("navigation").getByRole("button", { name: de["einstellungen.bereich_schluessel"], exact: true }).click();
  await fenster.getByRole("button", { name: de["modelle.station.deepgram.name"] }).click();
  const wahl = fenster.getByRole("radiogroup", { name: de["mikrofonweg.titel"] });
  await expect(wahl.getByLabel("Deepgram")).toBeChecked();
  // Das angebundene Modell versteht keinen Ton und steht darum nicht da.
  await expect(wahl.getByRole("radio")).toHaveCount(2);

  // Der Punkt wechselt erst mit der Antwort des Servers, darum nicht `check`.
  await wahl.getByLabel(de["mikrofonweg.rechner"]).click();
  await expect(fenster.getByLabel(de["mikrofonweg.sprache"])).toHaveValue("de");
  const liste = fenster.getByRole("combobox", { name: de["mikrofonweg.wahl"] });
  await expect(liste.getByRole("option")).toHaveText(["Empfohlen: Transcribe, 2,4 GB", "Schneller: Transcribe Nano, 528 MB", "Whisper, 528 MB"]);
  await liste.selectOption("klein");
  await page.screenshot({ path: test.info().outputPath("wahl.png") });

  const laden = fenster.getByRole("button", { name: de["mikrofonweg.holen"].replace("{groesse}", "528 MB") });
  await laden.click();
  await expect(fenster.getByRole("progressbar")).toHaveAttribute("value", String(120 * MB));
  await page.screenshot({ path: test.info().outputPath("laedt.png") });
  await fenster.getByRole("button", { name: de["einstellungen.abbrechen"], exact: true }).click();
  await laden.click();

  // Der Fortschritt kommt von selbst nach, am Ende ist das Modell bereit.
  rechner({ vorgang: null, modelle: stand.rechner?.modelle.map((m) => ({ ...m, geladen: m.id === "klein" })) ?? [] });
  await expect(fenster.getByText(de["mikrofonweg.bereit"])).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("bereit.png") });
  await fenster.getByRole("button", { name: de["mikrofonweg.loeschen"] }).click();
  await expect(laden).toBeVisible();
});
