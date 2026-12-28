import type { Locator } from "@playwright/test";
import { sessionSchema } from "../src/shared/schemas";
import { de, expect, imViewerOeffnen, sessionMitAntwort, test } from "./fixtures";

// Ticket 555 und 560: Formel, Strukturformel, Noten und Schaltplan im Gespräch und in der Mitschrift. Zeichnen braucht einen Browser, darum
// steht die Prüfung hier. Das Modell schreibt nicht.

const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };
const KAPUTT = "\\frac{a}{";
const BLOECKE = [
  "```math\n\\ce{2H2 + O2 -> 2H2O} \\quad c < \\frac{n}{V}\n```",
  "```smiles\nCC(=O)Oc1ccccc1C(=O)O\n```",
  "```abc\nX:1\nT:C-Dur\nM:4/4\nL:1/4\nK:C\nCDEF|GABc|]\n```",
  "```circuitikz\n\\draw (0,0) to[battery1, l=$U_0$] (0,2) to[R, l=10 kΩ] (3,2) to[C, l=$C_1$] (3,0) -- (0,0);\n```",
  `\`\`\`math\n${KAPUTT}\n\`\`\``,
  "```smiles\nkein Molekül\n```",
  "```abc\nnur Text\n```",
  "```circuitikz\n\\draw (0,0) to[Quatsch] (2,0);\n```",
].join("\n\n");

async function geprueft(ort: Locator) {
  await expect(ort.locator(".katex-html").first()).toBeVisible();
  for (const name of [de["fachzeichen.bild.strukturformeln"], de["fachzeichen.bild.noten"], de["fachzeichen.bild.schaltplaene"]]) {
    const bild = ort.getByRole("img", { name: new RegExp(`^${name}: `) });
    // Einen Schaltplan zeichnet der Server, unter Last dauert das einige Sekunden.
    await expect(bild).toBeVisible({ timeout: 45_000 });
    await expect.poll(() => bild.evaluate((b: HTMLImageElement) => b.naturalWidth)).toBeGreaterThan(40);
  }
  // Ein fehlerhafter Block zeigt seinen Text.
  await expect(ort.locator("pre.diagramm-quelltext")).toHaveText([KAPUTT, "kein Molekül", "nur Text", "\\draw (0,0) to[Quatsch] (2,0);"], { timeout: 45_000 });
}

test("Fachzeichen stehen gezeichnet im Gespräch und in der Mitschrift, ein fehlerhafter Block zeigt seinen Text", async ({ person: { page } }) => {
  // Die Mitschrift steht schon, bevor die Session aufgeht: So liest der Viewer sie mit den Blöcken.
  await page.route("**/api/sessions", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const antwort = await route.fetch();
    const { id } = sessionSchema.parse(await antwort.json());
    const markdown = `## Konzepte\n### Aspirin\n\n${BLOECKE}`;
    expect((await page.request.patch(`/api/sessions/${id}/mitschrift`, { headers: ursprung, data: { markdown } })).ok()).toBe(true);
    await route.fulfill({ response: antwort });
  });
  await sessionMitAntwort(page, `So sieht es aus.\n\n${BLOECKE}`);
  await geprueft(page.getByRole("region", { name: de["schritt.gespraech"] }));

  await imViewerOeffnen(page, de["viewer.mitschrift_eintrag"]);
  await geprueft(page.locator(".mitschrift-text"));
});
