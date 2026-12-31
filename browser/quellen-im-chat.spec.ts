import { mkdirSync } from "node:fs";
import type { Kontext } from "../src/shared/schemas";
import { de, expect, sessionMitAntwort, test } from "./fixtures";

// Ticket 256: Der Knopf im Antwortbereich zeigt die Zahl der Einträge im Kontext, ein Klick öffnet die Liste. Der
// Kontext kommt abgefangen, damit die Liste Dokumente hat.

/** Bilder für den Nutzer, nur wenn `TURNED_BILDER_256` gesetzt ist. */
const BILDER = process.env.TURNED_BILDER_256;

const dokument = (i: number): Kontext["dokumente"][number] => ({
  id: `00000000-0000-4000-8000-0000000000${String(i).padStart(2, "0")}`,
  kurz: `D${String(i)}`,
  dateiname: `Kapitel ${String(i)}.pdf`,
  art: "pdf",
  an: true,
  hinzugefuegt: false,
});

for (const anzahl of [1, 12, 60]) {
  test(`mit ${String(anzahl)} Dokumenten: die Zahl stimmt, das Kreuz nimmt eines heraus und die Zahl sinkt sofort`, async ({
    person: { page },
  }) => {
    let stand: Kontext = {
      tokens: 20_000,
      grenze: 170_000,
      mitschriftAn: true,
      planAn: true,
      dokumente: Array.from({ length: anzahl }, (_, i) => dokument(i + 1)),
      notizen: [],
      mitschriften: [],
    };
    await page.route("**/api/sessions/*/kontext", async (route) => {
      if (route.request().method() === "PUT") {
        const body = route.request().postDataJSON() as {
          id: string;
          zustand: string;
        };
        if (body.zustand === "entfernt")
          stand = {
            ...stand,
            dokumente: stand.dokumente.filter((d) => d.id !== body.id),
          };
      }
      await route.fulfill({ json: stand });
    });
    await sessionMitAntwort(page, "Die Nachlast ist der Widerstand.");

    const knopf = page.getByRole("button", {
      name: de["quellen.knopf"].replace("{n}", String(anzahl + 1)),
    });
    await knopf.click();
    const liste = page.getByRole("dialog", { name: de["quellen.titel"] });
    await expect(
      liste.getByRole("button", { name: "Kapitel 1.pdf", exact: true }),
    ).toBeVisible();
    await expect(
      liste.getByRole("button", { name: de["kontext.hinzufuegen"] }),
    ).toBeVisible();
    if (BILDER) {
      mkdirSync(BILDER, { recursive: true });
      await page.screenshot({ path: `${BILDER}/liste-${String(anzahl)}.png` });
    }

    // Ticket 735: Viele Einträge stehen als Leiste rechts. Der Knopf bleibt frei, er und das Kreuz schliessen sie.
    if (anzahl === 60) {
      await liste.getByRole("button", { name: de["leiste.schliessen"] }).click();
      await expect(liste).toBeHidden();
      await knopf.click();
      await knopf.click();
      await expect(liste).toBeHidden();
      await knopf.click();
    }

    await liste
      .getByRole("button", {
        name: `${de["kontext.entfernen"]}: Kapitel 1.pdf`,
      })
      .click();
    await liste
      .getByRole("alert")
      .getByRole("button", { name: de["kontext.entfernen"] })
      .click();
    await expect(
      page.getByRole("button", {
        name: de["quellen.knopf"].replace("{n}", String(anzahl)),
      }),
    ).toBeVisible();
    await expect(
      liste.getByRole("button", { name: "Kapitel 1.pdf", exact: true }),
    ).toBeHidden();
  });
}
