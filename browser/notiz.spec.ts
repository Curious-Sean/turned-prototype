import type { Locator, Page } from "@playwright/test";
import { dokumentHochgeladenSchema, dokumentSchema, notizSchema } from "../src/shared/schemas";
import { pdfBauen } from "../test/pdf";
import { uebersetzen } from "../src/shared/woerterbuch";
import { en } from "../src/shared/woerterbuch/en";
import { de, expect, kategorieWaehlen, leisteOeffnen, test } from "./fixtures";

// Ticket 96: Eigene Notiz anlegen, schreiben, wiederfinden. Die Person legt sie in der Seitenleiste an, schreibt Titel
// und Text ohne Knopf zum Speichern und findet sie nach neuem Laden mit dem Filter "Nicht zugeordnet" der Suche (Ticket 207)
// und unter Inhalte, Notizen.

const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };

async function inhalteZeigen(page: Page) {
  const nav = await leisteOeffnen(page);
  await nav.getByRole("tab", { name: de["leiste.reiter.inhalte"] }).click();
  return nav;
}

/** Wartet, bis eine Anfrage zum Speichern der Notiz mit `text` beantwortet ist. Vor dem Tippen aufrufen. */
function gespeichert(page: Page, text: string) {
  return page.waitForResponse(
    (r) => r.request().method() === "PATCH" && r.url().includes("/api/notizen/") && (r.request().postData() ?? "").includes(text),
  );
}

test("Neue Notiz anlegen, Titel und Text schreiben, nach neuem Laden wiederfinden", async ({ person: { page } }) => {
  const nav = await inhalteZeigen(page);
  await nav.getByRole("button", { name: de["leiste.inhalte.neue_notiz"], exact: true }).click();
  await expect(nav).toBeHidden();

  const titel = page.getByRole("textbox", { name: de["notiz.titel"] });
  await expect(titel).toHaveValue("");
  const titelGespeichert = gespeichert(page, "Herzzyklus");
  await titel.fill("Herzzyklus");
  await titelGespeichert;
  const textGespeichert = gespeichert(page, "Systole vor Diastole");
  await page.locator(".notiz-text [contenteditable='true']").click();
  await page.keyboard.type("Systole vor Diastole");
  await textGespeichert;

  await page.reload();
  const nachher = await leisteOeffnen(page);
  const gross = nachher.getByRole("button", { name: de["leiste.suche.gross"] });
  const klein = nachher.getByRole("button", { name: de["leiste.suche.klein"] });
  await gross.click();
  await kategorieWaehlen(nachher, de["leiste.nicht_zugeordnet"]);
  const nichtZugeordnet = nachher.getByRole("region", { name: de["leiste.nicht_zugeordnet"] });
  await expect(nichtZugeordnet.getByRole("button", { name: "Herzzyklus" })).toBeVisible();
  await klein.click();
  await nachher.getByRole("tab", { name: de["leiste.reiter.inhalte"] }).click();
  await nachher.getByRole("button", { name: new RegExp(`^${de["leiste.inhalte.notizen"]}`) }).click();
  const notizen = page.getByRole("main").getByRole("list", { name: de["leiste.inhalte.notizen"] });
  await notizen.getByRole("button", { name: "Herzzyklus" }).click();

  await expect(page.getByRole("textbox", { name: de["notiz.titel"] })).toHaveValue("Herzzyklus");
  await expect(page.locator(".notiz-text")).toContainText("Systole vor Diastole");
});

// Ticket 153: Verlässt die Person eine Notiz ohne Titel, heisst sie "Unbenannt", die nächste "Unbenannt 1".
test("Notizen ohne Titel heissen nach dem Verlassen Unbenannt und Unbenannt 1", async ({ person: { page } }) => {
  for (const text of ["Erste ohne Titel", "Zweite ohne Titel"]) {
    const nav = await inhalteZeigen(page);
    await nav.getByRole("button", { name: de["leiste.inhalte.neue_notiz"], exact: true }).click();
    const textGespeichert = gespeichert(page, text);
    await page.locator(".notiz-text [contenteditable='true']").click();
    await page.keyboard.type(text);
    await textGespeichert;
    const geschlossen = gespeichert(page, '"schliessen":true');
    await (await inhalteZeigen(page)).getByRole("button", { name: new RegExp(`^${de["leiste.inhalte.notizen"]}`) }).click();
    await geschlossen;
  }

  await page.reload();
  const nav = await leisteOeffnen(page);
  const gross = nav.getByRole("button", { name: de["leiste.suche.gross"] });
  const klein = nav.getByRole("button", { name: de["leiste.suche.klein"] });
  await gross.click();
  await kategorieWaehlen(nav, de["leiste.nicht_zugeordnet"]);
  const nichtZugeordnet = nav.getByRole("region", { name: de["leiste.nicht_zugeordnet"] });
  await expect(nichtZugeordnet.getByRole("button", { name: "Unbenannt", exact: true })).toBeVisible();
  await expect(nichtZugeordnet.getByRole("button", { name: "Unbenannt 1", exact: true })).toBeVisible();
  await klein.click();
  await nav.getByRole("tab", { name: de["leiste.reiter.inhalte"] }).click();
  await nav.getByRole("button", { name: new RegExp(`^${de["leiste.inhalte.notizen"]}`) }).click();
  const notizen = page.getByRole("main").getByRole("list", { name: de["leiste.inhalte.notizen"] });
  await expect(notizen.getByRole("listitem")).toHaveCount(2);
  await notizen.getByRole("button", { name: /^Unbenannt 1/ }).click();
  await expect(page.getByRole("textbox", { name: de["notiz.titel"] })).toHaveValue("Unbenannt 1");
  await expect(page.locator(".notiz-text")).toContainText("Zweite ohne Titel");
});

test("Inhalte, Notizen zeigt nur eigene Notizen, keine Notizen an Markierungen im PDF", async ({ person: { page } }) => {
  // Ein PDF unter "Nicht zugeordnet" mit einer Markierung samt Notiz, daneben eine eigene Notiz ohne Titel.
  const hochgeladen = await page.request.post("/api/dokumente", {
    headers: ursprung,
    multipart: {
      datei: { name: "skript.pdf", mimeType: "application/pdf", buffer: Buffer.from(pdfBauen([{ zeilen: ["Herz"] }])) },
      nichtVertraulich: "true",
    },
  });
  const { id: dokumentId } = dokumentHochgeladenSchema.parse(await hochgeladen.json());
  await expect
    .poll(
      async () => dokumentSchema.parse(((await (await page.request.get(`/api/dokumente/${dokumentId}`)).json()) as { dokument: unknown }).dokument).status,
      { timeout: 30_000 },
    )
    .toBe("bereit");
  const markiert = await page.request.post(`/api/dokumente/${dokumentId}/markierungen`, {
    headers: ursprung,
    data: { seite: 1, rechtecke: [{ left: 10, top: 10, width: 50, height: 12 }], text: "Herz", notiz: "Kommentar im PDF", farbe: "gruen" },
  });
  expect(markiert.status()).toBe(201);
  notizSchema.parse(await (await page.request.post("/api/notizen", { headers: ursprung, data: {} })).json());

  const nav = await inhalteZeigen(page);
  const eintrag = nav.getByRole("button", { name: new RegExp(`^${de["leiste.inhalte.notizen"]}`) });
  await expect(eintrag).toContainText("1");
  await eintrag.click();

  const notizen = page.getByRole("main").getByRole("list", { name: de["leiste.inhalte.notizen"] });
  await expect(notizen.getByRole("listitem")).toHaveCount(1);
  await expect(notizen.getByRole("button", { name: "Unbenannt" })).toBeVisible();
  await expect(notizen).not.toContainText("Kommentar im PDF");
  await expect(notizen).not.toContainText("skript.pdf");
});

// Ticket 97: Der Editor kann alles aus der Zeile "Eigene Notiz" in 04-oberflaeche.md, Menüs und Texte kommen aus dem
// Wörterbuch von turned, und alle Formate überstehen neues Laden.

const ueberschrift = (ebene: number) => uebersetzen("de", "notiz.menue.ueberschrift", { ebene: String(ebene) });
const toggleUeberschrift = (ebene: number) => uebersetzen("de", "notiz.menue.toggle_ueberschrift", { ebene: String(ebene) });

/** Legt über die API eine Notiz mit `titel` an und öffnet sie über Inhalte, Notizen. Gibt die Textfläche zurück. */
async function notizOeffnen(page: Page, titel: string, inhalt: unknown[] = []) {
  const notiz = notizSchema.parse(await (await page.request.post("/api/notizen", { headers: ursprung, data: {} })).json());
  const geaendert = await page.request.patch(`/api/notizen/${notiz.id}`, { headers: ursprung, data: { titel, inhalt } });
  expect(geaendert.ok()).toBe(true);
  await page.reload();
  const nav = await inhalteZeigen(page);
  await nav.getByRole("button", { name: new RegExp(`^${de["leiste.inhalte.notizen"]}`) }).click();
  await page.getByRole("main").getByRole("list", { name: de["leiste.inhalte.notizen"] }).getByRole("button", { name: titel }).click();
  await expect(page.getByRole("textbox", { name: de["notiz.titel"] })).toHaveValue(titel);
  return page.locator(".notiz-text [contenteditable='true']");
}

/** Wählt im Menü "/" den Eintrag `titel`. Der Cursor steht in einem leeren Absatz. */
async function einfuegen(page: Page, titel: string) {
  await page.keyboard.type("/");
  const menue = page.getByRole("listbox");
  await menue.getByRole("option").filter({ has: page.getByText(titel, { exact: true }) }).click();
  await expect(menue).toBeHidden();
}

test("Menü / bietet nur die Blöcke von turned, mit Namen aus dem Wörterbuch, deutsch und englisch zu finden", async ({
  person: { page },
}) => {
  const text = await notizOeffnen(page, "Menü");
  await text.click();
  await page.keyboard.type("/");
  const menue = page.getByRole("listbox");
  await expect(menue.locator(".bn-mt-suggestion-menu-item-title")).toHaveText([
    de["notiz.menue.text"],
    ...[1, 2, 3, 4, 5, 6].map(ueberschrift),
    de["notiz.menue.aufzaehlung"],
    de["notiz.menue.nummeriert"],
    de["notiz.menue.checkliste"],
    de["notiz.menue.toggle_liste"],
    ...[1, 2, 3].map(toggleUeberschrift),
    de["notiz.menue.tabelle"],
    de["notiz.menue.bild"],
    de["notiz.menue.skizze"],
    de["notiz.menue.einbetten"],
    de["notiz.menue.trennlinie"],
    de["notiz.menue.emoji"],
  ]);

  // Englischer Name findet den deutschen Eintrag.
  await page.keyboard.type(en["notiz.menue.tabelle"]);
  await expect(menue.locator(".bn-mt-suggestion-menu-item-title")).toHaveText([de["notiz.menue.tabelle"]]);
});

test("Formatleiste und Seitenmenü bieten nur Formate von turned, Farben nur aus der Palette von Obsidian", async ({ person: { page } }) => {
  const text = await notizOeffnen(page, "Leiste", [
    { id: "a", type: "paragraph", props: {}, content: [{ type: "text", text: "Markier mich", styles: {} }], children: [] },
  ]);
  await text.getByText("Markier mich").dblclick();
  const leiste = page.getByRole("toolbar");
  for (const name of [
    de["notiz.format.fett"],
    de["notiz.format.kursiv"],
    de["notiz.format.unterstrichen"],
    de["notiz.format.durchgestrichen"],
  ]) {
    await expect(leiste.getByRole("button", { name, exact: true })).toBeVisible();
  }
  for (const farbe of ["rot", "orange", "gelb", "gruen", "blau", "lila"] as const) {
    await expect(leiste.getByRole("button", { name: hervorheben(farbe), exact: true })).toBeVisible();
    await expect(leiste.getByRole("button", { name: textfarbe(farbe), exact: true })).toBeVisible();
  }
  // Dazu die Wahl der Blockart. Ausrichtung, Einrücken, Link und Blockfarbe bietet turned nicht an.
  await expect(leiste.getByRole("button", { name: de["notiz.menue.text"], exact: true })).toBeVisible();
  await expect(leiste.getByRole("button")).toHaveCount(1 + 4 + 6 + 6);

  await text.getByText("Markier mich").hover();
  await page.locator(".bn-side-menu [draggable='true']").click();
  const blockmenue = page.getByRole("menu");
  await expect(blockmenue.getByRole("menuitem")).toHaveText([de["notiz.block_loeschen"]]);
});

type Farbe = "rot" | "orange" | "gelb" | "gruen" | "blau" | "lila";
function hervorheben(farbe: Farbe) {
  return uebersetzen("de", "notiz.hervorheben", { farbe: de[`notiz.farbe.${farbe}`] });
}
function textfarbe(farbe: Farbe) {
  return uebersetzen("de", "notiz.textfarbe", { farbe: de[`notiz.farbe.${farbe}`] });
}

/** Wählt in `text` genau das Wort `wort` aus, wie ein Doppelklick, aber ohne Abhängigkeit von Wortgrenzen im Browser. */
async function wortWaehlen(text: Locator, wort: string) {
  await text.evaluate((wurzel, w) => {
    const gaenger = document.createTreeWalker(wurzel, NodeFilter.SHOW_TEXT);
    for (let knoten = gaenger.nextNode(); knoten; knoten = gaenger.nextNode()) {
      const anfang = (knoten.textContent ?? "").indexOf(w);
      if (anfang < 0) continue;
      const bereich = document.createRange();
      bereich.setStart(knoten, anfang);
      bereich.setEnd(knoten, anfang + w.length);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(bereich);
      return;
    }
  }, wort);
}

test("Alle Formate überstehen neues Laden", async ({ person: { page } }) => {
  // Rund 90 Eingaben nacheinander, jede wartet auf ihren Zustand. Allein 9 s, neben einem zweiten vollen Lauf 15 bis 21 s,
  // ohne Plätze für Prüfläufe über 30 s (Ticket 163).
  test.setTimeout(60_000);
  const text = await notizOeffnen(page, "Formate");
  await text.click();
  const fertig = gespeichert(page, "Tabellenzelle");

  for (const ebene of [1, 2, 3, 4, 5, 6]) {
    await einfuegen(page, ueberschrift(ebene));
    await page.keyboard.type(`Ebene ${String(ebene)}`);
    await page.keyboard.press("Enter");
  }
  await page.keyboard.type("fett kursiv weg gelb lila");
  for (const [wort, format] of [
    ["fett", de["notiz.format.fett"]],
    ["kursiv", de["notiz.format.kursiv"]],
    ["weg", de["notiz.format.durchgestrichen"]],
    ["gelb", hervorheben("gelb")],
    ["lila", hervorheben("lila")],
  ] as const) {
    await text.locator("[data-content-type='paragraph']", { hasText: "lila" }).evaluate((absatz, w) => {
      // Wählt genau das Wort aus, wie ein Doppelklick, aber ohne Abhängigkeit von Wortgrenzen im Browser.
      const gaenger = document.createTreeWalker(absatz, NodeFilter.SHOW_TEXT);
      for (let knoten = gaenger.nextNode(); knoten; knoten = gaenger.nextNode()) {
        const anfang = (knoten.textContent ?? "").indexOf(w);
        if (anfang < 0) continue;
        const bereich = document.createRange();
        bereich.setStart(knoten, anfang);
        bereich.setEnd(knoten, anfang + w.length);
        window.getSelection()?.removeAllRanges();
        window.getSelection()?.addRange(bereich);
        return;
      }
    }, wort);
    await page.getByRole("toolbar").getByRole("button", { name: format, exact: true }).click();
  }
  await text.getByText("lila").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");

  await einfuegen(page, de["notiz.menue.aufzaehlung"]);
  await page.keyboard.type("Punkt");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await einfuegen(page, de["notiz.menue.nummeriert"]);
  await page.keyboard.type("Erstens");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await einfuegen(page, de["notiz.menue.toggle_liste"]);
  await page.keyboard.type("Klapp mich");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await einfuegen(page, toggleUeberschrift(2));
  await page.keyboard.type("Klappkopf");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await einfuegen(page, de["notiz.menue.tabelle"]);
  await page.keyboard.type("Tabellenzelle");
  await fertig;

  await page.reload();
  const nachher = await notizWiederOeffnen(page, "Formate");
  for (const ebene of [1, 2, 3, 4, 5, 6]) {
    await expect(nachher.getByRole("heading", { level: ebene, name: `Ebene ${String(ebene)}` })).toBeVisible();
  }
  await expect(nachher.locator("strong")).toHaveText("fett");
  await expect(nachher.locator("em")).toHaveText("kursiv");
  await expect(nachher.locator("s")).toHaveText("weg");
  await expect(nachher.locator("[data-style-type='backgroundColor'][data-value='yellow']")).toHaveText("gelb");
  await expect(nachher.locator("[data-style-type='backgroundColor'][data-value='purple']")).toHaveText("lila");
  await expect(nachher.locator("[data-content-type='bulletListItem']")).toHaveText("Punkt");
  await expect(nachher.locator("[data-content-type='numberedListItem']")).toHaveText("Erstens");
  await expect(nachher.locator("[data-content-type='toggleListItem']")).toContainText("Klapp mich");
  await expect(nachher.locator("[data-content-type='heading'][data-level='2']").filter({ hasText: "Klappkopf" })).toHaveAttribute(
    "data-is-toggleable",
    "true",
  );
  await expect(nachher.locator("table td").first()).toHaveText("Tabellenzelle");
});

async function notizWiederOeffnen(page: Page, titel: string) {
  const nav = await inhalteZeigen(page);
  await nav.getByRole("button", { name: new RegExp(`^${de["leiste.inhalte.notizen"]}`) }).click();
  await page.getByRole("main").getByRole("list", { name: de["leiste.inhalte.notizen"] }).getByRole("button", { name: titel }).click();
  return page.locator(".notiz-text [contenteditable='true']");
}

test("Eine Notiz mit Blöcken, die turned nicht mehr anbietet, öffnet mit ihrem Text", async ({ person: { page } }) => {
  const text = await notizOeffnen(page, "Alt", [
    { id: "z", type: "quote", props: {}, content: [{ type: "text", text: "Zitat bleibt", styles: {} }], children: [] },
    { id: "c", type: "codeBlock", props: { language: "text" }, content: [{ type: "text", text: "Code bleibt", styles: {} }], children: [] },
    {
      id: "u",
      type: "paragraph",
      props: { textColor: "red" },
      content: [{ type: "text", text: "Farbe weg", styles: { underline: true, textColor: "red" } }],
      children: [],
    },
  ]);
  await expect(text).toContainText("Zitat bleibt");
  await expect(text).toContainText("Code bleibt");
  await expect(text).toContainText("Farbe weg");
});

// Ticket 112: Unterstreichen, Textfarbe, Trennlinie, Emoji und Bild kommen dazu und überstehen ebenfalls neues Laden.

test("Unterstreichen, Textfarbe, Trennlinie und Emoji überstehen neues Laden", async ({ person: { page } }) => {
  const text = await notizOeffnen(page, "Mehr Formate");
  await text.click();
  await page.keyboard.type("unten rot blau");
  for (const [wort, format] of [
    ["unten", de["notiz.format.unterstrichen"]],
    ["rot", textfarbe("rot")],
    ["blau", textfarbe("blau")],
  ] as const) {
    await wortWaehlen(text, wort);
    await page.getByRole("toolbar").getByRole("button", { name: format, exact: true }).click();
  }
  await text.getByText("blau").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");

  await einfuegen(page, de["notiz.menue.trennlinie"]);
  // Emoji über ":" mit Suchwort, dann über den Eintrag im Menü "/".
  await page.keyboard.type("Puls :herz");
  const auswahl = page.locator(".bn-frimousse-picker [role='row'] [role='gridcell']").first();
  const herz = (await auswahl.textContent()) ?? "";
  expect(herz).not.toBe("");
  await auswahl.click();
  await page.keyboard.press("Enter");
  await einfuegen(page, de["notiz.menue.emoji"]);
  const zweites = page.locator(".bn-frimousse-picker [role='row'] [role='gridcell']").first();
  const emoji = (await zweites.textContent()) ?? "";
  const fertig = gespeichert(page, emoji);
  await zweites.click();
  await fertig;

  await page.reload();
  const nachher = await notizWiederOeffnen(page, "Mehr Formate");
  await expect(nachher.locator("u")).toHaveText("unten");
  await expect(nachher.locator("[data-style-type='textColor'][data-value='red']")).toHaveText("rot");
  await expect(nachher.locator("[data-style-type='textColor'][data-value='blue']")).toHaveText("blau");
  await expect(nachher.locator("[data-content-type='divider']")).toHaveCount(1);
  await expect(nachher).toContainText(`Puls ${herz}`);
  await expect(nachher).toContainText(emoji);
});

/** Kleinstes gültiges PNG: ein Pixel. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

test("Bild per Menü / hochladen und aus der Zwischenablage einfügen, beide überstehen neues Laden", async ({ person: { page } }) => {
  const text = await notizOeffnen(page, "Bilder");
  await text.click();

  await einfuegen(page, de["notiz.menue.bild"]);
  const flaeche = page.locator(".bn-panel");
  await expect(flaeche.getByRole("tab")).toHaveText([de["notiz.bild.hochladen"]]);
  const erstes = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/bilder"));
  await flaeche.locator("input[type='file']").setInputFiles({ name: "herz.png", mimeType: "image/png", buffer: PNG });
  expect((await erstes).status()).toBe(201);
  await expect(text.locator("img")).toHaveCount(1);

  // Einfügen aus der Zwischenablage, wie Strg+V mit einem Bildschirmfoto.
  await text.locator("img").click();
  await page.keyboard.press("ArrowDown");
  const zweites = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/bilder"));
  await text.evaluate((wurzel, base64) => {
    const bytes = Uint8Array.from(atob(base64), (z) => z.charCodeAt(0));
    const daten = new DataTransfer();
    daten.items.add(new File([bytes], "foto.png", { type: "image/png" }));
    wurzel.dispatchEvent(new ClipboardEvent("paste", { clipboardData: daten, bubbles: true, cancelable: true }));
  }, PNG.toString("base64"));
  expect((await zweites).status()).toBe(201);
  await expect(text.locator("img")).toHaveCount(2);
  const fertig = gespeichert(page, "/api/notiz-bilder/");
  await text.click({ position: { x: 5, y: 5 } });
  await page.keyboard.type(" ");
  await fertig;

  await page.reload();
  const nachher = await notizWiederOeffnen(page, "Bilder");
  const bilder = nachher.locator("img");
  await expect(bilder).toHaveCount(2);
  for (const bild of await bilder.all()) {
    await expect(bild).toHaveAttribute("src", /^\/api\/notiz-bilder\/[0-9a-f-]{36}$/);
    await expect.poll(() => bild.evaluate((b: HTMLImageElement) => b.naturalWidth)).toBe(1);
  }
});

// Ticket 113: Ein SVG kommt als PNG in die Notiz. Ein kaputtes SVG ergibt eine Meldung, die sagt, was mit der Datei ist.
test("SVG hochladen erscheint als PNG, ein kaputtes SVG ergibt eine verständliche Meldung", async ({ person: { page } }) => {
  const text = await notizOeffnen(page, "Schema");
  await text.click();

  await einfuegen(page, de["notiz.menue.bild"]);
  const flaeche = page.locator(".bn-panel");
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="#c00"/></svg>';
  const hochgeladen = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/bilder"));
  await flaeche.locator("input[type='file']").setInputFiles({ name: "schema.svg", mimeType: "image/svg+xml", buffer: Buffer.from(svg) });
  expect((await hochgeladen).status()).toBe(201);
  const bild = text.locator("img");
  await expect(bild).toHaveCount(1);
  await expect.poll(() => bild.evaluate((b: HTMLImageElement) => [b.naturalWidth, b.naturalHeight])).toEqual([2000, 1000]);

  await bild.click();
  await page.keyboard.press("ArrowDown");
  await einfuegen(page, de["notiz.menue.bild"]);
  const kaputt = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/bilder"));
  await flaeche.locator("input[type='file']").setInputFiles({
    name: "kaputt.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect'),
  });
  expect((await kaputt).status()).toBe(400);
  await expect(page.getByRole("status")).toHaveText(de["notiz.bild.fehler.svg"]);
});
