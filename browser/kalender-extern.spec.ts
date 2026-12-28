import { de, expect, test } from "./fixtures";

// Ticket 393: externen Kalender über einen iCal-Link verbinden. Der echte Server lehnt einen Link mit http ab, ohne ihn
// abzurufen. Für das Verbinden selbst antwortet eine Attrappe an Stelle des Servers: Der Browser-Test erreicht keinen
// öffentlichen Kalender.

/** Das Datum in `tage` Tagen als JJJJ-MM-TT, in Ortszeit wie im Browser. */
function inTagen(tage: number): string {
  const d = new Date();
  d.setDate(d.getDate() + tage);
  const zwei = (n: number) => String(n).padStart(2, "0");
  return `${String(d.getFullYear())}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`;
}

test("iCal-Link verbinden: Fehlermeldung, graue Termine mit Quelle, Trennen", async ({ person: { page } }) => {
  await page.getByRole("button", { name: de["kalender.titel"], exact: true }).click();
  const kalender = page.getByRole("dialog", { name: de["kalender.titel"] });
  await kalender.getByRole("button", { name: de["kalender.extern_verbinden"] }).click();
  await expect(kalender.getByText(de["kalender.anleitung_google"])).toBeVisible();

  await kalender.getByRole("textbox", { name: de["kalender.ical_link"] }).fill("http://example.com/kalender.ics");
  await kalender.getByRole("button", { name: de["kalender.verbinden"], exact: true }).click();
  await expect(page.getByRole("status")).toContainText(de["kalender.fehler_kalender_link_ungueltig"]);

  const kalenderId = "6f1c1d1e-0000-4000-8000-000000000001";
  await page.route("**/api/kalender-extern", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({
          status: 201,
          json: {
            kalender: [{ id: kalenderId, name: "Stundenplan", veraltet: false }],
            termine: [
              {
                id: "6f1c1d1e-0000-4000-8000-000000000002",
                kalenderId,
                quelle: "Stundenplan",
                name: "Anatomie",
                datum: inTagen(1),
                uhrzeit: "08:15",
                endeDatum: inTagen(1),
                endeUhrzeit: "10:00",
              },
            ],
          },
        })
      : route.fallback(),
  );
  await page.route(`**/api/kalender-extern/${kalenderId}`, (route) => route.fulfill({ status: 204 }));
  await kalender.getByRole("textbox", { name: de["kalender.ical_link"] }).fill("https://calendar.example/privat.ics");
  await kalender.getByRole("button", { name: de["kalender.verbinden"], exact: true }).click();
  await expect(page.getByRole("status")).toHaveText(de["kalender.verbunden"]);

  await kalender.locator(".kalender-tag").filter({ has: page.locator(".kalender-marke.keine") }).click();
  const eintrag = kalender.locator(".kalender-extern-termin");
  await expect(eintrag).toContainText("Anatomie");
  await expect(eintrag).toContainText("08:15–10:00 · Stundenplan");
  await expect(eintrag.getByRole("button")).toHaveCount(0);

  await kalender.getByRole("button", { name: de["kalender.trennen_name"].replace("{name}", "Stundenplan") }).click();
  await expect(eintrag).toHaveCount(0);
  await expect(kalender.getByText("Stundenplan")).toHaveCount(0);
});
