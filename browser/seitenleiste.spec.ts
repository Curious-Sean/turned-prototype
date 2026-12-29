import type { Page } from "@playwright/test";
import { notizSchema, themaSchema } from "../src/shared/schemas";
import { de, expect, kategorieChip, kategorieWaehlen, sessionMitAntwort, leisteOeffnen, test, themaVorbereiten } from "./fixtures";

async function bild(page: Page, name: string) {
  if (process.env["BILDER"]) await page.screenshot({ path: `${process.env["BILDER"]}/${name}.png` });
}

test("Reiter Ordner und Inhalte wechseln", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Pharmakologie");
  const nav = await leisteOeffnen(page);
  const sessions = nav.getByRole("tab", { name: de["leiste.reiter.ordner"] });
  const inhalte = nav.getByRole("tab", { name: de["leiste.reiter.inhalte"] });

  await expect(sessions).toHaveAttribute("aria-selected", "true");
  await expect(nav.getByRole("button", { name: "Pharmakologie", exact: true })).toBeVisible();

  await inhalte.click();
  await expect(inhalte).toHaveAttribute("aria-selected", "true");
  await expect(sessions).toHaveAttribute("aria-selected", "false");
  for (const gruppe of ["artefakte", "prozess", "selbst_erstellt"] as const) {
    await expect(nav.getByText(de[`leiste.inhalte.${gruppe}`], { exact: true })).toBeVisible();
  }
  await expect(nav.getByText(de["leiste.inhalte.karten"], { exact: true })).toBeVisible();
  await expect(nav.getByRole("button", { name: "Pharmakologie", exact: true })).toBeHidden();

  await sessions.click();
  await expect(nav.getByRole("button", { name: "Pharmakologie", exact: true })).toBeVisible();
});

// Ticket 350: Das Plus an einer Art unter "Inhalte" legt einen Eintrag dieser Art an, an "Fehler" fehlt es.
test("Plus im Reiter Inhalte, Fehler ohne Plus (Ticket 350)", async ({ person: { page } }) => {
  const nav = await leisteOeffnen(page);
  await nav.getByRole("tab", { name: de["leiste.reiter.inhalte"] }).click();
  const zeile = (art: "fehler" | "lernziele" | "todos") => nav.locator(".zeile").filter({ has: page.getByRole("button", { name: new RegExp(`^${de[`leiste.inhalte.${art}`]}( \\d+)?$`) }) });
  await expect(zeile("fehler").locator(".zeilen-aktionen")).toHaveCount(0);
  await expect(zeile("lernziele").locator(".zeilen-aktionen")).toHaveCount(0);
  await zeile("todos").hover();
  await zeile("todos").getByRole("button", { name: de["todo.neu"] }).click();
  await expect(nav).toBeHidden();
  await expect(page.getByRole("heading", { name: de["leiste.inhalte.todos"] })).toBeVisible();
  await expect(page.getByRole("button", { name: de["todo.neu"] })).toHaveAttribute("aria-expanded", "true");
});

// Ticket 350: Zu- und wieder aufgeklappt zeigt die Seitenleiste denselben Reiter und dieselben aufgeklappten Abschnitte.
test("Seitenleiste behält Reiter und Aufgeklapptes beim Zu- und Aufklappen (Ticket 350)", async ({ person: { page } }) => {
  // Den Pfeil zeigt ein Thema erst, wenn etwas darin liegt.
  const headers = { origin: process.env.TURNED_BROWSER_URL ?? "" };
  const thema = themaSchema.parse(await (await page.request.post("/api/themen", { headers, data: { name: "Pharmakologie" } })).json());
  const notiz = notizSchema.parse(await (await page.request.post("/api/notizen", { headers, data: {} })).json());
  await page.request.patch(`/api/notizen/${notiz.id}`, { headers, data: { titel: "Rezeptoren", themaId: thema.id } });
  await page.reload();
  let nav = await leisteOeffnen(page);
  await nav.getByRole("tab", { name: de["leiste.reiter.inhalte"] }).click();
  await nav.getByRole("button", { name: de["leiste.schliessen"] }).click();
  nav = await leisteOeffnen(page);
  await expect(nav.getByRole("tab", { name: de["leiste.reiter.inhalte"] })).toHaveAttribute("aria-selected", "true");

  await nav.getByRole("tab", { name: de["leiste.reiter.ordner"] }).click();
  const pfeil = nav.locator(".leiste-thema > .zeile").filter({ hasText: "Pharmakologie" }).locator("button.pfeil");
  const vorher = await pfeil.getAttribute("aria-expanded");
  await pfeil.click();
  const nachher = vorher === "true" ? "false" : "true";
  await expect(pfeil).toHaveAttribute("aria-expanded", nachher);
  await nav.getByRole("button", { name: de["leiste.schliessen"] }).click();
  nav = await leisteOeffnen(page);
  await expect(nav.getByRole("tab", { name: de["leiste.reiter.ordner"] })).toHaveAttribute("aria-selected", "true");
  await expect(nav.locator(".leiste-thema > .zeile").filter({ hasText: "Pharmakologie" }).locator("button.pfeil")).toHaveAttribute("aria-expanded", nachher);
});

// Ticket 309: Ohne Ordner und Themen legt "Thema" in "Ersten Ordner oder erstes Thema erstellen" das erste Thema an, danach das Plus am Thema.
test("Neues Thema aus der Seitenleiste", async ({ person: { page } }) => {
  let nav = await leisteOeffnen(page);
  await expect(nav.locator("p.leer")).toHaveText("Ersten Ordner oder erstes Thema erstellen");
  await nav.getByRole("button", { name: de["leiste.neu.thema"], exact: true }).click();
  await expect(nav).toBeHidden();
  await expect(page.getByRole("dialog", { name: de["neues_thema.titel"] })).toBeVisible();

  await page.keyboard.press("Escape");
  await themaVorbereiten(page, "Pharmakologie");
  nav = await leisteOeffnen(page);
  await nav.locator(".leiste-thema > .zeile").filter({ hasText: "Pharmakologie" }).getByRole("button", { name: de["leiste.plus_thema"] }).click();
  await expect(page.getByRole("dialog", { name: de["neues_thema.titel"] })).toBeVisible();
});

test("Zweite Person sieht die Themen der ersten nicht", async ({ person: { page }, zweitePerson }) => {
  await themaVorbereiten(page, "Geheimes Thema");
  await expect((await leisteOeffnen(page)).getByRole("button", { name: "Geheimes Thema", exact: true })).toBeVisible();

  const andere = await zweitePerson();
  const nav = await leisteOeffnen(andere.page);
  await expect(nav.locator("p.leer")).toHaveText("Ersten Ordner oder erstes Thema erstellen");
  await expect(nav.getByRole("button", { name: "Geheimes Thema" })).toHaveCount(0);
});

// Ticket 72: Der Eintrag "Feedback" öffnet das Feedback-Fenster mit Fehler, Wunsch und Sonstiges. Text allein reicht zum
// Absenden. Die Meldung geht an den echten Server.
test("Feedback in der Seitenleiste: Fenster mit Kategorien, Absenden mit Text allein, dann die Bestätigung", async ({
  person: { page },
}) => {
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: de["leiste.feedback"] }).click();

  const fenster = page.getByRole("dialog", { name: de["melden.titel.feedback"] });
  for (const k of ["fehler", "wunsch", "sonstiges"] as const) {
    await expect(fenster.getByRole("button", { name: de[`melden.kategorie.${k}`] })).toBeVisible();
  }
  await expect(fenster.getByRole("checkbox", { name: de["melden.kontext"] })).toBeChecked();
  await expect(fenster.getByText(de["melden.kontext.feedback"])).toBeVisible();
  const absenden = fenster.getByRole("button", { name: de["melden.absenden"] });
  await expect(absenden).toBeDisabled();
  await fenster.getByRole("textbox", { name: de["melden.freitext"] }).fill("Die Suche ist langsam.");
  await expect(absenden).toBeEnabled();
  await absenden.click();

  await expect(fenster).toBeHidden();
  await expect(page.getByRole("status").filter({ hasText: de["melden.danke"] })).toBeVisible();
});

test("Feedback geht auf Wunsch auch an die Entwicklung, scheitert es, bleibt der Text zum Kopieren (Ticket 663)", async ({ person: { page } }) => {
  // Kein Test schickt etwas an turned.ch.
  const gesendet: { text: string }[] = [];
  await page.route("**/api/meldungen/entwicklung", (route) => {
    gesendet.push(route.request().postDataJSON() as { text: string });
    return gesendet.length === 1 ? route.fulfill({ status: 502, json: { code: "entwicklung_nicht_erreicht" } }) : route.fulfill({ status: 204 });
  });
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: de["leiste.feedback"] }).click();
  const fenster = page.getByRole("dialog", { name: de["melden.titel.feedback"] });
  await fenster.getByRole("textbox", { name: de["melden.freitext"] }).fill("Die Suche ist langsam.");
  const wahl = fenster.getByRole("checkbox", { name: de["melden.entwicklung"] });
  await expect(wahl).not.toBeChecked();
  await wahl.check();
  const text = await fenster.locator(".meldefenster-text").innerText();
  expect(text).toContain("Die Suche ist langsam.");
  await bild(page, "663-meldefenster");
  await fenster.getByRole("button", { name: de["melden.absenden"] }).click();

  const gescheitert = page.getByRole("dialog", { name: de["melden.entwicklung.gescheitert"] });
  await expect(gescheitert.locator(".meldefenster-text")).toHaveText(text);
  await expect(gescheitert.getByRole("link", { name: de["melden.entwicklung.mail"] })).toHaveAttribute("href", /^mailto:info@turned\.ch\?/);
  await bild(page, "663-gescheitert");
  await gescheitert.getByRole("button", { name: de["melden.entwicklung.nochmal"] }).click();
  await expect(gescheitert).toBeHidden();
  expect(gesendet.map((g) => g.text)).toEqual([text, text]);
});

test("Suche der Seitenleiste findet eine eigene Notiz im Text und öffnet sie (Ticket 187)", async ({ person: { page } }) => {
  const kopf = { origin: process.env.TURNED_BROWSER_URL ?? "" };
  const { id } = (await (await page.request.post("/api/notizen", { headers: kopf, data: {} })).json()) as { id: string };
  const inhalt = [{ id: "a", type: "paragraph", props: {}, content: [{ type: "text", text: "Die Henle-Schleife konzentriert den Harn", styles: {} }], children: [] }];
  expect((await page.request.patch(`/api/notizen/${id}`, { headers: kopf, data: { titel: "Niere", inhalt } })).ok()).toBe(true);
  await page.reload();

  const nav = await leisteOeffnen(page);
  await nav.getByRole("searchbox", { name: de["leiste.suche"] }).fill("henle");
  const treffer = nav.getByRole("list", { name: de["leiste.suche.treffer"] }).getByRole("button", { name: /Niere/ });
  // Ticket 320: rechts nur das Symbol der Art, das Wort steht in title und aria-label.
  await expect(treffer).not.toContainText(de["leiste.suche.art.notizen"]);
  await expect(treffer.getByRole("img", { name: de["leiste.suche.art.notizen"] })).toHaveAttribute("title", de["leiste.suche.art.notizen"]);
  await treffer.click();

  await expect(page.getByRole("textbox", { name: de["notiz.titel"] })).toHaveValue("Niere");
});

test("Verlauf im Reiter Ordner: aufgeklappt zeigt er die Session, ein Klick öffnet sie (Ticket 187)", async ({ person: { page } }) => {
  await sessionMitAntwort(page, "Die Nachlast ist der Widerstand, gegen den der Ventrikel auswirft.");
  await expect(page.getByText("Die Nachlast ist der Widerstand")).toBeVisible();
  await page.reload();

  const nav = await leisteOeffnen(page);
  const verlauf = nav.getByRole("region", { name: de["leiste.verlauf"] });
  const kopf = verlauf.getByRole("button", { name: new RegExp(`^${de["leiste.verlauf"]}`) });
  await expect(kopf).toHaveAttribute("aria-expanded", "false");
  await kopf.click();
  await expect(verlauf.getByRole("listitem")).toHaveCount(1);
  await verlauf.getByRole("listitem").getByRole("button").click();

  await expect(page.getByText("Die Nachlast ist der Widerstand")).toBeVisible();
});

test("Suche im Vollbild und zurück: dieselben Treffer, ein Klick öffnet wie in der Leiste (Ticket 200)", async ({ person: { page } }) => {
  const kopf = { origin: process.env.TURNED_BROWSER_URL ?? "" };
  const { id } = (await (await page.request.post("/api/notizen", { headers: kopf, data: {} })).json()) as { id: string };
  const inhalt = [{ id: "a", type: "paragraph", props: {}, content: [{ type: "text", text: "Die Henle-Schleife konzentriert den Harn", styles: {} }], children: [] }];
  expect((await page.request.patch(`/api/notizen/${id}`, { headers: kopf, data: { titel: "Niere", inhalt } })).ok()).toBe(true);
  await page.reload();

  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: de["leiste.suche.gross"] }).click();
  await expect(nav.getByRole("tab", { name: de["leiste.reiter.ordner"] })).toBeHidden();
  await nav.getByRole("button", { name: de["leiste.suche.klein"] }).click();
  await expect(nav.getByRole("tab", { name: de["leiste.reiter.ordner"] })).toBeVisible();

  await nav.getByRole("button", { name: de["leiste.suche.gross"] }).click();
  await nav.getByRole("searchbox", { name: de["leiste.suche"] }).fill("henle");
  const treffer = nav.getByRole("list", { name: de["leiste.suche.treffer"] }).getByRole("button", { name: /Niere/ });
  // Ticket 320: Der Chip "Notizen" zählt die Notiz, "Skizzen" hat nichts und lässt sich nicht wählen.
  await kategorieWaehlen(nav, de["leiste.inhalte.notizen"]);
  await expect(kategorieChip(nav, de["leiste.inhalte.notizen"])).toHaveText(`${de["leiste.inhalte.notizen"]}1`);
  await expect(kategorieChip(nav, de["leiste.inhalte.skizzen"])).toBeDisabled();
  // Ticket 320: rechts nur das Symbol der Art, das Wort steht in title und aria-label.
  await expect(treffer).not.toContainText(de["leiste.suche.art.notizen"]);
  await expect(treffer.getByRole("img", { name: de["leiste.suche.art.notizen"] })).toHaveAttribute("title", de["leiste.suche.art.notizen"]);
  await treffer.click();
  await expect(page.getByRole("textbox", { name: de["notiz.titel"] })).toHaveValue("Niere");
});

// Ticket 397: Jede Art unter "Inhalte" zeigt die Zahl ihrer Einträge, nicht nur "Notizen" und "Skizzen".
test("Jede Art im Reiter Inhalte zeigt ihre Zahl (Ticket 397)", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Pharmakologie");
  const nav = await leisteOeffnen(page);
  await nav.getByRole("tab", { name: de["leiste.reiter.inhalte"] }).click();
  const zeile = (art: "karten" | "mitschriften" | "diagramme" | "quellen" | "lernziele" | "sessions" | "notizen" | "skizzen" | "todos") => nav.locator(".zeile").filter({ has: page.getByRole("button", { name: new RegExp(`^${de[`leiste.inhalte.${art}`]}( \\d+)?$`) }) });
  for (const art of ["karten", "mitschriften", "diagramme", "quellen", "lernziele", "sessions", "notizen", "skizzen", "todos"] as const) {
    await expect(zeile(art).locator(".anzahl")).toHaveText(/^\d+$/);
  }
  await expect(zeile("todos").locator(".anzahl")).toHaveText("0");

  // Nach dem Anlegen eines Todos zeigt die neu geöffnete Leiste 1, ohne die Seite neu zu laden.
  await zeile("todos").hover();
  await zeile("todos").getByRole("button", { name: de["todo.neu"] }).click();
  await page.getByRole("textbox", { name: de["todo.titel"] }).fill("Pharmakologie wiederholen");
  await page.getByRole("button", { name: de["todo.speichern"] }).click();
  await expect(page.getByRole("list", { name: de["leiste.inhalte.todos"] }).getByText("Pharmakologie wiederholen")).toBeVisible();
  const nav2 = await leisteOeffnen(page);
  await nav2.getByRole("tab", { name: de["leiste.reiter.inhalte"] }).click();
  await expect(nav2.locator(".zeile").filter({ has: page.getByRole("button", { name: new RegExp(`^${de["leiste.inhalte.todos"]}( \\d+)?$`) }) }).locator(".anzahl")).toHaveText("1");
});
