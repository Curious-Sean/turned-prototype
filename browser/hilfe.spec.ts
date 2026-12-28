import type { Page } from "@playwright/test";
import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 41: der Bereich "Hilfe" unten im Fenster "Einstellungen", wie im Mockup: Häufige Fragen, Demo-Tour, Datenschutz,
// Impressum (04-oberflaeche.md, "Hilfe"; 05-transparenz-datenschutz.md).

async function hilfeOeffnen(page: Page) {
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: de["einstellungen.titel"] }).click();
  const fenster = page.getByRole("dialog", { name: de["einstellungen.titel"] });
  await fenster.getByRole("navigation").getByRole("button", { name: de["hilfe.titel"], exact: true }).click();
  const hilfe = fenster.getByRole("group", { name: de["hilfe.titel"] });
  await expect(hilfe).toBeVisible();
  return hilfe;
}

test("Häufige Fragen klappen auf, die Antwort zur KI nennt die Materialtreue statt Modellwissen", async ({ person: { page } }) => {
  const hilfe = await hilfeOeffnen(page);
  await hilfe.getByRole("button", { name: de["hilfe.faq"] }).click();
  const frage = hilfe.getByRole("button", { name: de["hilfe.faq.ki_richtig.frage"] });
  await expect(frage).toHaveAttribute("aria-expanded", "false");
  await frage.click();
  await expect(frage).toHaveAttribute("aria-expanded", "true");
  const antwort = hilfe.getByText(de["hilfe.faq.ki_richtig.antwort"]);
  await expect(antwort).toBeVisible();
  await expect(antwort).toContainText("Materialtreue");
  await expect(antwort).not.toContainText("Modellwissen");

  await frage.click();
  await expect(antwort).toBeHidden();
});

// Alle Anbieter, an die Texte der Person gehen können: die fünf Anbieter, aus denen der Administrator das gute und das
// günstige Modell wählt (ADR 0007, `anbieterSchema`), Cohere für Embeddings und Reranker (ADR 0004) und TypeSafe für den
// Entscheider Jev (ADR 0002).
const ANBIETER = ["Anthropic", "OpenAI", "Mistral", "Google", "OpenRouter", "Cohere", "TypeSafe"];

test("Datenschutz öffnet die Transparenzseite, sie nennt jeden Anbieter aus dem Datenfluss", async ({ person: { page } }) => {
  const hilfe = await hilfeOeffnen(page);
  await hilfe.getByRole("button", { name: de["hilfe.datenschutz"] }).click();
  await expect(page.getByRole("dialog", { name: de["einstellungen.titel"] })).toBeHidden();
  const seite = page.getByRole("main");
  await expect(seite.getByRole("heading", { level: 1, name: de["transparenz.titel"] })).toBeVisible();
  const anbieter = seite.getByRole("region", { name: de["transparenz.anbieter.titel"] });
  for (const name of ANBIETER) await expect(anbieter).toContainText(name);
});

test("Zur Datenschutzerklärung in den häufigen Fragen öffnet dieselbe Seite", async ({ person: { page } }) => {
  const hilfe = await hilfeOeffnen(page);
  await hilfe.getByRole("button", { name: de["hilfe.faq"] }).click();
  await hilfe.getByRole("button", { name: de["hilfe.faq.daten.frage"] }).click();
  await hilfe.getByRole("button", { name: de["hilfe.zur_datenschutzerklaerung"] }).click();
  await expect(page.getByRole("main").getByRole("heading", { level: 1, name: de["transparenz.titel"] })).toBeVisible();
});

// 05-transparenz-datenschutz.md, "Claude-Abschnitt": ein abgeschlossener Block, den turned ganz löscht, wenn es Claude nicht
// mehr nutzt. Andere Abschnitte verweisen nicht auf ihn.
test("Der Claude-Abschnitt ist ein eigener Block mit beiden Zusätzen, kein anderer Abschnitt verweist auf ihn", async ({ person: { page } }) => {
  const hilfe = await hilfeOeffnen(page);
  await hilfe.getByRole("button", { name: de["hilfe.datenschutz"] }).click();
  const seite = page.getByRole("main");
  const claude = seite.getByRole("region", { name: de["claude_abschnitt.titel"] });
  await expect(claude.getByRole("heading", { name: de["claude_abschnitt.nutzungsbedingungen"] })).toBeVisible();
  await expect(claude.getByRole("heading", { name: de["claude_abschnitt.datenschutz"] })).toBeVisible();
  await expect(claude.getByRole("link", { name: "Usage Policy" })).toHaveAttribute("href", "https://www.anthropic.com/legal/aup");
  await expect(claude.getByRole("link", { name: "Commercial Terms" })).toHaveAttribute("href", "https://www.anthropic.com/legal/commercial-terms");

  // Ohne den Block bleibt eine Seite ohne Verweis auf ihn: keine Sprungmarke, kein Text über den Abschnitt.
  const ohneBlock = await seite.evaluate((main, titel) => {
    const kopie = main.cloneNode(true) as HTMLElement;
    for (const s of kopie.querySelectorAll("section")) if (s.querySelector("h2")?.textContent === titel) s.remove();
    return { text: kopie.innerText, sprungmarken: kopie.querySelectorAll('a[href^="#"]').length, bloecke: kopie.querySelectorAll("section").length };
  }, de["claude_abschnitt.titel"]);
  expect(ohneBlock.bloecke).toBeGreaterThan(0);
  expect(ohneBlock.sprungmarken).toBe(0);
  expect(ohneBlock.text).not.toContain(de["claude_abschnitt.titel"]);
});

test("Impressum öffnet die Seite mit Betreiber und Kontakt wie im Mockup", async ({ person: { page } }) => {
  const hilfe = await hilfeOeffnen(page);
  await hilfe.getByRole("button", { name: de["hilfe.impressum"] }).click();
  await expect(page.getByRole("dialog", { name: de["einstellungen.titel"] })).toBeHidden();
  const seite = page.getByRole("main");
  await expect(seite.getByRole("heading", { level: 1, name: de["impressum.titel"] })).toBeVisible();
  await expect(seite).toContainText("Sean Oppliger");
  await expect(seite.getByRole("link", { name: "info@turned.ch" })).toHaveAttribute("href", "mailto:info@turned.ch");
  await expect(seite.getByRole("heading", { name: de["impressum.haftung.titel"] })).toBeVisible();
});

test("Impressum einer Instanz ohne Betreiber nennt den Gründer nur als Urheber (Ticket 542)", async ({ person: { page } }) => {
  await page.route("**/api/betreiber", (route) => route.fulfill({ json: { betreiber: null } }));
  const hilfe = await hilfeOeffnen(page);
  await hilfe.getByRole("button", { name: de["hilfe.impressum"] }).click();
  const seite = page.getByRole("main");
  await expect(seite).toContainText("Für diese Instanz ist kein Betreiber eingetragen.");
  await expect(seite).toContainText("Turned stammt von Sean Oppliger.");
  // Ticket 545: Die Rechte liegen beim Urheber, egal wer die Instanz betreibt.
  await expect(seite).toContainText("Die Rechte liegen bei Sean Oppliger oder");
  await expect(seite).toContainText("schriftliche Zustimmung von Sean Oppliger.");
  await expect(seite.getByRole("img", { name: "Sean Oppliger" })).toHaveCount(0);
  await expect(seite.getByRole("link", { name: "info@turned.ch" })).toHaveCount(0);
});

// Ticket 315, entschieden vom Gründer am 21.12.2026: Demo-Tour und Demo entfallen, die Hilfe zeigt alle Hinweise zum Nachlesen.
test("Hilfe zeigt alle Hinweise und schaltet sie ab", async ({ person: { page } }) => {
  const hilfe = await hilfeOeffnen(page);
  await hilfe.getByText(de["hilfe.hinweise"], { exact: true }).click();
  await expect(hilfe.getByText(de["hinweis.wiederholen.text"])).toBeVisible();
  await expect(hilfe.getByRole("checkbox", { name: de["hilfe.hinweise_zeigen"] })).not.toBeChecked();
  await expect(hilfe.getByRole("link", { name: "Demo ansehen" })).toHaveCount(0);
});

// Entschieden vom Gründer am 14.12.2026 (Frage 2 der Vorlage): Fables Texte statt der Mockup-Antworten, die in der App
// nicht stimmen.
const GEAENDERTE_ANTWORTEN = [
  {
    frage: "Ist das schon die fertige App?",
    antwort:
      "Nein. Turned ist ein Prototyp im Test. Turny arbeitet mit einem echten KI-Modell und kann sich irren. Einzelne Knöpfe sind noch Attrappen, die Transparenzseite nennt sie.",
  },
  {
    frage: "Was kostet Turned?",
    antwort:
      "Der Prototyp ist für dich kostenlos. turned bezahlt die KI bis zu einem Kostenlimit pro Woche. Ist es erreicht, pausiert Turny bis zur nächsten Woche.",
  },
  {
    frage: "Wer sieht meine Daten?",
    antwort:
      "Deine Inhalte siehst in turned nur du. Damit Turny antworten kann, gehen deine Texte, Teile deiner Dokumente und deine Skizzen an die Modellanbieter, die die Transparenzseite nennt. Feedback lesen die Administratoren im Wortlaut. Alles Weitere steht in der Datenschutzerklärung.",
  },
];
for (const { frage, antwort } of GEAENDERTE_ANTWORTEN) {
  test(`Häufige Fragen: ${frage}`, async ({ person: { page } }) => {
    const hilfe = await hilfeOeffnen(page);
    await hilfe.getByRole("button", { name: de["hilfe.faq"] }).click();
    await hilfe.getByRole("button", { name: frage }).click();
    await expect(hilfe.getByText(antwort)).toBeVisible();
  });
}

// Entschieden vom Gründer am 14.12.2026 (Frage 4 der Vorlage): Foto wie im Mockup vom eigenen Server, "Hinweis zum
// Inhalt" mit Fables Text, Softwareliste aus den ausgelieferten Paketen, keine Postadresse.
test("Impressum zeigt Foto vom eigenen Server, Hinweis zum Inhalt, Softwareliste und Stand Dezember 2026", async ({ person: { page }, baseURL }) => {
  const hilfe = await hilfeOeffnen(page);
  await hilfe.getByRole("button", { name: de["hilfe.impressum"] }).click();
  const seite = page.getByRole("main");

  const foto = seite.getByRole("img", { name: "Sean Oppliger" });
  await expect(foto).toBeVisible();
  expect(new URL(await foto.evaluate((b: HTMLImageElement) => b.currentSrc)).origin).toBe(baseURL);
  expect(await foto.evaluate((b: HTMLImageElement) => b.complete && b.naturalWidth > 0)).toBe(true);

  await expect(seite.getByRole("heading", { name: "Hinweis zum Inhalt" })).toBeVisible();
  await expect(seite).toContainText(
    "turned ist ein Prototyp im Test. Antworten von Turny stammen von einem KI-Modell und können falsch sein. Die Vorbilder im Profil sind erfunden. Einzelne Knöpfe sind Attrappen, die Transparenzseite nennt sie.",
  );
  await expect(seite).not.toContainText("Beispieldaten");

  const software = seite.getByRole("region", { name: "Open-Source-Software" });
  await expect(software).toContainText("react");
  await expect(software).toContainText("MIT-Lizenz");
  await expect(software).toContainText("Apache-Lizenz 2.0");
  await expect(software).toContainText("Mozilla Public License 2.0");
  await expect(software).not.toContainText("Mermaid");

  await expect(seite).toContainText("Stand: Dezember 2026");
});
