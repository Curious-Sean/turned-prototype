import type { Page } from "@playwright/test";
import { mitschriftSchema, sessionSchema, type Gespraech, type Mitschrift, type MitschriftAbschnitt, type NotizBlock, type PlanSchritt } from "../src/shared/schemas";
import { de, expect, imViewerOeffnen, test } from "./fixtures";

// Ticket 28: die Mitschrift im Reiter neben dem Gespräch und "In die Mitschrift" unter Turnys Antwort, siehe
// 03-lernablauf.md, "Mitschrift". Plan und Gespräch kommen abgefangen, das Modell schreibt hier nicht. Ticket 204: Die
// Mitschrift ist eine Notiz im Editor mit den drei festen Abschnitten.

const ANTWORT_ID = "00000000-0000-4000-8000-000000000002";
const NOTIZ_ID = "00000000-0000-4000-8000-000000000020";

/** Die drei festen Abschnitte, nach jedem die Blöcke aus `danach`. */
function inhalt(danach: Partial<Record<MitschriftAbschnitt, NotizBlock[]>> = {}): NotizBlock[] {
  return (["faehigkeiten", "konzepte", "fakten"] as const).flatMap((a) => [
    { id: `abschnitt-${a}`, type: "mitschriftAbschnitt", props: { abschnitt: a }, content: undefined, children: [] },
    ...(danach[a] ?? []),
  ]);
}

function text(id: string, type: string, wort: string, props: Record<string, unknown> = {}): NotizBlock {
  return { id, type, props, content: [{ type: "text", text: wort, styles: {} }], children: [] };
}

function mitschrift(teil: Partial<Mitschrift> = {}): Mitschrift {
  return {
    notizId: NOTIZ_ID,
    fassung: 0,
    inhalt: inhalt(),
    gesperrt: false,
    automatisch: false,
    schreibt: false,
    bloecke: [],
    markdown: "",
    nachrichtIds: [],
    zurueckMoeglich: false,
    zuletztGeaendert: null,
    ...teil,
  };
}

async function sessionMitAntwort(page: Page) {
  await page.route("**/api/sessions/*/plan", async (route) => {
    const gelesen = sessionSchema.parse(
      await (await route.fetch({ method: "GET", url: route.request().url().replace(/\/plan$/, "") })).json(),
    );
    const plan: PlanSchritt[] = [{ nr: 1, name: "ACE-Hemmer", status: "laeuft", voraussetzungen: [], gruppe: null, lernziele: [] }];
    await route.fulfill({ status: 201, json: { ...gelesen, plan } });
  });
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const gespraech: Gespraech = {
      nachrichten: [{ id: ANTWORT_ID, rolle: "turny", text: "ACE-Hemmer senken die Nachlast.", sicherheit: null, zeitpunkt: new Date().toISOString() }],
      offen: { art: "lernzielfrage", text: "Was ändert sich für das Herz?", eigenschaften: [] },
      dokumente: [],
      bewertungen: [],
      grobfragen: [],
      hinweise: [],
    };
    await route.fulfill({ json: gespraech });
  });
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.session"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neue_session.titel"] });
  await dialog.getByRole("textbox", { name: de["neue_session.schwerpunkt"] }).fill("ACE-Hemmer");
  await dialog.getByRole("textbox", { name: de["lernziele.eigenes_platzhalter"] }).fill("ACE-Hemmer");
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] }).click();
  await page.getByRole("dialog", { name: de["ablenkung.titel"] }).getByRole("button", { name: de["ablenkung.trotzdem"] }).click();
  await expect(page.getByText("ACE-Hemmer senken die Nachlast.")).toBeVisible();
}

test("„In die Mitschrift“ schickt Turnys Antwort hinein, der Reiter zeigt sie im Abschnitt", async ({ person: { page } }) => {
  let stand = mitschrift();
  await page.route("**/api/sessions/*/mitschrift", async (route) => {
    await route.fulfill({ json: stand });
  });
  await page.route("**/api/sessions/*/mitschrift/eintraege", async (route) => {
    expect(route.request().postDataJSON()).toEqual({ nachrichtId: ANTWORT_ID, weg: "umformuliert" });
    stand = mitschrift({
      fassung: 1,
      inhalt: inhalt({
        konzepte: [
          text("b1", "heading", "Nachlast", { level: 3 }),
          text("b2", "bulletListItem", "ACE-Hemmer senken die Nachlast (skript.pdf S. 1)"),
        ],
      }),
      bloecke: [{ id: "b1", blockIds: ["b1", "b2"], abschnitt: "konzepte", inhalt: "", angehaengt: false }],
      nachrichtIds: [ANTWORT_ID],
    });
    await route.fulfill({ json: stand });
  });
  await sessionMitAntwort(page);

  await page.getByRole("button", { name: de["mitschrift.hinein"] }).click();
  await page.getByRole("button", { name: de["mitschrift.weg.umformuliert"] }).click();

  await expect(page.getByRole("button", { name: new RegExp(de["mitschrift.drin"]) })).toBeVisible();
  // Ticket 263: Der Viewer öffnet die Mitschrift von selbst.
  const editor = page.locator(".mitschrift-text");
  for (const name of [de["mitschrift.faehigkeiten"], de["mitschrift.konzepte"], de["mitschrift.fakten"]])
    await expect(editor.getByRole("heading", { name, exact: true })).toBeVisible();
  await expect(editor.getByRole("heading", { name: "Nachlast" })).toBeVisible();
  await expect(editor).toContainText("ACE-Hemmer senken die Nachlast (skript.pdf S. 1)");
  // Ticket 257: Herunterladen ist ein Icon, die Wahl darunter nennt PDF und das ZIP mit MD und PNG.
  await page.getByRole("button", { name: de["notiz.herunterladen"], exact: true }).click();
  const wahl = page.getByRole("group", { name: de["notiz.herunterladen"] });
  await expect(wahl.getByRole("button", { name: de["notiz.als_pdf"] })).toBeVisible();
  await expect(wahl.getByRole("link", { name: de["notiz.als_md_png"] })).toHaveAttribute("href", `/api/notizen/${NOTIZ_ID}/obsidian`);
});

test("markierter Text in Turnys Antwort geht wörtlich in die Mitschrift (Ticket 186)", async ({ person: { page } }) => {
  let stand = mitschrift();
  await page.route("**/api/sessions/*/mitschrift", async (route) => {
    await route.fulfill({ json: stand });
  });
  await page.route("**/api/sessions/*/mitschrift/eintraege", async (route) => {
    expect(route.request().postDataJSON()).toEqual({ nachrichtId: ANTWORT_ID, weg: "woertlich", auswahl: "ACE-Hemmer senken die Nachlast." });
    stand = mitschrift({
      fassung: 1,
      inhalt: inhalt({ fakten: [text("b3", "paragraph", "ACE-Hemmer senken die Nachlast.")] }),
      bloecke: [{ id: "b3", blockIds: ["b3"], abschnitt: "fakten", inhalt: "ACE-Hemmer senken die Nachlast.", angehaengt: false }],
    });
    await route.fulfill({ json: stand });
  });
  await sessionMitAntwort(page);

  // Ein Dreifachklick markiert den ganzen Absatz, wie mit der Maus angestrichen.
  await page.getByText("ACE-Hemmer senken die Nachlast.").click({ clickCount: 3 });
  const menue = page.getByRole("toolbar", { name: de["zitat.leiste"] });
  await menue.getByRole("button", { name: de["mitschrift.hinein"] }).click();
  await menue.getByRole("button", { name: de["mitschrift.weg.woertlich"] }).click();

  await expect(menue).toBeHidden();
  await expect(page.locator(".mitschrift-text")).toContainText("ACE-Hemmer senken die Nachlast.");
  // Nur ein Teil der Antwort ist drin, der Knopf für die ganze Antwort bleibt.
  await expect(page.getByRole("button", { name: de["mitschrift.hinein"], exact: true })).toBeVisible();
});

test("die Person sperrt die Mitschrift und schreibt im Editor, nach neuem Laden steht der Text da (Ticket 204)", async ({ person: { page } }) => {
  await sessionMitAntwort(page);
  await imViewerOeffnen(page, de["viewer.mitschrift_eintrag"]);

  await page.getByRole("button", { name: de["mitschrift.sperren"] }).click();
  await expect(page.getByText(de["mitschrift.gesperrt"])).toBeVisible();
  const editor = page.locator(".mitschrift-text");
  await expect(editor.getByRole("heading", { name: de["mitschrift.fakten"], exact: true })).toBeVisible();

  const gespeichert = page.waitForResponse(
    (r) => r.request().method() === "PATCH" && r.url().endsWith("/mitschrift") && (r.request().postData() ?? "").includes("von Hand"),
  );
  await editor.locator(".bn-inline-content").last().click();
  await page.keyboard.type("Nachlast von Hand");
  const antwort = await gespeichert;
  expect(antwort.ok()).toBe(true);

  // Der Server hat den Text in der Fakten der Mitschrift, und der Reiter zeigt ihn nach einem Wechsel wieder.
  const gelesen = mitschriftSchema.parse(await (await page.request.get(antwort.url())).json());
  expect(gelesen.markdown).toContain("## Fakten\n\nNachlast von Hand");
  await page.getByRole("tab", { name: de["schritt.reiter.antwort"] }).click();
  await imViewerOeffnen(page, de["viewer.mitschrift_eintrag"]);
  await expect(page.locator(".mitschrift-text")).toContainText("Nachlast von Hand");
});

test("schreibt Turny gleichzeitig, nennt der Hinweis die nicht gespeicherte Eingabe zum Kopieren (Ticket 211)", async ({ person: { page } }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await sessionMitAntwort(page);
  await imViewerOeffnen(page, de["viewer.mitschrift_eintrag"]);
  const editor = page.locator(".mitschrift-text");
  await expect(editor.getByRole("heading", { name: de["mitschrift.fakten"], exact: true })).toBeVisible();

  // Turny hat inzwischen geschrieben: Der Server lehnt die Fassung ab, auf der die Person schrieb.
  await page.route("**/api/sessions/*/mitschrift", async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    await route.fulfill({ status: 409, json: { code: "mitschrift_geaendert" } });
  });
  await editor.locator(".bn-inline-content").last().click();
  await page.keyboard.type("Nachlast von Hand");

  const hinweis = page.getByRole("status").filter({ hasText: de["mitschrift.veraltet.eingabe"] });
  await expect(hinweis).toContainText("Nachlast von Hand");
  await expect(editor).not.toContainText("Nachlast von Hand");

  // Der Hinweis bleibt, auch wenn die Person weiterschreibt, bis sie ihn schliesst.
  await page.unroute("**/api/sessions/*/mitschrift");
  await editor.locator(".bn-inline-content").last().click();
  await page.keyboard.type("Neu");
  await hinweis.getByRole("button", { name: de["mitschrift.veraltet.kopieren"] }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("Nachlast von Hand");
  await expect(hinweis).toBeVisible();
  await hinweis.getByRole("button", { name: de["mitschrift.veraltet.schliessen"] }).click();
  await expect(hinweis).toBeHidden();
});
