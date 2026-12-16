import type { Locator } from "@playwright/test";
import { de, expect, leisteOeffnen, reihenfolgeErwarten, test, themaVorbereiten } from "./fixtures";

/** Legt in der offenen Seitenleiste über ihr + einen Ordner an. */
async function ordnerAnlegen(nav: Locator, name: string): Promise<void> {
  await nav.getByRole("button", { name: de["leiste.neu"], exact: true }).click();
  // Der Knopf trägt vor dem Wort ein Symbol, darum am Ende verankert statt exakt.
  await nav.getByRole("button", { name: new RegExp(`${de["leiste.neu.ordner"]}$`) }).click();
  await nav.getByRole("textbox", { name: de["leiste.ordnername"] }).fill(name);
  await nav.getByRole("button", { name: de["leiste.ordner_anlegen"] }).click();
  await expect(nav.getByRole("button", { name })).toBeVisible();
}

/** Die Zeile eines Ordners: sein Name und daneben Stift, ↑ und ↓. */
function ordnerZeile(nav: Locator, name: string): Locator {
  return nav.getByRole("button", { name }).locator("xpath=..");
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

  await ordnerZeile(nav, "Biochemie").getByRole("button", { name: de["leiste.ordner_umbenennen"] }).click();
  const eingabe = nav.getByRole("textbox", { name: de["leiste.ordner_umbenennen"] });
  await eingabe.fill("Physiologie");
  await nav.getByRole("button", { name: de["leiste.ordner_umbenennen_fertig"] }).click();
  await expect(nav.getByRole("button", { name: "Physiologie" })).toBeVisible();
  await expect(nav.getByRole("button", { name: "Biochemie" })).toHaveCount(0);

  // Der erste Ordner hat kein ↑, der letzte kein ↓.
  await expect(ordnerZeile(nav, "Anatomie").getByRole("button", { name: de["leiste.ordner_nach_oben"] })).toHaveCount(0);
  await expect(ordnerZeile(nav, "Chirurgie").getByRole("button", { name: de["leiste.ordner_nach_unten"] })).toHaveCount(0);

  await ordnerZeile(nav, "Chirurgie").getByRole("button", { name: de["leiste.ordner_nach_oben"] }).click();
  await reihenfolgeErwarten(nav, ["Anatomie", "Chirurgie", "Physiologie"]);
  await ordnerZeile(nav, "Anatomie").getByRole("button", { name: de["leiste.ordner_nach_unten"] }).click();
  await reihenfolgeErwarten(nav, ["Chirurgie", "Anatomie", "Physiologie"]);

  await page.reload();
  nav = await leisteOeffnen(page);
  await reihenfolgeErwarten(nav, ["Chirurgie", "Anatomie", "Physiologie"]);
});

test("Thema in einen Ordner verschieben und wieder heraus", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Herzinsuffizienz");
  let nav = await leisteOeffnen(page);
  await ordnerAnlegen(nav, "Kardiologie");
  const ordner = nav.getByRole("button", { name: "Kardiologie" });
  await expect(ordner).toContainText("0");
  await expect(nav.getByText(de["leiste.ordner_leer"])).toBeVisible();

  await nav.getByRole("button", { name: de["leiste.verschieben"] }).click();
  await nav.getByRole("button", { name: "Kardiologie" }).last().click();
  await expect(ordner).toContainText("1");
  await expect(nav.getByText(de["leiste.ordner_leer"])).toBeHidden();

  await page.reload();
  nav = await leisteOeffnen(page);
  const ordnerNeu = nav.getByRole("button", { name: "Kardiologie" });
  await expect(ordnerNeu).toContainText("1");
  // Zugeklappt verschwindet das Thema mit dem Ordner.
  await ordnerNeu.click();
  await expect(nav.getByRole("button", { name: "Herzinsuffizienz" })).toBeHidden();
  await ordnerNeu.click();
  await nav.getByRole("button", { name: de["leiste.verschieben"] }).click();
  await nav.getByRole("button", { name: de["leiste.ohne_ordner"] }).click();
  await expect(ordnerNeu).toContainText("0");
  await expect(nav.getByRole("button", { name: "Herzinsuffizienz" })).toBeVisible();
});

// Ticket 98: Ordner liegen beliebig tief. Ein Ordner wandert mit dem Pfeil in einen anderen, nie in sich selbst.
test("Ordner in einen Ordner verschieben und zurück auf die oberste Ebene", async ({ person: { page } }) => {
  const nav = await leisteOeffnen(page);
  await ordnerAnlegen(nav, "Vorklinik");
  await ordnerAnlegen(nav, "Anatomie");

  await ordnerZeile(nav, "Anatomie").getByRole("button", { name: de["leiste.ordner_verschieben"] }).click();
  await nav.locator(".auswahl").getByRole("button", { name: "Vorklinik" }).click();
  await expect(nav.getByRole("button", { name: "Vorklinik" })).toContainText("1");

  // Der Oberordner bietet seinen Unterordner nicht als Ziel an; ohne andere Ordner hat er keinen Pfeil.
  await expect(ordnerZeile(nav, "Vorklinik").getByRole("button", { name: de["leiste.ordner_verschieben"] })).toHaveCount(0);

  await ordnerZeile(nav, "Anatomie").getByRole("button", { name: de["leiste.ordner_verschieben"] }).click();
  await nav.getByRole("button", { name: de["leiste.oberste_ebene"] }).click();
  await expect(nav.getByRole("button", { name: "Vorklinik" })).toContainText("0");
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
  await expect(nav.getByRole("button", { name: "Herzzyklus" })).toHaveCount(0);
  const filter = nav.getByRole("button", { name: de["leiste.nicht_zugeordnet"], exact: true });
  await filter.click();
  const abschnitt = nav.getByRole("region", { name: de["leiste.nicht_zugeordnet"] });
  await abschnitt.getByRole("button", { name: de["leiste.notiz_verschieben"] }).click();
  await abschnitt.locator(".auswahl").getByRole("button", { name: "Physiologie" }).click();

  await expect(abschnitt).toHaveText(de["leiste.suche.keine"]);
  await filter.click();
  await expect(nav.getByRole("button", { name: "Physiologie" })).toContainText("1");
  await expect(nav.locator(".ordner-inhalt").getByRole("button", { name: "Herzzyklus" })).toBeVisible();
});

test("Ziehen und Ablegen: Thema in einen Ordner und zurück auf die oberste Ebene (Ticket 187)", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Herzinsuffizienz");
  const nav = await leisteOeffnen(page);
  await ordnerAnlegen(nav, "Kardiologie");
  const ordner = nav.getByRole("button", { name: "Kardiologie" });
  const thema = nav.getByRole("button", { name: "Herzinsuffizienz" });

  await thema.dragTo(ordner);
  await expect(ordner).toContainText("1");
  await expect(nav.locator(".ordner-inhalt").getByRole("button", { name: "Herzinsuffizienz" })).toBeVisible();

  // Die freie Fläche unter dem Baum ist die oberste Ebene.
  const baum = nav.locator(".ordner-baum");
  const flaeche = await baum.boundingBox();
  await thema.dragTo(baum, { targetPosition: { x: (flaeche?.width ?? 0) / 2, y: (flaeche?.height ?? 0) - 4 } });
  await expect(ordner).toContainText("0");
  await expect(thema).toBeVisible();
});
