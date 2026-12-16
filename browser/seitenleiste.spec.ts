import { de, expect, sessionMitAntwort, leisteOeffnen, test, themaVorbereiten } from "./fixtures";

test("Reiter Ordner und Inhalte wechseln, + nur bei Ordner", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Pharmakologie");
  const nav = await leisteOeffnen(page);
  const sessions = nav.getByRole("tab", { name: de["leiste.reiter.ordner"] });
  const inhalte = nav.getByRole("tab", { name: de["leiste.reiter.inhalte"] });
  const plus = nav.getByRole("button", { name: de["leiste.neu"], exact: true });

  await expect(sessions).toHaveAttribute("aria-selected", "true");
  await expect(nav.getByRole("button", { name: "Pharmakologie" })).toBeVisible();
  await expect(plus).toBeVisible();

  await inhalte.click();
  await expect(inhalte).toHaveAttribute("aria-selected", "true");
  await expect(sessions).toHaveAttribute("aria-selected", "false");
  for (const gruppe of ["artefakte", "prozess", "selbst_erstellt"] as const) {
    await expect(nav.getByText(de[`leiste.inhalte.${gruppe}`], { exact: true })).toBeVisible();
  }
  await expect(nav.getByText(de["leiste.inhalte.karten"], { exact: true })).toBeVisible();
  await expect(nav.getByRole("button", { name: "Pharmakologie" })).toBeHidden();
  await expect(plus).toBeHidden();

  await sessions.click();
  await expect(nav.getByRole("button", { name: "Pharmakologie" })).toBeVisible();
  await expect(plus).toBeVisible();
});

test("+ der Seitenleiste öffnet Neues Thema", async ({ person: { page } }) => {
  const nav = await leisteOeffnen(page);
  await expect(nav.getByText(de["leiste.keine_themen"])).toBeVisible();
  await nav.getByRole("button", { name: de["leiste.neu"], exact: true }).click();
  await nav.getByRole("button", { name: new RegExp(`${de["leiste.neu.thema"]}$`) }).click();
  await expect(nav).toBeHidden();
  await expect(page.getByRole("dialog", { name: de["neues_thema.titel"] })).toBeVisible();
});

test("Zweite Person sieht die Themen der ersten nicht", async ({ person: { page }, zweitePerson }) => {
  await themaVorbereiten(page, "Geheimes Thema");
  await expect((await leisteOeffnen(page)).getByRole("button", { name: "Geheimes Thema" })).toBeVisible();

  const andere = await zweitePerson();
  const nav = await leisteOeffnen(andere.page);
  await expect(nav.getByText(de["leiste.keine_themen"])).toBeVisible();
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

test("Suche der Seitenleiste findet eine eigene Notiz im Text und öffnet sie (Ticket 187)", async ({ person: { page } }) => {
  const kopf = { origin: process.env.TURNED_BROWSER_URL ?? "" };
  const { id } = (await (await page.request.post("/api/notizen", { headers: kopf, data: {} })).json()) as { id: string };
  const inhalt = [{ id: "a", type: "paragraph", props: {}, content: [{ type: "text", text: "Die Henle-Schleife konzentriert den Harn", styles: {} }], children: [] }];
  expect((await page.request.patch(`/api/notizen/${id}`, { headers: kopf, data: { titel: "Niere", inhalt } })).ok()).toBe(true);
  await page.reload();

  const nav = await leisteOeffnen(page);
  await nav.getByRole("searchbox", { name: de["leiste.suche"] }).fill("henle");
  const treffer = nav.getByRole("list", { name: de["leiste.suche.treffer"] }).getByRole("button", { name: /Niere/ });
  await expect(treffer).toContainText(de["leiste.suche.art.notizen"]);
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
  await expect(treffer).toContainText(de["leiste.suche.art.notizen"]);
  await treffer.click();
  await expect(page.getByRole("textbox", { name: de["notiz.titel"] })).toHaveValue("Niere");
});
