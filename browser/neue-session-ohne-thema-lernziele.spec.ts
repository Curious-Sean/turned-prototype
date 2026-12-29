import { dokumentHochgeladenSchema, dokumentSchema, inhaltEintragSchema, lernzielSchema, sessionSchema } from "../src/shared/schemas";
import { pdfBauen } from "../test/pdf";
import { de, expect, test } from "./fixtures";

// Ticket 294, ADR 0011: "Neue Session" mit Thema "Keine" nimmt eigene Lernziele und Turnys Vorschlag aus dem gewählten
// Material. Turny ist im Browser-Test nicht erreichbar, den Vorschlag liefert eine abgefangene Antwort.

const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };
const BILDER = process.env.TURNED_BILDER_294 ?? "browser/ergebnisse/bilder-294";

const VORSCHLAG = [
  { wortlaut: "Klappenfehler einteilen", denkstufe: "understand", erkennbarAn: "Du ordnest einen Befund ein.", fundstelle: "S. 1", grundlagen: [] },
  { wortlaut: "eine Stenose im Echo erkennen", denkstufe: "apply", erkennbarAn: "Du befundest ein Echo.", fundstelle: null, grundlagen: [0] },
];

test("Neue Session ohne Thema: eigenes Lernziel und Turnys Vorschlag gehören nach dem Start der Session", async ({ person: { page } }) => {
  const antwort = await page.request.post("/api/dokumente", {
    headers: ursprung,
    multipart: {
      datei: { name: "klappen.pdf", mimeType: "application/pdf", buffer: Buffer.from(pdfBauen([{ zeilen: ["Klappenfehler"] }])) },
      nichtVertraulich: "true",
    },
  });
  const { id: dokumentId } = dokumentHochgeladenSchema.parse(await antwort.json());
  await expect
    .poll(
      async () => dokumentSchema.parse(((await (await page.request.get(`/api/dokumente/${dokumentId}`)).json()) as { dokument: unknown }).dokument).status,
      { timeout: 30_000 },
    )
    .toBe("bereit");
  const vorschlagAnfragen: unknown[] = [];
  let sucheBeenden = () => {};
  const sucheEndet = new Promise<void>((fertig) => {
    sucheBeenden = fertig;
  });
  await page.route("**/api/lernziele/vorschlag", async (route) => {
    vorschlagAnfragen.push(route.request().postDataJSON());
    await sucheEndet;
    await route.fulfill({ json: VORSCHLAG });
  });
  await page.reload();

  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.session"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neue_session.titel"] });
  await dialog.getByRole("combobox", { name: de["neue_session.thema"] }).selectOption({ label: de["neue_session.thema_keine"] });
  await expect(dialog.getByText(de["neue_session.lernziele_keine_ohne_thema"])).toBeVisible();

  const eigenes = dialog.getByRole("textbox", { name: de["lernziele.eigenes_platzhalter"] });
  await eigenes.fill("einen Herzton beschreiben");
  await eigenes.press("Enter");
  // Ticket 399: Ohne Thema ist kein Material vorausgewählt.
  await dialog.getByRole("button", { name: new RegExp(`^${de["leiste.nicht_zugeordnet"]}`) }).click();
  await dialog.getByRole("button", { name: /klappen\.pdf/ }).click();
  await dialog.getByRole("button", { name: de["neue_session.vorschlagen"] }).click();

  // Ticket 474: Während Turny sucht, richtet die Person den Lernplatz ein oder atmet mit Turny.
  await expect(dialog.getByText(de["neue_session.vorschlag_laedt"])).toBeVisible();
  await dialog.getByRole("button", { name: de["warten.platz"] }).click();
  await dialog.getByRole("checkbox", { name: de["warten.platz.handy"] }).check();
  await dialog.screenshot({ path: `${BILDER}/warten-hinweis.png` });
  await dialog.getByRole("button", { name: de["warten.atmen"] }).click();
  const atem = page.getByRole("dialog", { name: de["atem.titel"] });
  const sekunden = (name: string) => atem.getByRole("group", { name, exact: true }).getByRole("status");
  await expect(sekunden(de["atem.voll_lang"])).toHaveText("2 s");
  await atem.getByRole("button", { name: `${de["atem.ein_lang"]} länger`, exact: true }).click();
  await expect(sekunden(de["atem.aus_lang"])).toHaveText("10 s");
  await atem.getByRole("button", { name: `${de["atem.leer_lang"]} länger` }).click();
  await expect(sekunden(de["atem.leer_lang"])).toHaveText("3 s");
  await page.keyboard.press("Escape");
  await expect(atem).toHaveCount(0);
  await expect(dialog.getByText(de["neue_session.vorschlag_laedt"])).toBeVisible();
  await dialog.getByRole("button", { name: de["warten.atmen"] }).click();
  sucheBeenden();
  await expect(atem.getByText(de["atem.fertig"])).toBeVisible();
  await atem.getByRole("button", { name: de["atem.ansehen"] }).click();
  await expect(dialog.getByRole("checkbox", { name: /Klappenfehler einteilen/ })).toBeChecked();
  expect(vorschlagAnfragen).toEqual([{ dokumentIds: [dokumentId], schwerpunkt: "" }]);
  // Eigene Lernziele bleiben unter dem Vorschlag stehen.
  await expect(dialog.getByRole("checkbox", { name: /einen Herzton beschreiben/ })).toBeChecked();
  await dialog.getByRole("checkbox", { name: /eine Stenose im Echo erkennen/ }).uncheck();
  await expect(dialog.getByText("2 Lernziele gewählt · 24 min")).toBeVisible();
  // Ticket 326: Das eigene Lernziel bekommt dieselben Felder wie im Thema.
  const herzton = dialog.getByRole("listitem").filter({ hasText: "einen Herzton beschreiben" });
  await herzton.getByRole("button", { name: `${de["lernziele.wichtig"]}: ${de["prioritaet.normal"]}` }).click();
  await herzton.getByRole("button", { name: de["lernziele.bearbeiten"] }).click();
  const felder = dialog.locator("li.ziel-bearbeiten");
  await felder.getByRole("textbox", { name: de["lernziele.erkennbar_feld"] }).fill("Du beschreibst einen Herzton.");
  await felder.getByRole("checkbox", { name: de["lernziele.aufgabe"] }).check();
  await felder.getByRole("button", { name: de["karten.speichern"] }).click();
  await expect(herzton.getByText("Du beschreibst einen Herzton.")).toBeVisible();
  await dialog.screenshot({ path: `${BILDER}/1-neue-session-ohne-thema.png` });

  // Ohne Schwerpunkt geht es weiter, weil Lernziele gewählt sind.
  const gestartet = page.waitForResponse((r) => r.url().endsWith("/api/sessions") && r.request().method() === "POST");
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] }).click();
  const ablenkung = page.getByRole("dialog", { name: de["ablenkung.titel"] });
  await ablenkung.getByRole("button", { name: de["ablenkung.trotzdem"] }).click();
  const session = sessionSchema.parse(await (await gestartet).json());
  expect(session).toMatchObject({ themaId: null, name: "Klappenfehler einteilen", dokumentIds: [dokumentId] });

  const lernziele = inhaltEintragSchema
    .array()
    .parse(await (await page.request.get("/api/inhalte/lernziele")).json());
  expect(lernziele).toMatchObject([
    { titel: "Klappenfehler einteilen", themaId: null, sessionId: session.id, lernziel: { kurznummer: "L1" } },
    { titel: "einen Herzton beschreiben", themaId: null, sessionId: session.id, lernziel: { kurznummer: "L2" } },
  ]);
  const l2 = lernziele[1]?.id ?? "";
  const gespeichert = lernzielSchema.parse(await (await page.request.patch(`/api/lernziele/${l2}`, { headers: ursprung, data: { selbst: false } })).json());
  expect(gespeichert).toMatchObject({ erkennbarAn: "Du beschreibst einen Herzton.", prioritaet: "hoch", aufgabe: true });
});

// Ticket 681, entschieden am 29.12.2026 vom Gründer: die Beispiel-PDFs auch für Sessions, hier ohne Thema.
test("Neue Session ohne Thema: Beispiel-PDFs hinzufügen, ihre Lernziele liegen ohne Modell bei", async ({ person: { page } }) => {
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.session"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neue_session.titel"] });
  await dialog.getByRole("combobox", { name: de["neue_session.thema"] }).selectOption({ label: de["neue_session.thema_keine"] });
  await dialog.getByRole("button", { name: de["neue_session.hochladen"] }).click();
  await page.getByRole("checkbox", { name: de["probe.waehlen"] }).check();
  if (process.env.TURNED_BILDER) await page.screenshot({ path: `${process.env.TURNED_BILDER}/681-session.png` });
  const angelegt = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/api/probe-pdfs"));
  await page.getByRole("dialog", { name: de["upload.titel"] }).getByRole("button", { name: de["upload.hochladen"], exact: true }).click();
  expect((await angelegt).status()).toBe(201);
  await expect(dialog.getByText(/Brot backen/).first()).toBeVisible();
  await dialog.getByRole("button", { name: de["neue_session.vorschlagen"] }).click();
  await expect(dialog.getByText("Erklären, warum Brot austrocknet oder schimmelt.")).toBeVisible();
});
