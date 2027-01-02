import { sessionSchema } from "../src/shared/schemas";
import { de, expect, leisteOeffnen, test } from "./fixtures";

/** Bilder für die Sichtprüfung, nur wenn `TURNED_BILDER_793` gesetzt ist. */
const BILDER = process.env.TURNED_BILDER_793;

test("die Person wählt unter Inhalte mehrere Sessions und löscht sie zusammen, ebenso eine Mitschrift (Ticket 793)", async ({ person: { page } }) => {
  const headers = { origin: new URL(page.url()).origin };
  let pulslast = "";
  for (const schwerpunkt of ["Nachlast", "Vorlast", "Pulslast"]) {
    const antwort = await page.request.post("/api/sessions", { headers, data: { themaId: null, schwerpunkt, dokumentIds: [] } });
    const { id } = sessionSchema.parse(await antwort.json());
    pulslast = id;
    await page.request.patch(`/api/sessions/${id}/mitschrift`, { headers, data: { markdown: `## Konzepte\n\n### ${schwerpunkt}\n- x` } });
  }
  await page.reload();
  const oeffnen = async (art: "sessions" | "mitschriften") => {
    const nav = await leisteOeffnen(page);
    await nav.getByRole("tab", { name: de["leiste.reiter.inhalte"] }).click();
    await nav.getByRole("button", { name: new RegExp(`^${de[`leiste.inhalte.${art}`]}`) }).click();
    await expect(nav).toBeHidden();
    return page.getByRole("main");
  };

  const seite = await oeffnen("sessions");
  await expect(seite.locator(".skizzen-karte")).toHaveCount(3);
  await expect(seite.getByRole("checkbox")).toHaveCount(0);
  await seite.getByRole("button", { name: de["inhalte.auswahl.auswaehlen"], exact: true }).click();
  await seite.getByRole("checkbox", { name: "Nachlast auswählen" }).check();
  await seite.getByRole("checkbox", { name: "Vorlast auswählen" }).check();
  const leiste = seite.locator(".inhalte-auswahlleiste");
  await expect(leiste).toContainText("2 ausgewählt");
  await leiste.getByRole("button", { name: de["loeschen"] }).click();
  const frage = leiste.getByRole("alertdialog");
  await expect(frage).toContainText(de["inhalte.auswahl.frage_sessions"]);
  await expect(frage.getByRole("checkbox")).not.toBeChecked();
  if (BILDER) await page.screenshot({ path: `${BILDER}/sessions.png` });
  await frage.getByRole("button", { name: de["loeschen"], exact: true }).click();
  await expect(seite.locator(".skizzen-karte")).toHaveCount(1);
  await expect(seite.getByRole("checkbox")).toHaveCount(0);

  // Ohne Häkchen blieben die Mitschriften. Jede lässt sich auch allein löschen.
  await oeffnen("mitschriften");
  await expect(seite.locator(".skizzen-karte")).toHaveCount(3);
  if (BILDER) await page.screenshot({ path: `${BILDER}/mitschriften.png` });
  const karte = seite.locator(".skizzen-karte").filter({ hasText: "Nachlast" });
  await karte.getByRole("button", { name: de["loeschen"] }).click();
  await karte.getByRole("alertdialog").getByRole("button", { name: de["loeschen"], exact: true }).click();
  await expect(seite.locator(".skizzen-karte")).toHaveCount(2);

  // Ticket 794: Hat die Session inzwischen eine neue Mitschrift, meldet der Papierkorb den Tausch, sonst nicht.
  const zweite = seite.locator(".skizzen-karte").filter({ hasText: "Pulslast" });
  await zweite.getByRole("button", { name: de["loeschen"] }).click();
  await zweite.getByRole("alertdialog").getByRole("button", { name: de["loeschen"], exact: true }).click();
  await expect(seite.locator(".skizzen-karte")).toHaveCount(1);
  await page.request.patch(`/api/sessions/${pulslast}/mitschrift`, { headers, data: { markdown: "## Konzepte\n\n### Neueres\n- x" } });
  await (await leisteOeffnen(page)).getByRole("button", { name: de["papierkorb"] }).click();
  const zurueck = (name: string) =>
    seite.getByRole("listitem").filter({ hasText: name }).filter({ hasText: de["papierkorb.art.mitschrift"] }).getByRole("button", { name: de["papierkorb.wiederherstellen"] });
  await zurueck("Nachlast").click();
  await expect(page.getByText(de["papierkorb.wiederhergestellt"], { exact: true })).toBeVisible();
  await zurueck("Pulslast").click();
  await expect(page.getByText(de["papierkorb.mitschrift_getauscht"])).toBeVisible();
  await expect(zurueck("Pulslast")).toHaveCount(1);
  if (BILDER) await page.screenshot({ path: `${BILDER}/tausch.png` });
});
