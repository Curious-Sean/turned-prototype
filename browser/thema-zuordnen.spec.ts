import { lernzielListeSchema, sessionSchema } from "../src/shared/schemas";
import { de, expect, sessionMitAntwort, test, themaVorbereiten } from "./fixtures";

// Ticket 503: Der freiwillige Hinweis nach "Als Karteikarte speichern" in einer Session ohne Thema. Das Speichern ist
// abgefangen, das Verschieben und das neue Thema gehen an den echten Server.

const BILDER = process.env.TURNED_BILDER_503 ?? "browser/ergebnisse/bilder-503";

test("nach dem Speichern einer Karte die Session einem neuen Thema zuordnen und in der Session bleiben", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Kardiologie");
  await page.route("**/api/versuche/*/lesezeichen", (route) => route.fulfill({ status: 201, body: "" }));
  await sessionMitAntwort(page, "<frage>Was ist die Nachlast?</frage>", {
    art: "abfrage",
    text: "Was ist die Nachlast?",
    lesezeichen: { versuchId: "00000000-0000-4000-8000-0000000000bb", gesetzt: false },
  });
  const zeichen = page.getByRole("button", { name: de["lesezeichen.setzen"] });
  const hinweis = page.getByRole("button", { name: de["lesezeichen.zuordnen"] });
  await expect(zeichen).toBeVisible();
  await expect(hinweis).toHaveCount(0);
  await zeichen.click();
  await expect(hinweis).toBeVisible();
  // Der Hinweis unterbricht nicht: kein Dialog, der Fokus bleibt am Lesezeichen.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(zeichen).toBeFocused();
  for (const breite of [390, 1280]) {
    await page.setViewportSize({ width: breite, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(breite);
    await page.screenshot({ path: `${BILDER}/hinweis-${String(breite)}.png` });
  }

  // Mit der Tastatur erreichbar, Escape führt zurück zum Lesezeichen.
  await page.keyboard.press("Tab");
  await expect(hinweis).toBeFocused();
  await page.keyboard.press("Enter");
  const wahl = page.getByRole("dialog", { name: de["leiste.session_verschieben"] });
  await expect(wahl.getByRole("button", { name: "Kardiologie" })).toBeVisible();
  await page.screenshot({ path: `${BILDER}/wahl.png` });
  await wahl.getByRole("button", { name: "Kardiologie" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("„Kardiologie“");
  await page.screenshot({ path: `${BILDER}/rueckfrage.png` });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(zeichen).toBeFocused();

  await hinweis.click();
  await wahl.getByRole("button", { name: de["kopf.neu.thema"] }).click();
  const neu = page.getByRole("dialog", { name: de["neues_thema.titel"] });
  await neu.getByRole("textbox", { name: de["neues_thema.name"], exact: true }).fill("Kreislauf");
  for (let schritt = 1; schritt < 4; schritt += 1) await neu.getByRole("button", { name: de["neues_thema.weiter"] }).click();
  await neu.getByRole("button", { name: de["neues_thema.anlegen"] }).click();
  const gezogen = page.waitForResponse((r) => r.request().method() === "PATCH" && /\/api\/sessions\/[^/]+$/.test(r.url()));
  await page.getByRole("alertdialog").getByRole("button", { name: de["umzug.bestaetigen"], exact: true }).click();
  const session = sessionSchema.parse(await (await gezogen).json());

  // Session und Lernziel liegen im neuen Thema, die Person ist weiter im Gespräch, der Hinweis ist weg.
  await expect(hinweis).toHaveCount(0);
  await expect(zeichen).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("textbox", { name: de["schritt.eingabe"] })).toBeVisible();
  const ziele = lernzielListeSchema.parse(await (await page.request.get(`/api/themen/${String(session.themaId)}/lernziele`)).json());
  expect(ziele.map((l) => l.wortlaut)).toEqual(["Nachlast"]);
});
