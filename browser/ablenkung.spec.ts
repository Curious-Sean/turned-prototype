import type { Page } from "@playwright/test";
import { de, expect, test } from "./fixtures";

// Ticket 61: Der Ablenkungs-Hinweis erkennt das Betriebssystem im Browser und zeigt, wie man die Mitteilungen des
// Computers selbst stummschaltet. Windows und macOS mit Anleitung und Link, sonst nur ein Satz.

const WINDOWS_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const MAC_SAFARI_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15";
const LINUX_UA = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";

/**
 * Gibt dem Browser ein anderes Betriebssystem vor: `platform` für `navigator.userAgentData`, `null` für Browser ohne
 * `userAgentData` wie Safari und Firefox. Lädt die Seite neu, damit es gilt.
 */
async function systemVorgeben(page: Page, userAgent: string, platform: string | null) {
  await page.addInitScript(
    ([ua, plattform]) => {
      Object.defineProperty(Navigator.prototype, "userAgent", { get: () => ua });
      Object.defineProperty(Navigator.prototype, "userAgentData", {
        get: () => (plattform === null ? undefined : { platform: plattform }),
      });
    },
    [userAgent, platform] as const,
  );
  await page.reload();
}

/** Über "Neu", "Neue Session" ohne Thema mit Schwerpunkt bis zum Ablenkungs-Hinweis. */
async function hinweisOeffnen(page: Page) {
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.session"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neue_session.titel"] });
  await dialog.getByRole("textbox", { name: de["neue_session.schwerpunkt"] }).fill("wie ein EKG entsteht");
  await dialog.getByRole("textbox", { name: de["lernziele.eigenes_platzhalter"] }).fill("wie ein EKG entsteht");
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] }).click();
  const hinweis = page.getByRole("dialog", { name: de["ablenkung.titel"] });
  await expect(hinweis).toBeVisible();
  return hinweis;
}

test("Windows: Anleitung und Link zu den Mitteilungen, Umschalten auf macOS und zurück", async ({
  person: { page },
}) => {
  await systemVorgeben(page, WINDOWS_UA, "Windows");
  const hinweis = await hinweisOeffnen(page);

  await expect(hinweis.getByText(de["ablenkung.windows_anleitung"])).toBeVisible();
  await expect(hinweis.getByRole("link", { name: de["ablenkung.einstellungen"] })).toHaveAttribute(
    "href",
    "ms-settings:notifications",
  );

  await hinweis.getByRole("button", { name: de["ablenkung.zu_macos"] }).click();
  await expect(hinweis.getByText(de["ablenkung.macos_anleitung"])).toBeVisible();
  await expect(hinweis.getByText(de["ablenkung.windows_anleitung"])).toHaveCount(0);
  await expect(hinweis.getByRole("link", { name: de["ablenkung.einstellungen"] })).toHaveAttribute(
    "href",
    "x-apple.systempreferences:com.apple.Focus-Settings.extension",
  );

  await hinweis.getByRole("button", { name: de["ablenkung.zu_windows"] }).click();
  await expect(hinweis.getByText(de["ablenkung.windows_anleitung"])).toBeVisible();
});

test("macOS ohne userAgentData, wie in Safari: Anleitung und Link zum Fokus, Umschalten auf Windows", async ({
  person: { page },
}) => {
  await systemVorgeben(page, MAC_SAFARI_UA, null);
  const hinweis = await hinweisOeffnen(page);

  await expect(hinweis.getByText(de["ablenkung.macos_anleitung"])).toBeVisible();
  await expect(hinweis.getByRole("link", { name: de["ablenkung.einstellungen"] })).toHaveAttribute(
    "href",
    "x-apple.systempreferences:com.apple.Focus-Settings.extension",
  );

  await hinweis.getByRole("button", { name: de["ablenkung.zu_windows"] }).click();
  await expect(hinweis.getByText(de["ablenkung.windows_anleitung"])).toBeVisible();
  await expect(hinweis.getByRole("link", { name: de["ablenkung.einstellungen"] })).toHaveAttribute(
    "href",
    "ms-settings:notifications",
  );
});

test("anderes System: nur der Satz zum Stummschalten, ohne Link und ohne Umschalten", async ({ person: { page } }) => {
  await systemVorgeben(page, LINUX_UA, "Linux");
  const hinweis = await hinweisOeffnen(page);

  await expect(hinweis.getByText(de["ablenkung.andere_anleitung"], { exact: true })).toBeVisible();
  await expect(hinweis.getByRole("link")).toHaveCount(0);
  await expect(hinweis.getByRole("button", { name: de["ablenkung.zu_windows"] })).toHaveCount(0);
  await expect(hinweis.getByRole("button", { name: de["ablenkung.zu_macos"] })).toHaveCount(0);
});
