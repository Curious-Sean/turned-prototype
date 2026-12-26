import { de, expect, leisteOeffnen, menuePunkt, sessionMitAntwort, test } from "./fixtures";

/** Ticket 407: Bilder für die Sichtprüfung, nur wenn `TURNED_BILDER_407` gesetzt ist. */
const BILDER = process.env.TURNED_BILDER_407;

test("die Person benennt eine Session über den Stift im Kopf und über das Menü der Seitenleiste um (Ticket 407)", async ({ person: { page } }) => {
  await sessionMitAntwort(page, "Was ist die Nachlast?");
  const kopf = page.getByRole("heading", { level: 1 });
  await expect(kopf).toContainText("Nachlast");

  // Stift im Kopf.
  await page.getByRole("button", { name: de["session.umbenennen"] }).click();
  if (BILDER) await page.screenshot({ path: `${BILDER}/kopf-feld.png` });
  const feld = page.getByRole("textbox", { name: de["session.name"] });
  await feld.fill("Mein Herzkreislauf");
  await feld.press("Enter");
  await expect(kopf).toContainText("Mein Herzkreislauf");
  if (BILDER) await page.screenshot({ path: `${BILDER}/kopf.png` });

  // Menü der Seitenleiste, der Kopf der offenen Session zieht nach.
  const nav = await leisteOeffnen(page);
  const zeile = nav.locator(".leiste-session").filter({ hasText: "Mein Herzkreislauf" });
  await menuePunkt(zeile, de["leiste.session_umbenennen"]);
  if (BILDER) await page.screenshot({ path: `${BILDER}/leiste-feld.png` });
  await nav.getByRole("textbox", { name: de["leiste.session_umbenennen"] }).fill("Nachlast von Hand");
  await nav.getByRole("button", { name: de["leiste.ordner_umbenennen_fertig"] }).click();
  await expect(nav.locator(".leiste-session").filter({ hasText: "Nachlast von Hand" })).toHaveCount(1);
  if (BILDER) await page.screenshot({ path: `${BILDER}/leiste.png` });
  await nav.getByRole("button", { name: de["leiste.schliessen"] }).click();
  await expect(kopf).toContainText("Nachlast von Hand");
});
