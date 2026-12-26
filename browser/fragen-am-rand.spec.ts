import type { Page } from "@playwright/test";
import { sessionSchema, type Gespraech, type PlanSchritt, type SessionNachricht } from "../src/shared/schemas";
import { de, expect, test } from "./fixtures";

// Ticket 78: Am linken Rand des Gesprächs steht ein Strich pro Nachricht der Person, ab drei Nachrichten wie im Chat von
// DeepTutor. Plan und Gespräch kommen abgefangen, das Modell schreibt hier nicht.

function nachricht(nr: number, rolle: "person" | "turny", text: string): SessionNachricht {
  return {
    id: `00000000-0000-4000-8000-${String(nr).padStart(12, "0")}`,
    rolle,
    text,
    sicherheit: null,
    zeitpunkt: new Date().toISOString(),
  };
}

/** Ein Gespräch mit `anzahl` Fragen der Person, jede mit einer langen Antwort von Turny dahinter. */
function gespraechMit(anzahl: number): Gespraech {
  const nachrichten: SessionNachricht[] = [];
  for (let i = 1; i <= anzahl; i++) {
    nachrichten.push(nachricht(2 * i, "person", `Frage ${i} zur Nachlast des Herzens bei ACE-Hemmern und mehr Wörtern danach`));
    nachrichten.push(nachricht(2 * i + 1, "turny", `Antwort ${i}.\n${"Ein langer Absatz von Turny.\n".repeat(30)}`));
  }
  return {
    nachrichten,
    offen: { art: "lernzielfrage", text: "Was ändert sich für das Herz?", eigenschaften: [] },
    dokumente: [],
    bewertungen: [],
    grobfragen: [],
    hinweise: [],
  };
}

async function sessionMit(page: Page, anzahl: number) {
  await page.route("**/api/sessions/*/plan", async (route) => {
    const gelesen = sessionSchema.parse(
      await (await route.fetch({ method: "GET", url: route.request().url().replace(/\/plan$/, "") })).json(),
    );
    const plan: PlanSchritt[] = [{ nr: 1, name: "ACE-Hemmer", status: "laeuft", voraussetzungen: [], gruppe: null, lernziele: [] }];
    await route.fulfill({ status: 201, json: { ...gelesen, plan } });
  });
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    await route.fulfill({ json: gespraechMit(anzahl) });
  });
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.session"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neue_session.titel"] });
  await dialog.getByRole("textbox", { name: de["neue_session.schwerpunkt"] }).fill("ACE-Hemmer");
  await dialog.getByRole("textbox", { name: de["lernziele.eigenes_platzhalter"] }).fill("ACE-Hemmer");
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] }).click();
  await page.getByRole("dialog", { name: de["ablenkung.titel"] }).getByRole("button", { name: de["ablenkung.trotzdem"] }).click();
  await expect(page.getByText(`Antwort ${anzahl}.`)).toBeVisible();
}

test("mit zwei Nachrichten der Person fehlt die Leiste am Rand", async ({ person: { page } }) => {
  await sessionMit(page, 2);
  await expect(page.getByRole("navigation", { name: de["rand.leiste"] })).toHaveCount(0);
});

test("ab drei Nachrichten der Person steht am Rand ein Strich pro Nachricht", async ({ person: { page } }) => {
  await sessionMit(page, 3);
  const leiste = page.getByRole("navigation", { name: de["rand.leiste"] });
  await expect(leiste.getByRole("button")).toHaveCount(3);
});

test("jeder Strich trägt die ersten Wörter der Nachricht als Namen und zeigt sie beim Fokus mit der Tastatur", async ({ person: { page } }) => {
  await sessionMit(page, 3);
  const leiste = page.getByRole("navigation", { name: de["rand.leiste"] });
  const anfang = (i: number) => `Frage ${i} zur Nachlast des Herzens bei ACE-Hemmern …`;
  const erster = leiste.getByRole("button", { name: de["rand.strich"].replace("{anfang}", anfang(1)) });
  await expect(erster).toBeVisible();

  // Der Fokus kommt per Tab auf die Striche, wie bei einer Person ohne Maus.
  await erster.focus();
  await page.keyboard.press("Tab");
  await expect(leiste.getByRole("button", { name: de["rand.strich"].replace("{anfang}", anfang(2)) })).toBeFocused();
  await expect(leiste.getByText(anfang(2))).toBeVisible();
  await page.keyboard.press("Shift+Tab");
  await expect(erster).toBeFocused();
  await expect(leiste.getByText(anfang(1))).toBeVisible();
  await expect(leiste.getByText(anfang(2))).toBeHidden();
});

test("Klick auf einen Strich bringt die Nachricht in den sichtbaren Bereich", async ({ person: { page } }) => {
  await sessionMit(page, 3);
  const verlauf = page.getByRole("region", { name: de["schritt.gespraech"] });
  const erste = verlauf.getByText("Frage 1 zur Nachlast des Herzens bei ACE-Hemmern und mehr Wörtern danach", { exact: true });
  // Das Gespräch steht am Ende, die erste Frage liegt weit oben.
  await expect(erste).not.toBeInViewport();

  const leiste = page.getByRole("navigation", { name: de["rand.leiste"] });
  await leiste.getByRole("button").first().click();

  await expect(erste).toBeInViewport();
});
