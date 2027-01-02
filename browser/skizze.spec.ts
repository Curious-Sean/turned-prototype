import type { Page } from "@playwright/test";
import { z } from "zod";
import { lernzielListeSchema, sessionSchema, sicherheitSchema, skizzeSchema, themaSchema, type Gespraech, type PlanSchritt, type TurnysZeichnung } from "../src/shared/schemas";
import { pngBauen } from "../test/png";
import { de, expect, test } from "./fixtures";

// Ticket 24: Skizze als Antwort. Turny ist im Browser-Test nicht erreichbar: Plan, Gespräch und Turnys Antwort liefern
// abgefangene Antworten. Skizze, Szene und Bild liefert der echte Server.

const ursprung = () => ({ origin: process.env.TURNED_BROWSER_URL ?? "" });
const FRAGE = "Zeichne, wie der ACE-Hemmer die Nachlast senkt.";
const ANTWORT = "Turny dankt für die Skizze.";
const eingabeSchema = z.object({
  text: z.string(),
  sicherheit: sicherheitSchema.nullable(),
  skizzeId: z.uuid().optional(),
  weitereSkizzen: z.array(z.uuid()).optional(),
  eingefuegt: z.boolean().optional(),
});

async function themaMitLernziel(page: Page) {
  const thema = themaSchema.parse(
    await (await page.request.post("/api/themen", { headers: ursprung(), data: { name: "Herzinsuffizienz" } })).json(),
  );
  lernzielListeSchema.parse(
    await (
      await page.request.post(`/api/themen/${thema.id}/lernziele`, {
        headers: ursprung(),
        data: { lernziele: [{ wortlaut: "die Nachlast erklären", denkstufe: "understand", erkennbarAn: "", grundlagen: [] }] },
      })
    ).json(),
  );
  await page.reload();
}

/**
 * Fängt Plan, Gespräch und Turnys Antwort ab. Das Gespräch zeigt jede bisherige Eingabe als Nachricht der Person, mit
 * ihrer Skizze, wie der Server es täte. Die Eingaben bleiben über ein Neuladen der Seite erhalten.
 */
async function turnyAbfangen(page: Page, eingaben: z.infer<typeof eingabeSchema>[]) {
  await page.route("**/api/sessions/*/plan", async (route) => {
    const gelesen = sessionSchema.parse(
      await (await route.fetch({ method: "GET", url: route.request().url().replace(/\/plan$/, "") })).json(),
    );
    const plan: PlanSchritt[] = [{ nr: 1, name: "Die Nachlast", status: "laeuft", voraussetzungen: [], gruppe: null, lernziele: [] }];
    await route.fulfill({ status: 201, json: { ...gelesen, plan } });
  });
  const zeit = new Date().toISOString();
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const gespraech: Gespraech = {
      nachrichten: eingaben.flatMap((e, i) => [
        { id: `00000000-0000-4000-8000-00000000000${String(i)}`, rolle: "person" as const, text: e.text, sicherheit: e.sicherheit, zeitpunkt: zeit, ...(e.skizzeId ? { skizzeId: e.skizzeId } : {}) },
        { id: `00000000-0000-4000-9000-00000000000${String(i)}`, rolle: "turny" as const, text: ANTWORT, sicherheit: null, zeitpunkt: zeit },
      ]),
      offen: { art: "erklaerung", text: FRAGE },
      dokumente: [],
      bewertungen: [],
      grobfragen: [],
      hinweise: [],
    };
    await route.fulfill({ json: gespraech });
  });
  // Ticket 135: Die früheren Skizzen dieser Session sind die Skizzen der bisherigen Eingaben, die neueste zuerst.
  await page.route("**/api/sessions/*/skizzen", async (route) => {
    const ids = eingaben.flatMap((e) => (e.skizzeId ? [e.skizzeId] : [])).reverse();
    const liste = await Promise.all(
      ids.map(async (id) => skizzeSchema.pick({ id: true, titel: true }).parse(await (await route.fetch({ url: route.request().url().replace(/\/sessions\/[^/]+\/skizzen$/, `/skizzen/${id}`) })).json())),
    );
    await route.fulfill({ json: liste });
  });
  await page.route("**/api/sessions/*/turny", async (route) => {
    eingaben.push(eingabeSchema.parse(route.request().postDataJSON()));
    const fertig = { art: "fertig", nachricht: { id: crypto.randomUUID(), rolle: "turny", text: ANTWORT, zeitpunkt: zeit } };
    await route.fulfill({
      headers: { "content-type": "text/event-stream" },
      body: `event: stueck\ndata: ${JSON.stringify({ art: "stueck", text: ANTWORT })}\n\nevent: fertig\ndata: ${JSON.stringify(fertig)}\n\n`,
    });
  });
}

async function sessionStarten(page: Page) {
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.session"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neue_session.titel"] });
  await dialog.getByRole("combobox", { name: de["neue_session.thema"] }).selectOption({ label: "Herzinsuffizienz" });
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] }).click();
  await page.getByRole("dialog", { name: de["ablenkung.titel"] }).getByRole("button", { name: de["ablenkung.trotzdem"] }).click();
}

/** Wählt am Regler des Gesprächs die mittlere Stufe, 50 %. */
async function sicherheitWaehlen(page: Page) {
  await page.getByRole("tabpanel").getByRole("slider", { name: de["schritt.sicherheit"] }).click();
}

/** Ticket 502: Die angehängte Skizze geht erst mit "Senden" ab, mit der Stufe am Regler. */
async function mitSicherheitSenden(page: Page) {
  await sicherheitWaehlen(page);
  await page.getByRole("tabpanel").getByRole("button", { name: de["schritt.senden"] }).click();
}

/** Zieht in der offenen Zeichenfläche ein Rechteck auf. */
async function rechteckZeichnen(page: Page, dialog: string = de["skizze.titel"]) {
  const editor = page.getByRole("dialog", { name: dialog, exact: true });
  // Ticket 710: Beim Öffnen ist der Stift gewählt. Das Werkzeug ist ein verdecktes Optionsfeld unter seinem Symbol.
  await expect(editor.getByTestId("toolbar-freedraw")).toBeChecked();
  // Ticket 764: mit dem dünnsten Strich.
  await expect(editor.getByTestId("strokeWidth-thin")).toBeChecked();
  await editor.getByTestId("toolbar-rectangle").click({ force: true });
  const flaeche = await editor.locator("canvas.interactive").boundingBox();
  if (!flaeche) throw new Error("Zeichenfläche fehlt");
  await page.mouse.move(flaeche.x + 450, flaeche.y + 150);
  await page.mouse.down();
  await page.mouse.move(flaeche.x + 650, flaeche.y + 280, { steps: 8 });
  await page.mouse.up();
}

test("eine angehängte Skizze geht mit Senden ab, steht als Bild im Gespräch und ist nach dem Neuladen wieder bearbeitbar", async ({
  person: { page },
}) => {
  await themaMitLernziel(page);
  const eingaben: z.infer<typeof eingabeSchema>[] = [];
  await turnyAbfangen(page, eingaben);
  await sessionStarten(page);

  const zug = page.getByRole("tabpanel");
  await zug.getByRole("button", { name: de["skizze.hinzufuegen"] }).click();
  await zug.getByRole("menuitem", { name: de["skizze.zeichnen"] }).click();
  const editor = page.getByRole("dialog", { name: de["skizze.titel"] });
  await editor.getByRole("textbox", { name: de["skizze.name"] }).fill("Nachlast");
  // Ticket 764: Der Editor öffnet im Vollbild. Darin gezeichnet, verkleinert und gesendet.
  const fenster = page.viewportSize();
  expect(await editor.boundingBox()).toMatchObject({ x: 0, y: 0, width: fenster?.width, height: fenster?.height });
  await rechteckZeichnen(page);
  await editor.getByRole("button", { name: de["viewer.vollbild_verlassen"] }).click();
  await editor.getByRole("button", { name: de["skizze.senden"] }).click();

  // Ticket 502: Die Skizze liegt als Anhang über dem Feld. Das Kreuz entfernt sie, erst "Senden" schickt sie ab.
  await expect(editor).toBeHidden();
  const karte = zug.getByRole("group", { name: de["skizze.karte"] });
  await expect(karte).toBeVisible();
  expect(eingaben).toEqual([]);
  await mitSicherheitSenden(page);
  await expect(karte).toBeHidden();

  const gespraech = page.getByRole("region", { name: de["schritt.gespraech"] });
  const bild = gespraech.getByRole("img", { name: de["skizze.bild"] });
  await expect(bild).toBeVisible();
  await expect.poll(() => bild.evaluate((b: HTMLImageElement) => b.naturalWidth)).toBeGreaterThan(0);
  expect(eingaben.map(({ text, sicherheit }) => ({ text, sicherheit }))).toEqual([{ text: de["skizze.text"], sicherheit: 50 }]);
  const erste = eingaben[0]?.skizzeId ?? "";
  expect(erste).not.toBe("");
  const gespeichert = skizzeSchema.parse(await (await page.request.get(`/api/skizzen/${erste}`)).json());
  expect(gespeichert.titel).toBe("Nachlast");
  expect(gespeichert.szene.elements.map((e) => e.type)).toEqual(["rectangle"]);

  await page.reload();
  await sessionStarten(page);
  await page.getByRole("region", { name: de["schritt.gespraech"] }).getByRole("button", { name: de["skizze.bearbeiten"] }).click();

  const bearbeiten = page.getByRole("dialog", { name: de["skizze.titel_bearbeiten"] });
  await expect(bearbeiten.getByRole("textbox", { name: de["skizze.name"] })).toHaveValue("Nachlast");
  await expect(bearbeiten.locator("canvas.interactive")).toBeVisible();
  await bearbeiten.getByRole("button", { name: de["skizze.senden"] }).click();
  await mitSicherheitSenden(page);

  await expect.poll(() => eingaben.length).toBe(2);
  expect(eingaben[1]).toMatchObject({ text: de["skizze.text_ergaenzt"] });
  const zweite = eingaben[1]?.skizzeId ?? "";
  expect(zweite).not.toBe(erste);
  const ergaenzt = skizzeSchema.parse(await (await page.request.get(`/api/skizzen/${zweite}`)).json());
  // Der Editor hat die Szene vom Server geladen: Das Rechteck der ersten Skizze ist dasselbe Element.
  expect(ergaenzt.szene.elements.map((e) => e.id)).toEqual(gespeichert.szene.elements.map((e) => e.id));
});

// Ticket 502: Skizze und eingefügtes Bild gehen in einer Nachricht ab. Mit einer Skizze gilt sie als Antwort.
test("eine angehängte Skizze geht mit einem eingefügten Bild zusammen ab", async ({ person: { page } }) => {
  await themaMitLernziel(page);
  const eingaben: z.infer<typeof eingabeSchema>[] = [];
  await turnyAbfangen(page, eingaben);
  await sessionStarten(page);
  const zug = page.getByRole("tabpanel");
  await zug.getByRole("button", { name: de["skizze.hinzufuegen"] }).click();
  await zug.getByRole("menuitem", { name: de["skizze.zeichnen"] }).click();
  const editor = page.getByRole("dialog", { name: de["skizze.titel"] });
  await rechteckZeichnen(page);
  await editor.getByRole("button", { name: de["skizze.senden"] }).click();
  const feld = zug.getByRole("textbox", { name: de["schritt.eingabe"] });
  await feld.evaluate((ziel, bild) => {
    const daten = new DataTransfer();
    daten.items.add(new File([Uint8Array.from(atob(bild), (z) => z.charCodeAt(0))], "image.png", { type: "image/png" }));
    ziel.dispatchEvent(new ClipboardEvent("paste", { clipboardData: daten, bubbles: true, cancelable: true }));
  }, Buffer.from(pngBauen(400, 300)).toString("base64"));
  await expect(zug.getByRole("group", { name: de["bild.karte"] })).toBeVisible();
  await feld.fill("Hier die Nachlast");
  await mitSicherheitSenden(page);

  await expect.poll(() => eingaben.length).toBe(1);
  expect(eingaben[0]).toMatchObject({ text: "Hier die Nachlast", sicherheit: 50, weitereSkizzen: [expect.any(String)] });
  expect(eingaben[0]?.eingefuegt).toBeUndefined();
  await expect(zug.getByRole("group", { name: de["skizze.karte"] })).toHaveCount(0);
});

// Ticket 135: Die Zeichenfläche einer Antwort startet leer. "Frühere Skizzen" holt eine Skizze dieser Session zum Ergänzen.
test("die Zeichenfläche startet leer, Frühere Skizzen zeigt die gesendeten und lädt die gewählte", async ({ person: { page } }) => {
  await themaMitLernziel(page);
  const eingaben: z.infer<typeof eingabeSchema>[] = [];
  await turnyAbfangen(page, eingaben);
  await sessionStarten(page);
  const zug = page.getByRole("tabpanel");
  const editor = page.getByRole("dialog", { name: de["skizze.titel"], exact: true });
  const zeichnen = async (name: string) => {
    await zug.getByRole("button", { name: de["skizze.hinzufuegen"] }).click();
    await zug.getByRole("menuitem", { name: de["skizze.zeichnen"] }).click();
    await expect(editor.locator("canvas.interactive")).toBeVisible();
    await editor.getByRole("textbox", { name: de["skizze.name"] }).fill(name);
    await rechteckZeichnen(page);
    await editor.getByRole("button", { name: de["skizze.senden"] }).click();
    await expect(editor).toBeHidden();
    await mitSicherheitSenden(page);
  };

  // Ohne frühere Skizze fehlt der Knopf.
  await zug.getByRole("button", { name: de["skizze.hinzufuegen"] }).click();
  await zug.getByRole("menuitem", { name: de["skizze.zeichnen"] }).click();
  await expect(editor.locator("canvas.interactive")).toBeVisible();
  await expect(editor.getByRole("button", { name: de["skizze.fruehere"] })).toHaveCount(0);
  await editor.getByRole("button", { name: de["skizze.abbrechen"] }).first().click();

  await zeichnen("Vorlast");
  await expect.poll(() => eingaben.length).toBe(1);
  await zeichnen("Nachlast");
  await expect.poll(() => eingaben.length).toBe(2);
  const [vorlast, nachlast] = eingaben.map((e) => e.skizzeId ?? "");

  // Eine neue Zeichenfläche ist leer, Name ohne Text.
  await zug.getByRole("button", { name: de["skizze.hinzufuegen"] }).click();
  await zug.getByRole("menuitem", { name: de["skizze.zeichnen"] }).click();
  await expect(editor.getByRole("textbox", { name: de["skizze.name"] })).toHaveValue("");
  await editor.getByRole("button", { name: de["skizze.fruehere"] }).click();
  const wahl = page.getByRole("dialog", { name: de["skizze.fruehere"] });
  await expect(wahl.getByRole("list").getByRole("button")).toHaveText(["Nachlast", "Vorlast"]);
  await expect(wahl.locator("li img")).toHaveCount(2);
  await expect.poll(() => wahl.locator("li img").evaluateAll((b: HTMLImageElement[]) => b.map((i) => i.naturalWidth > 0))).toEqual([true, true]);

  // Schliessen lässt die Zeichenfläche leer.
  await wahl.getByRole("button", { name: de["skizze.abbrechen"] }).click();
  await expect(wahl).toBeHidden();
  await expect(editor.getByRole("textbox", { name: de["skizze.name"] })).toHaveValue("");

  // Die Wahl lädt die richtige Skizze, gesendet heisst sie "Skizze ergänzt" und ist eine neue.
  await editor.getByRole("button", { name: de["skizze.fruehere"] }).click();
  await wahl.getByRole("button", { name: "Vorlast" }).click();
  const bearbeiten = page.getByRole("dialog", { name: de["skizze.titel_bearbeiten"] });
  await expect(bearbeiten.getByRole("textbox", { name: de["skizze.name"] })).toHaveValue("Vorlast");
  await expect(bearbeiten.locator("canvas.interactive")).toBeVisible();
  await rechteckZeichnen(page, de["skizze.titel_bearbeiten"]);
  await bearbeiten.getByRole("button", { name: de["skizze.senden"] }).click();
  await mitSicherheitSenden(page);

  await expect.poll(() => eingaben.length).toBe(3);
  expect(eingaben[2]).toMatchObject({ text: de["skizze.text_ergaenzt"] });
  const ergaenzt = eingaben[2]?.skizzeId ?? "";
  expect([vorlast, nachlast]).not.toContain(ergaenzt);
  const vorlage = skizzeSchema.parse(await (await page.request.get(`/api/skizzen/${vorlast ?? ""}`)).json());
  const neu = skizzeSchema.parse(await (await page.request.get(`/api/skizzen/${ergaenzt}`)).json());
  // Die neue Skizze enthält das Rechteck der Vorlage und ein zweites; die Vorlage bleibt mit ihrem einen Rechteck.
  expect(vorlage.szene.elements).toHaveLength(1);
  expect(neu.szene.elements.map((e) => e.id)).toEqual([...vorlage.szene.elements.map((e) => e.id), expect.any(String)]);
});

// Ticket 36: "Unter Skizzen speichern" an der Skizze einer Antwort legt eine Kopie unter Inhalte, Skizzen ab. Nur die
// Kopie steht dort, die Skizze der Antwort bleibt unverändert.
test("Unter Skizzen speichern legt eine Kopie unter Inhalte, Skizzen ab", async ({ person: { page } }) => {
  await themaMitLernziel(page);
  const szene = { elements: [{ id: "r1", type: "rectangle", x: 0, y: 0, width: 20, height: 10 }], files: {} };
  const angelegt = await page.request.post("/api/skizzen", {
    headers: ursprung(),
    multipart: {
      titel: "Nachlast",
      szene: JSON.stringify(szene),
      bild: { name: "skizze.png", mimeType: "image/png", buffer: Buffer.from(pngBauen(40, 20)) },
    },
  });
  const antwortSkizze = skizzeSchema.pick({ id: true }).parse(await angelegt.json()).id;
  await turnyAbfangen(page, [{ text: de["skizze.text"], sicherheit: 50, skizzeId: antwortSkizze }]);
  await sessionStarten(page);

  const gespraech = page.getByRole("region", { name: de["schritt.gespraech"] });
  await gespraech.getByRole("button", { name: de["skizze.unter_skizzen_speichern"] }).click();
  await expect(gespraech.getByText(de["skizze.unter_skizzen_gespeichert"])).toBeVisible();

  const liste = skizzeSchema.pick({ id: true, titel: true }).array().parse(await (await page.request.get("/api/skizzen")).json());
  expect(liste.map((s) => s.titel)).toEqual(["Nachlast"]);
  expect(liste[0]?.id).not.toBe(antwortSkizze);
  const kopie = skizzeSchema.parse(await (await page.request.get(`/api/skizzen/${liste[0]?.id ?? ""}`)).json());
  expect(kopie.szene).toEqual(szene);
  const original = skizzeSchema.parse(await (await page.request.get(`/api/skizzen/${antwortSkizze}`)).json());
  expect(original).toEqual({ id: antwortSkizze, titel: "Nachlast", szene });
});

// Ticket 157: "Unter Skizzen speichern" ist ein Umschalter (04-oberflaeche.md). Der zweite Klick entfernt die Kopie. Das
// Gespräch kommt hier abgefangen; dass der Server die gespeicherte Skizze nach dem Neuladen nennt, prüft skizzen.test.ts.
test("ein zweiter Klick auf „Unter Skizzen gespeichert“ entfernt die Kopie, eine geänderte erst nach der Warnung", async ({ person: { page } }) => {
  await themaMitLernziel(page);
  const szene = { elements: [{ id: "r1", type: "rectangle", x: 0, y: 0, width: 20, height: 10 }], files: {} };
  const formular = (titel: string) => ({
    titel,
    szene: JSON.stringify(szene),
    bild: { name: "skizze.png", mimeType: "image/png", buffer: Buffer.from(pngBauen(40, 20)) },
  });
  const angelegt = await page.request.post("/api/skizzen", { headers: ursprung(), multipart: formular("Nachlast") });
  const antwortSkizze = skizzeSchema.pick({ id: true }).parse(await angelegt.json()).id;
  // Die Kopie liegt schon unter Skizzen, das Gespräch nennt die Skizze darum gespeichert.
  const kopie = skizzeSchema
    .pick({ id: true })
    .parse(await (await page.request.post(`/api/skizzen/${antwortSkizze}/speichern`, { headers: ursprung() })).json()).id;
  await turnyAbfangen(page, [{ text: de["skizze.text"], sicherheit: 50, skizzeId: antwortSkizze }]);
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const gespraech: Gespraech = {
      nachrichten: [
        { id: "00000000-0000-4000-8000-000000000157", rolle: "person", text: de["skizze.text"], sicherheit: 50, zeitpunkt: new Date().toISOString(), skizzeId: antwortSkizze, gespeichert: true },
      ],
      offen: { art: "erklaerung", text: FRAGE },
      dokumente: [],
      bewertungen: [],
      grobfragen: [],
      hinweise: [],
    };
    await route.fulfill({ json: gespraech });
  });
  await sessionStarten(page);
  const gespraech = page.getByRole("region", { name: de["schritt.gespraech"] });
  const speichern = gespraech.getByRole("button", { name: de["skizze.unter_skizzen_speichern"] });
  const gespeichert = gespraech.getByRole("button", { name: de["skizze.unter_skizzen_gespeichert"] });
  const titel = async () =>
    skizzeSchema.pick({ titel: true }).array().parse(await (await page.request.get("/api/skizzen")).json()).map((z) => z.titel);
  await expect(gespeichert).toBeVisible();

  await gespeichert.click();

  await expect(speichern).toBeVisible();
  expect(await titel()).toEqual([]);
  expect((await page.request.get(`/api/skizzen/${kopie}`)).status()).toBe(404);
  expect((await page.request.get(`/api/skizzen/${antwortSkizze}`)).status()).toBe(200);

  // Wieder speichern und die Kopie ändern: Jetzt warnt turned.
  await speichern.click();
  await expect(gespeichert).toBeVisible();
  const neu = skizzeSchema.pick({ id: true }).array().parse(await (await page.request.get("/api/skizzen")).json())[0]?.id ?? "";
  expect((await page.request.put(`/api/skizzen/${neu}`, { headers: ursprung(), multipart: formular("Nachlast, ergänzt") })).status()).toBe(200);

  await gespeichert.click();

  const warnung = gespraech.getByRole("alertdialog");
  await expect(warnung).toContainText(de["skizze.zuruecknehmen_frage"]);
  await warnung.getByRole("button", { name: de["speichern.zuruecknehmen_abbrechen"] }).click();
  await expect(warnung).toBeHidden();
  await expect(gespeichert).toBeVisible();
  expect(await titel()).toEqual(["Nachlast, ergänzt"]);
  await gespeichert.click();
  await warnung.getByRole("button", { name: de["speichern.zuruecknehmen_ja"] }).click();
  await expect(speichern).toBeVisible();
  expect(await titel()).toEqual([]);
});

// Ticket 556 und 604: Die Machart "Nachbearbeitbar" legt Turnys Zeichnung unter Skizzen ab und öffnet sie im Editor. Den Aufruf ans Modell
// ersetzt eine feste Zeichnung, Umwandlung, Skizze und Bild sind echt.
test("Nachbearbeitbar: Turnys Zeichnung geht im Editor auf, die Änderung bleibt unter Skizzen gespeichert", async ({ person: { page } }) => {
  await themaMitLernziel(page);
  await turnyAbfangen(page, []);
  const zeichnung: TurnysZeichnung = {
    titel: "Nachlast",
    formen: [
      { id: "a", form: "oval", spalte: 1, zeile: 1, text: "ACE-Hemmer", farbe: "gruen" },
      { id: "b", form: "kasten", spalte: 2, zeile: 1, text: "Nachlast sinkt", farbe: "neutral" },
    ],
    pfeile: [{ von: "a", nach: "b", text: "senkt" }],
  };
  await page.route("**/api/sessions/*/zeichnung", (route) => route.fulfill({ json: zeichnung }));
  await sessionStarten(page);
  await page.getByRole("tabpanel").getByRole("button", { name: de["turny_fragen.knopf"] }).click();
  await page.getByRole("menuitem", { name: de["turny_fragen.diagramm"] }).click();

  const wahl = page.getByRole("region", { name: de["diagramm.titel"] });
  await wahl.screenshot({ path: `${process.env.TURNED_BILDER ?? "browser/ergebnisse"}/diagramm-wahl.png` });
  await expect(wahl.getByRole("button", { name: de["diagramm.machart.schnell"] })).toHaveAttribute("aria-pressed", "true");
  await wahl.getByRole("button", { name: de["diagramm.machart.nachbearbeitbar"] }).press("Enter");
  await wahl.getByRole("button", { name: de["diagramm.erzeugen"] }).click();

  const editor = page.getByRole("dialog", { name: de["skizze.titel_bearbeiten"], exact: true });
  await expect(editor.getByRole("textbox", { name: de["skizze.name"] })).toHaveValue("Nachlast (von Turny gezeichnet)");
  await expect(editor.locator("canvas.interactive")).toBeVisible();
  const lesen = async () => {
    const [{ id } = { id: "" }] = z.array(z.object({ id: z.uuid() })).parse(await (await page.request.get("/api/skizzen")).json());
    return skizzeSchema.parse(await (await page.request.get(`/api/skizzen/${id}`)).json());
  };
  const vorher = await lesen();
  expect(vorher.szene.elements.map((e) => e.type).sort()).toEqual(["arrow", "ellipse", "rectangle", "text", "text", "text"]);
  await page.screenshot({ path: `${process.env.TURNED_BILDER ?? "browser/ergebnisse"}/zeichnung-im-editor.png` });
  await rechteckZeichnen(page, de["skizze.titel_bearbeiten"]);
  await editor.getByRole("button", { name: de["skizze.speichern"] }).click();
  await expect(editor).toHaveCount(0);

  const nachher = await lesen();
  expect(nachher.id).toBe(vorher.id);
  expect(nachher.szene.elements.filter((e) => e.type === "rectangle")).toHaveLength(2);
});
