import type { Page } from "@playwright/test";
import { lernzielListeSchema, notizSchema } from "../src/shared/schemas";
import { pdfBauen } from "../test/pdf";
import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 100: Links zwischen eigenen Notizen. Die Person tippt "[[", wählt eine eigene Notiz, und der Link steht im
// Text. Ein Klick öffnet das Ziel. Regel "Links" in 02-datenmodell.md: Links setzt nur die Person (ADR 0003).

const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };

async function notizAnlegen(page: Page, titel: string, inhalt?: unknown[]) {
  const notiz = notizSchema.parse(await (await page.request.post("/api/notizen", { headers: ursprung, data: {} })).json());
  expect((await page.request.patch(`/api/notizen/${notiz.id}`, { headers: ursprung, data: { titel, inhalt } })).ok()).toBe(true);
  return notiz.id;
}

/** Öffnet die Notiz über Inhalte, Notizen in der Seitenleiste und gibt die Schreibfläche zurück. */
async function notizZeigen(page: Page, titel: string) {
  const nav = await leisteOeffnen(page);
  await nav.getByRole("tab", { name: de["leiste.reiter.inhalte"] }).click();
  await nav.getByRole("button", { name: new RegExp(`^${de["leiste.inhalte.notizen"]}`) }).click();
  await page.getByRole("main").getByRole("list", { name: de["leiste.inhalte.notizen"] }).getByRole("button", { name: new RegExp(`^${titel}`) }).click();
  await expect(page.getByRole("textbox", { name: de["notiz.titel"] })).toHaveValue(titel);
  return page.locator(".notiz-text [contenteditable='true']");
}

/** Wartet, bis eine Anfrage zum Speichern der Notiz mit `text` beantwortet ist. Vor dem Tippen aufrufen. */
function gespeichert(page: Page, text: string) {
  return page.waitForResponse(
    (r) => r.request().method() === "PATCH" && r.url().includes("/api/notizen/") && (r.request().postData() ?? "").includes(text),
  );
}

test('"[[" zeigt die eigenen Notizen, Tippen filtert, die Wahl setzt einen Link, der Klick öffnet das Ziel', async ({ person: { page } }) => {
  const zielId = await notizAnlegen(page, "Herzzyklus", []);
  await notizAnlegen(page, "Niere", []);
  await notizAnlegen(page, "Lernplan", []);
  await page.reload();
  const text = await notizZeigen(page, "Lernplan");

  await text.click();
  await page.keyboard.type("Siehe [[");
  const menue = page.locator(".bn-suggestion-menu");
  await expect(menue.getByRole("option")).toHaveText(["Herzzyklus", "Niere", "Lernplan"]);
  await page.keyboard.type("her");
  await expect(menue.getByRole("option")).toHaveText(["Herzzyklus"]);
  const linkGespeichert = gespeichert(page, zielId);
  await page.keyboard.press("Enter");
  await linkGespeichert;

  const link = page.locator(".notiz-text").getByRole("link", { name: "Herzzyklus" });
  await expect(link).toBeVisible();
  await expect(page.locator(".notiz-text")).toContainText("Siehe Herzzyklus");
  await page.reload();
  await notizZeigen(page, "Lernplan");
  await page.locator(".notiz-text").getByRole("link", { name: "Herzzyklus" }).click();
  await expect(page.getByRole("textbox", { name: de["notiz.titel"] })).toHaveValue("Herzzyklus");
});

function absatz(id: string, text: string) {
  return { id, type: "paragraph", props: {}, content: [{ type: "text", text, styles: {} }], children: [] };
}

function ueberschrift(id: string, text: string, ebene = 2) {
  return { id, type: "heading", props: { level: ebene }, content: [{ type: "text", text, styles: {} }], children: [] };
}

test('"[[Titel#" zeigt die Überschriften der Notiz, der Link darauf öffnet die Notiz an dieser Stelle', async ({ person: { page } }) => {
  const fuell = Array.from({ length: 60 }, (_, i) => absatz(`f${String(i)}`, `Zeile ${String(i)}`));
  await notizAnlegen(page, "Herzzyklus", [ueberschrift("h1", "Diastole"), ...fuell, ueberschrift("h2", "Systole"), absatz("s", "Kammer zieht sich zusammen")]);
  await notizAnlegen(page, "Lernplan", []);
  await page.reload();
  const text = await notizZeigen(page, "Lernplan");

  await text.click();
  await page.keyboard.type("[[Herzzyklus#");
  const menue = page.locator(".bn-suggestion-menu");
  await expect(menue.getByRole("option")).toHaveText(["Diastole", "Systole"]);
  await page.keyboard.type("sys");
  await expect(menue.getByRole("option")).toHaveText(["Systole"]);
  const linkGespeichert = gespeichert(page, "h2");
  await page.keyboard.press("Enter");
  await linkGespeichert;

  await page.locator(".notiz-text").getByRole("link", { name: "Herzzyklus > Systole" }).click();
  await expect(page.getByRole("textbox", { name: de["notiz.titel"] })).toHaveValue("Herzzyklus");
  await expect(page.locator(".notiz-text").getByText("Systole", { exact: true })).toBeInViewport();
  await expect(page.locator(".notiz-text").getByText("Diastole", { exact: true })).not.toBeInViewport();
});

test('"Verlinkt von" unter der Notiz nennt die verlinkenden Notizen mit Titel, ein Klick öffnet sie', async ({ person: { page } }) => {
  const zielId = await notizAnlegen(page, "Herzzyklus", [absatz("a", "Systole")]);
  const link = { type: "notizLink", props: { notizId: zielId, ueberschriftId: "" } };
  await notizAnlegen(page, "Lernplan", [{ id: "l", type: "paragraph", props: {}, content: [link], children: [] }]);
  await notizAnlegen(page, "Ohne Link", []);
  await page.reload();
  await notizZeigen(page, "Herzzyklus");

  const verlinkt = page.getByRole("region", { name: de["notiz.verlinkt_von"] });
  await expect(verlinkt.getByRole("button")).toHaveText(["Lernplan"]);
  await verlinkt.getByRole("button", { name: "Lernplan" }).click();
  await expect(page.getByRole("textbox", { name: de["notiz.titel"] })).toHaveValue("Lernplan");
  await expect(page.getByRole("region", { name: de["notiz.verlinkt_von"] })).toContainText(de["notiz.verlinkt_von.leer"]);
});

// Ticket 101: Dieselbe Liste nach "[[" bietet Lernziele, Mitschriften, Seiten eines PDFs und Markierungen an, nach Art
// in Gruppen. "[[Datei.pdf#" zeigt die Seiten und Markierungen des PDFs.

const SKRIPT = pdfBauen([{ zeilen: ["Herz"] }, { zeilen: ["Niere"] }, { zeilen: ["Lunge"] }]);

async function pdfHochladen(page: Page, themaId: string) {
  const upload = await page.request.post(`/api/themen/${themaId}/dokumente`, {
    headers: ursprung,
    multipart: { datei: { name: "skript.pdf", mimeType: "application/pdf", buffer: Buffer.from(SKRIPT) }, nichtVertraulich: "true" },
  });
  const { id } = (await upload.json()) as { id: string };
  await expect
    .poll(async () => ((await (await page.request.get(`/api/dokumente/${id}`)).json()) as { dokument: { status: string } }).dokument.status, {
      timeout: 15_000,
    })
    .toBe("bereit");
  return id;
}

test('"[[" bietet Lernziele und PDFs nach Art an, "[[Datei.pdf#" Seiten und Markierungen; der Link öffnet das PDF an der Seite mit "Verlinkt von"', async ({ person: { page } }) => {
  const thema = (await (await page.request.post("/api/themen", { headers: ursprung, data: { name: "Kardiologie" } })).json()) as { id: string };
  lernzielListeSchema.parse(
    await (
      await page.request.post(`/api/themen/${thema.id}/lernziele`, {
        headers: ursprung,
        data: { lernziele: [{ wortlaut: "den Herzzyklus beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] }] },
      })
    ).json(),
  );
  const dokumentId = await pdfHochladen(page, thema.id);
  await page.request.post(`/api/dokumente/${dokumentId}/markierungen`, {
    headers: ursprung,
    data: { seite: 2, rechtecke: [{ left: 72, top: 90, width: 40, height: 12 }], text: "Niere", notiz: "", farbe: "gruen" },
  });
  await notizAnlegen(page, "Lernplan", []);
  await page.reload();
  const text = await notizZeigen(page, "Lernplan");

  await text.click();
  await page.keyboard.type("[[");
  const menue = page.locator(".bn-suggestion-menu");
  await expect(menue.locator(".bn-suggestion-menu-label")).toHaveText([de["link.gruppe.notizen"], de["link.gruppe.lernziele"], de["link.gruppe.dokumente"]]);
  await expect(menue.getByRole("option")).toHaveText(["Lernplan", /^den Herzzyklus beschreiben/, "skript.pdf"]);

  await menue.getByRole("option", { name: "skript.pdf" }).click();
  await expect(menue.locator(".bn-suggestion-menu-label")).toHaveText([de["link.gruppe.seiten"], de["link.gruppe.markierungen"]]);
  await expect(menue.getByRole("option")).toHaveText(["Seite 1", "Seite 2", "Seite 3", /^Niere/]);
  await page.keyboard.type("3");
  await expect(menue.getByRole("option")).toHaveText(["Seite 3"]);
  const linkGespeichert = gespeichert(page, dokumentId);
  await page.keyboard.press("Enter");
  await linkGespeichert;

  await page.locator(".notiz-text").getByRole("link", { name: "skript.pdf, S. 3" }).click();
  await expect(page.getByRole("heading", { name: "skript.pdf" })).toBeVisible();
  await expect(page.locator(".viewer")).toContainText("S. 3 / 3");
  const verlinkt = page.getByRole("region", { name: de["notiz.verlinkt_von"] });
  await expect(verlinkt.getByRole("button")).toHaveText(["Lernplan"]);
  await verlinkt.getByRole("button", { name: "Lernplan" }).click();
  await expect(page.getByRole("textbox", { name: de["notiz.titel"] })).toHaveValue("Lernplan");
});

test('Ein Link auf ein Lernziel öffnet die Seite seines Themas, das Lernziel zeigt "Verlinkt von"', async ({ person: { page } }) => {
  const thema = (await (await page.request.post("/api/themen", { headers: ursprung, data: { name: "Kardiologie" } })).json()) as { id: string };
  const [lernziel] = lernzielListeSchema.parse(
    await (
      await page.request.post(`/api/themen/${thema.id}/lernziele`, {
        headers: ursprung,
        data: { lernziele: [{ wortlaut: "den Herzzyklus beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] }] },
      })
    ).json(),
  );
  const link = { type: "zielLink", props: { art: "lernziel", zielId: lernziel?.id, seite: 0 } };
  await notizAnlegen(page, "Lernplan", [{ id: "l", type: "paragraph", props: {}, content: [link], children: [] }]);
  await page.reload();
  await notizZeigen(page, "Lernplan");

  await page.locator(".notiz-text").getByRole("link", { name: "den Herzzyklus beschreiben" }).click();
  const zeile = page.locator(".lernziel-reihe.gezeigt");
  await expect(zeile).toContainText("den Herzzyklus beschreiben");
  await zeile.getByRole("region", { name: de["notiz.verlinkt_von"] }).getByRole("button", { name: "Lernplan" }).click();
  await expect(page.getByRole("textbox", { name: de["notiz.titel"] })).toHaveValue("Lernplan");
});
