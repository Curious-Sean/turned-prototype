import type { Locator, Page } from "@playwright/test";
import { dokumentHochgeladenSchema, lernzielListeSchema, sessionSchema, themaSchema, type PlanSchritt } from "../src/shared/schemas";
import { pdfBauen } from "../test/pdf";
import { de, einlesestatusSetzen, expect, test } from "./fixtures";

// Ticket 12: "Neue Session" mit allen Feldern des Mockups, danach der Ablenkungs-Hinweis und der Plan als Diagramm.
// Turny ist im Browser-Test nicht erreichbar, den Plan liefert eine abgefangene Antwort. Die Session speichert der
// echte Server.

const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };

/** Legt über die API ein Thema mit drei Lernzielen an: L1 ist Grundlage von L2. Lädt die Seite neu. */
async function themaMitLernzielen(page: Page) {
  const thema = themaSchema.parse(
    await (await page.request.post("/api/themen", { headers: ursprung, data: { name: "Herzinsuffizienz" } })).json(),
  );
  const lernziele = lernzielListeSchema.parse(
    await (
      await page.request.post(`/api/themen/${thema.id}/lernziele`, {
        headers: ursprung,
        data: {
          lernziele: [
            { wortlaut: "den Kreislauf beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] },
            { wortlaut: "erklären, wie ACE-Hemmer wirken", denkstufe: "understand", erkennbarAn: "", grundlagen: [0] },
            { wortlaut: "eine Therapie wählen", denkstufe: "apply", erkennbarAn: "", grundlagen: [1] },
          ],
        },
      })
    ).json(),
  );
  await page.reload();
  return { thema, lernziele };
}

/** Beantwortet die Anfrage nach dem Plan statt Turny: L1 als Grundlage vor dem gewählten Ziel. Ohne Ziel ohne Lernziele. */
async function planAbfangen(page: Page) {
  await page.route("**/api/sessions/*/plan", async (route) => {
    const gelesen = sessionSchema.parse(
      await (await route.fetch({ method: "GET", url: route.request().url().replace(/\/plan$/, "") })).json(),
    );
    const ziel = gelesen.lernzielIds[0];
    const plan: PlanSchritt[] = [
      {
        nr: 1,
        name: "Der Kreislauf",
        status: "laeuft",
        voraussetzungen: [],
        lernziele: ziel
          ? [{ id: crypto.randomUUID(), kurznummer: "L1", wortlaut: "den Kreislauf beschreiben", grundlage: true }]
          : [],
      },
      {
        nr: 2,
        name: "Wie ACE-Hemmer wirken",
        status: "offen",
        voraussetzungen: [1],
        lernziele: ziel ? [{ id: ziel, kurznummer: "L2", wortlaut: "erklären, wie ACE-Hemmer wirken", grundlage: false }] : [],
      },
    ];
    await route.fulfill({ status: 201, json: { ...gelesen, plan } });
  });
}

/** Wählt das Thema und wartet, bis seine Lernziele vorausgewählt sind. */
async function themaWaehlen(dialog: Locator) {
  await dialog.getByRole("combobox", { name: de["neue_session.thema"] }).selectOption({ label: "Herzinsuffizienz" });
  await expect(dialog.getByText("3 Lernziele gewählt · 36 min")).toBeVisible();
}

async function dialogOeffnen(page: Page) {
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.session"] }).click();
  return page.getByRole("dialog", { name: de["neue_session.titel"] });
}

/** Der Plan ist geliefert, wenn der Knopf "Plan" im Kopf der Session steht. Der Plan selbst startet eingeklappt (Ticket 195). */
async function planGeliefert(page: Page) {
  await expect(page.getByRole("button", { name: de["session.plan"], exact: true })).toHaveAttribute("aria-expanded", "false");
}

test("Fokus, Tiefe, Abfrage-Abstand, Weglassen und Filter werden gespeichert, der Plan erscheint eingeklappt und aufgeklappt als Diagramm", async ({
  person: { page },
}) => {
  const { thema, lernziele } = await themaMitLernzielen(page);
  await planAbfangen(page);
  const dialog = await dialogOeffnen(page);

  await dialog.getByRole("combobox", { name: de["neue_session.thema"] }).selectOption({ label: "Herzinsuffizienz" });
  await expect(dialog.getByText(de["neue_session.material_keins"])).toBeVisible();
  // Alle drei sind offen, also vorausgewählt. Lena lernt heute nur L2.
  await expect(dialog.getByText("3 Lernziele gewählt · 36 min")).toBeVisible();
  await dialog.getByRole("checkbox", { name: /L1/ }).uncheck();
  await dialog.getByRole("checkbox", { name: /L3/ }).uncheck();
  await expect(dialog.getByText("1 Lernziele gewählt · 12 min")).toBeVisible();
  await dialog.getByRole("textbox", { name: de["neue_session.schwerpunkt"] }).fill("vor allem Medikamente");
  await dialog.getByRole("radio", { name: de["neue_session.vorwissen.vor_pruefung"] }).click();
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();

  await dialog.getByRole("radio", { name: new RegExp(de["neue_session.fokus.anwenden"]) }).click();
  await dialog.getByRole("radio", { name: new RegExp(de["neue_session.tiefe.detail"]) }).click();
  // Ticket 86: die vierte Wahl "nie".
  await dialog.getByRole("radio", { name: new RegExp(`^${de["neue_session.abfrage.nie"]}`) }).click();
  await dialog.getByText(de["neue_session.weglassen_filter"]).click();
  await dialog.getByRole("textbox", { name: de["rahmen.weglassen"] }).fill("Kinderkardiologie");
  await dialog.getByRole("textbox", { name: de["rahmen.tiefenfilter"] }).fill("wenn es die Behandlung ändert");
  // Ticket 87: unter jedem Feld das Häkchen "Für alle Sessions dieses Themas", vorausgewählt. Ohne Material fehlt die Materialtreue.
  const haekchen = dialog.getByRole("checkbox", { name: de["session.fuer_thema"] });
  await expect(haekchen).toHaveCount(2);
  for (const h of await haekchen.all()) await expect(h).toBeChecked();
  await haekchen.nth(1).uncheck();
  await dialog.getByText(de["neue_session.feineinstellung"]).click();
  await expect(dialog.getByRole("slider", { name: de["neue_session.regler.apply"] })).toHaveValue("4");
  await expect(dialog.getByRole("slider", { name: de["neue_session.regler.remember"] })).toHaveValue("2");
  const gestartet = page.waitForResponse((r) => r.url().endsWith("/api/sessions") && r.request().method() === "POST");
  await dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] }).click();

  const ablenkung = page.getByRole("dialog", { name: de["ablenkung.titel"] });
  for (const punkt of [de["ablenkung.mitteilungen"], de["ablenkung.stumm"], de["ablenkung.weg"]]) {
    await ablenkung.getByRole("checkbox", { name: new RegExp(punkt) }).check();
  }
  await ablenkung.getByRole("button", { name: de["ablenkung.los"] }).click();
  const { id } = sessionSchema.parse(await (await gestartet).json());

  const gespeichert = sessionSchema.parse(await (await page.request.get(`/api/sessions/${id}`)).json());
  expect(gespeichert).toMatchObject({
    themaId: thema.id,
    lernzielIds: [lernziele[1]?.id],
    schwerpunkt: "vor allem Medikamente",
    vorwissen: "vor_pruefung",
    fokus: "anwenden",
    tiefe: "detail",
    abfrageAbstand: "nie",
    weglassen: "Kinderkardiologie",
    tiefenfilter: "wenn es die Behandlung ändert",
  });
  const { rahmen } = themaSchema.parse(await (await page.request.get(`/api/themen/${thema.id}`)).json());
  expect(rahmen).toMatchObject({ weglassen: "Kinderkardiologie", tiefenfilter: "" });

  // Ticket 195: Der Plan startet eingeklappt, Turnys erste Frage steht im Blick. Ein Klick auf "Plan" klappt ihn auf.
  const planKnopf = page.getByRole("button", { name: de["session.plan"], exact: true });
  await expect(planKnopf).toHaveAttribute("aria-expanded", "false");
  const diagramm = page.getByRole("img", { name: de["session.diagramm"] });
  await expect(diagramm).toHaveCount(0);
  await planKnopf.click();
  await expect(planKnopf).toHaveAttribute("aria-expanded", "true");
  await expect(diagramm).toContainText("1 · Der Kreislauf");
  await expect(diagramm).toContainText("L1 · Grundlage · läuft");
  // Pele bricht lange Namen in Zeilen um.
  await expect(diagramm).toContainText("2 · Wie ACE-Hemmer");
  await expect(page.getByText(de["session.legende_grundlage"])).toBeVisible();
});

test("Ablenkungs-Hinweis: Trotzdem starten, bis alles abgehakt ist, × startet nichts, Nicht mehr fragen gilt danach", async ({
  person: { page },
}) => {
  await themaMitLernzielen(page);
  await planAbfangen(page);
  let gestartet = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/sessions") && r.method() === "POST") gestartet++;
  });

  let dialog = await dialogOeffnen(page);
  await themaWaehlen(dialog);
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] }).click();
  const ablenkung = page.getByRole("dialog", { name: de["ablenkung.titel"] });
  await expect(ablenkung.getByRole("button", { name: de["ablenkung.trotzdem"] })).toBeVisible();
  for (const punkt of [de["ablenkung.mitteilungen"], de["ablenkung.stumm"], de["ablenkung.weg"]]) {
    await ablenkung.getByRole("checkbox", { name: new RegExp(punkt) }).check();
  }
  await expect(ablenkung.getByRole("button", { name: de["ablenkung.los"] })).toBeVisible();
  await ablenkung.getByRole("button", { name: de["ablenkung.schliessen"] }).click();
  await expect(ablenkung).toBeHidden();
  expect(gestartet).toBe(0);

  dialog = await dialogOeffnen(page);
  await themaWaehlen(dialog);
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] }).click();
  await ablenkung.getByRole("checkbox", { name: de["ablenkung.nicht_mehr"] }).check();
  await ablenkung.getByRole("button", { name: de["ablenkung.trotzdem"] }).click();
  await planGeliefert(page);

  // Nach einem Neuladen startet die nächste Session ohne Hinweis.
  await page.reload();
  dialog = await dialogOeffnen(page);
  await themaWaehlen(dialog);
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] }).click();
  await planGeliefert(page);
  await expect(ablenkung).toHaveCount(0);
  expect(gestartet).toBe(2);
});

test("ohne Thema: keine Lernziele, Weiter verlangt einen Schwerpunkt", async ({ person: { page } }) => {
  const dialog = await dialogOeffnen(page);

  await expect(dialog.getByRole("combobox", { name: de["neue_session.thema"] })).toHaveValue("");
  await expect(dialog.getByText(de["neue_session.lernziele"], { exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  await expect(dialog.getByRole("alert")).toHaveText(de["neue_session.schwerpunkt_fehlt"]);
  await dialog.getByRole("textbox", { name: de["neue_session.schwerpunkt"] }).fill("wie ein EKG entsteht");
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  await expect(dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] })).toBeVisible();
});

// Ticket 60: "Hochladen" im Material-Schritt lädt wie "Dokument hinzufügen" ins gewählte Thema.
test("Hochladen mit Thema: das hochgeladene Dokument ist für die Session ausgewählt", async ({
  person: { page },
}) => {
  await themaMitLernzielen(page);
  await planAbfangen(page);
  const dialog = await dialogOeffnen(page);
  const knopf = dialog.getByRole("button", { name: de["neue_session.hochladen"] });

  await themaWaehlen(dialog);
  await knopf.click();
  const upload = page.getByRole("dialog", { name: de["upload.titel"] });
  await upload.getByLabel(de["upload.datei_waehlen"]).setInputFiles({
    name: "skript.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(pdfBauen([{ zeilen: ["Herzinsuffizienz"] }, { zeilen: ["Therapie"] }])),
  });
  await upload.getByRole("checkbox", { name: de["zustimmung.nicht_vertraulich.text"] }).check();
  const hochgeladen = page.waitForResponse((r) => r.url().endsWith("/dokumente") && r.request().method() === "POST");
  await upload.getByRole("button", { name: de["upload.hochladen"] }).click();
  const dokument = dokumentHochgeladenSchema.parse(await (await hochgeladen).json());

  await expect(upload).toBeHidden();
  await expect(page.getByRole("status")).toHaveText("PDF hinzugefügt · 2 S. · geht ganz in den Kontext");
  await expect(dialog.getByRole("button", { name: /skript\.pdf/ })).toHaveAttribute("aria-pressed", "true");

  const gestartet = page.waitForResponse((r) => r.url().endsWith("/api/sessions") && r.request().method() === "POST");
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] }).click();
  await page.getByRole("dialog", { name: de["ablenkung.titel"] }).getByRole("button", { name: de["ablenkung.trotzdem"] }).click();
  const { id } = sessionSchema.parse(await (await gestartet).json());
  const gespeichert = sessionSchema.parse(await (await page.request.get(`/api/sessions/${id}`)).json());
  expect(gespeichert.dokumentIds).toEqual([dokument.id]);
  // Der Test endet erst mit dem Plan, sonst schliesst die Seite mitten in der abgefangenen Anfrage.
  await planGeliefert(page);
});

// Ticket 68: "Hochladen" steht wie im Mockup auch bei Thema "Keine". Das Dokument gehört dann der Session. Ordnet die
// Person die Session über "Thema" im Kopf der Session einem Thema zu, liegt es danach im Thema.
test("Hochladen ohne Thema: das Dokument ist ausgewählt, und mit der Session wandert es später ins Thema", async ({
  person: { page },
}) => {
  const { thema } = await themaMitLernzielen(page);
  await planAbfangen(page);
  const dialog = await dialogOeffnen(page);
  await expect(dialog.getByRole("combobox", { name: de["neue_session.thema"] })).toHaveValue("");

  await dialog.getByRole("button", { name: de["neue_session.hochladen"] }).click();
  const upload = page.getByRole("dialog", { name: de["upload.titel"] });
  await upload.getByLabel(de["upload.datei_waehlen"]).setInputFiles({
    name: "notizen.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Das EKG misst die elektrische Aktivität des Herzens."),
  });
  await upload.getByRole("checkbox", { name: de["zustimmung.nicht_vertraulich.text"] }).check();
  const hochgeladen = page.waitForResponse((r) => r.url().endsWith("/dokumente") && r.request().method() === "POST");
  await upload.getByRole("button", { name: de["upload.hochladen"] }).click();
  const dokument = dokumentHochgeladenSchema.parse(await (await hochgeladen).json());
  await expect(upload).toBeHidden();
  await expect(dialog.getByRole("button", { name: /notizen\.txt/ })).toHaveAttribute("aria-pressed", "true");

  await dialog.getByRole("textbox", { name: de["neue_session.schwerpunkt"] }).fill("wie ein EKG entsteht");
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  const planKnopf = dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] });
  await expect(planKnopf).toBeEnabled({ timeout: 10_000 });
  const gestartet = page.waitForResponse((r) => r.url().endsWith("/api/sessions") && r.request().method() === "POST");
  await planKnopf.click();
  await page.getByRole("dialog", { name: de["ablenkung.titel"] }).getByRole("button", { name: de["ablenkung.trotzdem"] }).click();
  const session = sessionSchema.parse(await (await gestartet).json());
  expect(session).toMatchObject({ themaId: null, dokumentIds: [dokument.id] });
  await planGeliefert(page);

  const themaWahl = page.getByRole("combobox", { name: de["session.thema"] });
  await expect(themaWahl).toHaveValue("");
  const zugeordnet = page.waitForResponse((r) => r.url().endsWith(`/api/sessions/${session.id}`) && r.request().method() === "PATCH");
  await themaWahl.selectOption({ label: "Herzinsuffizienz" });
  expect((await zugeordnet).status()).toBe(200);
  await expect(page.getByRole("status")).toHaveText("Session in „Herzinsuffizienz“ verschoben, ihr Material liegt jetzt im Thema");
  await expect(themaWahl).toHaveCount(0);
  const imThema = dokumentHochgeladenSchema
    .omit({ ohneZeitmarken: true })
    .array()
    .parse(await (await page.request.get(`/api/themen/${thema.id}/dokumente`)).json());
  expect(imThema.map((d) => d.id)).toEqual([dokument.id]);
});

// Ticket 67: Eine Session startet erst, wenn alle gewählten Dokumente eingelesen sind (02-datenmodell.md). Den Stand
// des Einlesens setzt der Test in der Datenbank, nachdem der Worker fertig ist. So hängt nichts an seinem Tempo.

/** Lädt ein PDF über die API ins Thema und wartet, bis der Worker es eingelesen hat. Ohne `daten` hat es eine Seite. */
async function dokumentHochladen(page: Page, themaId: string, daten = pdfBauen([{ zeilen: ["Herzinsuffizienz"] }])): Promise<string> {
  const antwort = await page.request.post(`/api/themen/${themaId}/dokumente`, {
    headers: ursprung,
    multipart: {
      datei: { name: "skript.pdf", mimeType: "application/pdf", buffer: Buffer.from(daten) },
      nichtVertraulich: "true",
    },
  });
  const { id } = dokumentHochgeladenSchema.parse(await antwort.json());
  await expect
    .poll(async () => ((await (await page.request.get(`/api/dokumente/${id}`)).json()) as { dokument: { status: string } }).dokument.status, {
      timeout: 15_000,
    })
    .toBe("bereit");
  return id;
}

test("Plan erstellen bleibt gesperrt, solange ein gewähltes Dokument eingelesen wird, und wird ohne Neuladen frei", async ({
  person: { page },
}) => {
  const { thema } = await themaMitLernzielen(page);
  const dokumentId = await dokumentHochladen(page, thema.id);
  await einlesestatusSetzen(dokumentId, "wird_eingelesen");
  const dialog = await dialogOeffnen(page);
  await themaWaehlen(dialog);

  const skript = dialog.getByRole("button", { name: /skript\.pdf/ });
  await expect(skript).toHaveAttribute("aria-pressed", "true");
  await expect(skript).toContainText(de["dokumente.status.wird_eingelesen"]);
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  const planKnopf = dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] });
  await expect(planKnopf).toBeDisabled();
  await expect(dialog.getByText("Plan erstellen geht, sobald eingelesen ist: skript.pdf")).toBeVisible();

  await einlesestatusSetzen(dokumentId, "bereit");
  await expect(planKnopf).toBeEnabled({ timeout: 10_000 });
  await expect(dialog.getByText("Plan erstellen geht, sobald eingelesen ist: skript.pdf")).toHaveCount(0);
});

test("scheitert das Einlesen, sieht die Person es und startet nach dem Abwählen ohne das Dokument", async ({
  person: { page },
}) => {
  const { thema } = await themaMitLernzielen(page);
  await planAbfangen(page);
  const dokumentId = await dokumentHochladen(page, thema.id);
  await einlesestatusSetzen(dokumentId, "wird_eingelesen");
  const dialog = await dialogOeffnen(page);
  await themaWaehlen(dialog);
  const skript = dialog.getByRole("button", { name: /skript\.pdf/ });
  await expect(skript).toContainText(de["dokumente.status.wird_eingelesen"]);

  await einlesestatusSetzen(dokumentId, "fehlgeschlagen");
  await expect(skript).toContainText(de["neue_session.material_gescheitert"], { timeout: 10_000 });
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  const planKnopf = dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] });
  await expect(planKnopf).toBeDisabled();
  await expect(dialog.getByText("Nicht eingelesen: skript.pdf. Wähle es unter Material ab.")).toBeVisible();

  await dialog.getByRole("button", { name: de["neue_session.zurueck"] }).click();
  await skript.click();
  await expect(skript).toHaveAttribute("aria-pressed", "false");
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  const gestartet = page.waitForResponse((r) => r.url().endsWith("/api/sessions") && r.request().method() === "POST");
  await planKnopf.click();
  await page.getByRole("dialog", { name: de["ablenkung.titel"] }).getByRole("button", { name: de["ablenkung.trotzdem"] }).click();
  const { dokumentIds } = sessionSchema.parse(await (await gestartet).json());
  expect(dokumentIds).toEqual([]);
  await planGeliefert(page);
});

// Ticket 74: höchstens 200 Seiten pro Session, summiert über das gewählte Material (02-datenmodell.md).
test("über 200 Seiten Material zusammen: die Person sieht die Summe, Plan erstellen bleibt gesperrt bis zum Abwählen", async ({
  person: { page },
}) => {
  const { thema } = await themaMitLernzielen(page);
  const skript = pdfBauen(Array.from({ length: 101 }, () => ({ zeilen: ["Herzinsuffizienz"] })));
  await dokumentHochladen(page, thema.id, skript);
  await dokumentHochladen(page, thema.id, skript);
  const dialog = await dialogOeffnen(page);
  await themaWaehlen(dialog);

  const zweimal = dialog.getByRole("button", { name: /skript\.pdf/ });
  await expect(zweimal).toHaveCount(2);
  const summe = dialog.getByText("Material zusammen 202 Seiten, höchstens 200 pro Session. Wähle unter Material ab.");
  await expect(summe).toBeVisible();
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  const planKnopf = dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] });
  await expect(planKnopf).toBeDisabled();
  await expect(summe).toBeVisible();

  await dialog.getByRole("button", { name: de["neue_session.zurueck"] }).click();
  await zweimal.first().click();
  await expect(summe).toHaveCount(0);
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  await expect(planKnopf).toBeEnabled();
});
