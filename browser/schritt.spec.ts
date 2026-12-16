import type { Page, Route } from "@playwright/test";
import { pdfBauen } from "../test/pdf";
import {
  lernzielListeSchema,
  sessionSchema,
  themaSchema,
  type Arbeitsschritt,
  type Fundstellenpruefung,
  type Gespraech,
  type PlanSchritt,
} from "../src/shared/schemas";
import { de, expect, test } from "./fixtures";

// Ticket 13: ein Schritt mit Erklärung. Turny ist im Browser-Test nicht erreichbar: Plan, Gespräch und Turnys Antwort
// liefern abgefangene Antworten. Das Dokument und den Viewer liefert der echte Server.

const ursprung = () => ({ origin: process.env.TURNED_BROWSER_URL ?? "" });

/** Drei Seiten, der Beleg zeigt auf die letzte. So muss der Viewer wirklich an die Seite springen. */
const SKRIPT = pdfBauen([
  { zeilen: ["Einleitung", "Kreislauf und Herz"] },
  { zeilen: ["Therapie", "Diuretika und ACE-Hemmer"] },
  { zeilen: ["Nachlast", "ACE-Hemmer senken die Nachlast."] },
]);

/** Ticket 126: der erste Satz von Seite 3 im gespeicherten Seitentext, wie ihn der geöffnete Beleg zeigt. */
const AUSSCHNITT_S3 = "„Nachlast ACE-Hemmer senken die Nachlast.“";

const FRAGE = "Wie gut kannst du „Der Kreislauf“ schon? Welche Unterthemen sitzen besser, welche schlechter?";
const ERKLAERUNG =
  "Danke für deine Vermutung, sie wird nicht bewertet. ACE-Hemmer senken die Nachlast. [D1 S. 3] " +
  "Das Herz pumpt dann gegen weniger Druck.\n\n<frage>Gib in eigenen Worten wieder, was die Nachlast ist.</frage>";

/** Thema mit Lernziel und dem Skript als Dokument, über die API. Wartet, bis das Skript eingelesen ist. */
async function themaMitSkript(page: Page, pdf: Uint8Array = SKRIPT): Promise<string> {
  const thema = themaSchema.parse(
    await (await page.request.post("/api/themen", { headers: ursprung(), data: { name: "Herzinsuffizienz" } })).json(),
  );
  lernzielListeSchema.parse(
    await (
      await page.request.post(`/api/themen/${thema.id}/lernziele`, {
        headers: ursprung(),
        data: { lernziele: [{ wortlaut: "den Kreislauf beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] }] },
      })
    ).json(),
  );
  const upload = await page.request.post(`/api/themen/${thema.id}/dokumente`, {
    headers: ursprung(),
    multipart: { datei: { name: "skript.pdf", mimeType: "application/pdf", buffer: Buffer.from(pdf) }, nichtVertraulich: "true" },
  });
  const { id } = (await upload.json()) as { id: string };
  await expect
    .poll(async () => ((await (await page.request.get(`/api/dokumente/${id}`)).json()) as { dokument: { status: string } }).dokument.status, {
      timeout: 15_000,
    })
    .toBe("bereit");
  await page.reload();
  return id;
}

/**
 * Fängt Plan, Gespräch und Turnys Antwort ab. Vor der ersten Antwort wartet Turny auf die Einschätzung, danach hat er
 * einen Denkschritt erklärt. Gibt die Eingaben der Person an POST /turny zurück.
 */
async function turnyAbfangen(
  page: Page,
  dokumentId: string,
  erklaerung = ERKLAERUNG,
  fundstellen?: Fundstellenpruefung[],
  arbeitsschritte?: Arbeitsschritt[],
): Promise<unknown[]> {
  const eingaben: unknown[] = [];
  await page.route("**/api/sessions/*/plan", async (route) => {
    const gelesen = sessionSchema.parse(
      await (await route.fetch({ method: "GET", url: route.request().url().replace(/\/plan$/, "") })).json(),
    );
    const plan: PlanSchritt[] = [{ nr: 1, name: "Der Kreislauf", status: "laeuft", voraussetzungen: [], lernziele: [] }];
    await route.fulfill({ status: 201, json: { ...gelesen, plan } });
  });
  const dokumente: Gespraech["dokumente"] = [{ kurz: "D1", id: dokumentId, dateiname: "skript.pdf", art: "pdf" }];
  const zeit = new Date().toISOString();
  await page.route("**/api/sessions/*/gespraech", async (route: Route) => {
    const gespraech: Gespraech =
      eingaben.length === 0
        ? { nachrichten: [], offen: { art: "einschaetzung", text: FRAGE }, dokumente, bewertungen: [], grobfragen: [], hinweise: [] }
        : {
            nachrichten: [
              { id: crypto.randomUUID(), rolle: "turny", text: `<frage>${FRAGE}</frage>`, sicherheit: null, zeitpunkt: zeit },
              { id: crypto.randomUUID(), rolle: "person", text: "Den Kreislauf grob.", sicherheit: 70, zeitpunkt: zeit },
              {
                id: crypto.randomUUID(),
                rolle: "turny",
                text: erklaerung,
                sicherheit: null,
                zeitpunkt: zeit,
                ...(fundstellen && { fundstellen }),
                ...(arbeitsschritte && { arbeitsschritte }),
              },
            ],
            offen: { art: "erklaerung", text: "Gib in eigenen Worten wieder, was die Nachlast ist." },
            dokumente,
            bewertungen: [],
            grobfragen: [], hinweise: [],
          };
    await route.fulfill({ json: gespraech });
  });
  await page.route("**/api/sessions/*/turny", async (route) => {
    eingaben.push(route.request().postDataJSON());
    const fertig = { art: "fertig", nachricht: { id: crypto.randomUUID(), rolle: "turny", text: erklaerung, zeitpunkt: zeit } };
    await route.fulfill({
      headers: { "content-type": "text/event-stream" },
      body: `event: stueck\ndata: ${JSON.stringify({ art: "stueck", text: erklaerung })}\n\nevent: fertig\ndata: ${JSON.stringify(fertig)}\n\n`,
    });
  });
  return eingaben;
}

/** "Neue Session" mit dem Thema, Plan erstellen, Ablenkungs-Hinweis trotzdem starten. */
async function sessionStarten(page: Page) {
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.session"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neue_session.titel"] });
  await dialog.getByRole("combobox", { name: de["neue_session.thema"] }).selectOption({ label: "Herzinsuffizienz" });
  await expect(dialog.getByText("1 Lernziele gewählt · 12 min")).toBeVisible();
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] }).click();
  await page.getByRole("dialog", { name: de["ablenkung.titel"] }).getByRole("button", { name: de["ablenkung.trotzdem"] }).click();
}

test("Einschätzung mit Sicherheit, dann Belege mit Seite, Klick klappt Dokument und Ausschnitt auf, Ausschnitt öffnet den Viewer", async ({
  person: { page },
}) => {
  const dokumentId = await themaMitSkript(page);
  const eingaben = await turnyAbfangen(page, dokumentId);
  await sessionStarten(page);

  const zug = page.getByRole("tabpanel");
  await expect(zug.getByText(de["schritt.format.einschaetzung"])).toBeVisible();
  await expect(zug.getByText(FRAGE)).toBeVisible();
  await expect(zug.getByRole("button", { name: de["schritt.neu_fuer_mich"] })).toBeVisible();
  await zug.getByRole("slider", { name: de["schritt.sicherheit"] }).fill("4");
  await zug.getByRole("textbox", { name: de["schritt.eingabe"] }).fill("Den Kreislauf grob.");
  await zug.getByRole("button", { name: de["schritt.senden"] }).click();

  const gespraech = page.getByRole("region", { name: de["schritt.gespraech"] });
  await expect(gespraech.getByText("70 % sicher")).toBeVisible();
  expect(eingaben).toEqual([{ text: "Den Kreislauf grob.", sicherheit: 70, neuFuerMich: false }]);
  // Die Frage steht im Bereich "Deine Antwort", nicht im Gespräch.
  await expect(zug.getByText("Gib in eigenen Worten wieder, was die Nachlast ist.")).toBeVisible();
  await expect(zug.getByText(de["schritt.format.frei"])).toBeVisible();
  await expect(gespraech.getByText("Gib in eigenen Worten wieder")).toHaveCount(0);
  await expect(gespraech.getByText("[D1 S. 3]")).toHaveCount(0);

  // Ticket 126: Geschlossen zeigt der Beleg nur die Seite. Ein Klick klappt ihn im Text auf, mit Dokumentname und dem
  // ersten Satz der Seite aus dem gespeicherten Seitentext. Erst der Ausschnitt öffnet das Dokument.
  const beleg = gespraech.getByRole("button", { name: "S. 3", exact: true });
  await expect(beleg).toHaveAttribute("title", de["schritt.beleg"]);
  await expect(beleg).toHaveAttribute("aria-expanded", "false");
  await beleg.click();

  await expect(beleg).toHaveAttribute("aria-expanded", "true");
  await expect(gespraech.getByText("skript", { exact: true })).toBeVisible();
  const ausschnitt = gespraech.getByRole("button", { name: AUSSCHNITT_S3 });
  await expect(ausschnitt).toBeVisible();
  await expect(page.getByRole("tab", { name: de["schritt.reiter.viewer"], exact: true })).toHaveAttribute("aria-selected", "false");
  await ausschnitt.click();

  await expect(page.getByRole("tab", { name: de["schritt.reiter.viewer"], exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel").getByRole("heading", { name: "skript.pdf", exact: true })).toBeVisible();
  await expect(page.getByText("skript.pdf · S. 3 / 3 · Fundstellen gelb")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("tabpanel").getByText("ACE-Hemmer senken die Nachlast.")).toBeInViewport();
});

// Ticket 77: Turnys Arbeitsschritte stehen eingeklappt an seiner Antwort. Ob sie offen sind, hält nur die Ansicht
// fest, darum sind sie nach neuem Laden wieder zu.
test("Arbeitsschritte an der Antwort: eingeklappt, ein Klick klappt Suche und Seiten lesen auf", async ({
  person: { page },
}) => {
  const dokumentId = await themaMitSkript(page);
  const schritte: Arbeitsschritt[] = [
    { art: "suche", anfrage: "Nachlast", treffer: 1 },
    { art: "seiten", dokument: "D1", von: 3, bis: 3 },
  ];
  await turnyAbfangen(page, dokumentId, ERKLAERUNG, undefined, schritte);
  await sessionStarten(page);
  await page.getByRole("tabpanel").getByRole("button", { name: de["schritt.neu_fuer_mich"] }).click();

  const gespraech = page.getByRole("region", { name: de["schritt.gespraech"] });
  const zeile = gespraech.getByRole("button", { name: /Was Turny tat \(2\)/ });
  await expect(zeile).toHaveAttribute("aria-expanded", "false");
  await expect(gespraech.getByText("Suche „Nachlast“: 1 Treffer")).toHaveCount(0);
  await zeile.click();

  await expect(zeile).toHaveAttribute("aria-expanded", "true");
  await expect(gespraech.getByText("Suche „Nachlast“: 1 Treffer")).toBeVisible();
  await expect(gespraech.getByText("Seiten lesen: skript.pdf, S. 3")).toBeVisible();
});

// Ticket 130: Die Marke trägt ein Zitat. Der geöffnete Beleg zeigt den Satz mit dem Zitat, nicht den ersten Satz der
// Seite. Der Ausschnitt öffnet das PDF und markiert das Zitat gelb wie einen Suchtreffer.

/** Eine Seite, deren erster Satz nicht der belegte ist. */
const SKRIPT_ZITAT = pdfBauen([{ zeilen: ["Nachlast", "Die Vorlast haengt am Volumen.", "ACE-Hemmer senken die Nachlast deutlich."] }]);
const ERKLAERUNG_ZITAT =
  'Danke für deine Vermutung, sie wird nicht bewertet. ACE-Hemmer senken die Nachlast. [D1 S. 1 "SENKEN die Nachlast"]\n\n' +
  "<frage>Gib in eigenen Worten wieder, was die Nachlast ist.</frage>";

test("Marke mit Zitat: der Beleg zeigt den Satz mit dem Zitat, der Ausschnitt markiert das Zitat im PDF gelb", async ({
  person: { page },
}) => {
  const dokumentId = await themaMitSkript(page, SKRIPT_ZITAT);
  await turnyAbfangen(page, dokumentId, ERKLAERUNG_ZITAT);
  await sessionStarten(page);
  await page.getByRole("tabpanel").getByRole("button", { name: de["schritt.neu_fuer_mich"] }).click();

  const gespraech = page.getByRole("region", { name: de["schritt.gespraech"] });
  await expect(gespraech.getByText("ACE-Hemmer senken die Nachlast.")).toBeVisible();
  await expect(gespraech.getByText(/SENKEN/)).toHaveCount(0);
  await gespraech.getByRole("button", { name: "S. 1", exact: true }).click();
  const ausschnitt = gespraech.getByRole("button", { name: "„ACE-Hemmer senken die Nachlast deutlich.“" });
  await expect(ausschnitt).toBeVisible();
  await ausschnitt.click();

  await expect(page.getByRole("tab", { name: de["schritt.reiter.viewer"], exact: true })).toHaveAttribute("aria-selected", "true");
  const fundstelle = page.getByRole("tabpanel").locator(".fundstelle");
  await expect(fundstelle).toHaveCount(1, { timeout: 15_000 });
  await expect(fundstelle).toHaveCSS("background-color", "rgb(253, 240, 184)");
  // Wo das Zitat im Text-Layer steht, misst der Browser selbst: ein Range über "senken die Nachlast" in seiner Zeile.
  const zeile = "ACE-Hemmer senken die Nachlast deutlich.";
  const wort = await page.locator(".textLayer span", { hasText: zeile }).evaluate((span) => {
    const knoten = span.firstChild;
    if (!knoten) throw new Error("Zeile ohne Text");
    const bereich = document.createRange();
    bereich.setStart(knoten, "ACE-Hemmer ".length);
    bereich.setEnd(knoten, "ACE-Hemmer senken die Nachlast".length);
    const r = bereich.getBoundingClientRect();
    return { links: r.left, rechts: r.right, oben: r.top, unten: r.bottom };
  });
  const f = await fundstelle.boundingBox();
  if (!f) throw new Error("Fundstelle ohne Fläche");
  expect(Math.abs(f.x - wort.links)).toBeLessThanOrEqual(2);
  expect(Math.abs(f.x + f.width - wort.rechts)).toBeLessThanOrEqual(2);
  expect(f.y).toBeGreaterThanOrEqual(wort.oben - 4);
  expect(f.y + f.height).toBeLessThanOrEqual(wort.unten + 4);
});

// Ticket 139: Eine Marke gilt nur in ihrer Zeile. Die Rohtexte stammen wörtlich aus dem Probelauf vom 13.12.2026,
// Turn 18 und Turn 25.
const TURN_18 =
  "Bei der Tonsillotomie (TT) wird die Tonsille nur teilweise entfernt. [D1 S. 15 Z3]\n\nBitte gib das in deinen eigenen Worten wieder.\n\n<frage>Was wird bei der Tonsillotomie (TT) entfernt?</frage>";
const TURN_25 =
  "Für ein Kind mit obstruktiver Schlafapnoe sind beide Verfahren gleich wirksam gegen die Apnoe: [D1 S. 15 Z5] Der Therapieerfolg von Tonsillotomie und Tonsillektomie ist gleich. Die Tonsillotomie hat Vorteile: weniger Schmerzen [Z6], weniger Nachblutungen [Z7] und weniger Langzeit-Komplikationen [Z8]. Die Tonsillektomie führt seltener zu einer Re-Operation [Z9], besonders bei Kindern unter 3 Jahren.\n\nKannst du das in deinen eigenen Worten wiedergeben oder den nächsten Denkschritt selbst ableiten?\n\n<frage>Kannst du den Denkschritt in deinen eigenen Worten wiedergeben oder den nächsten selbst ableiten?</frage>";

test("Turn 18: Die Marke hinter der Aussage setzt den Knopf an die Aussage, der Satz im nächsten Absatz hat keinen", async ({
  person: { page },
}) => {
  const dokumentId = await themaMitSkript(page, SKRIPT_ZITAT);
  await turnyAbfangen(page, dokumentId, TURN_18);
  await sessionStarten(page);
  await page.getByRole("tabpanel").getByRole("button", { name: de["schritt.neu_fuer_mich"] }).click();

  const gespraech = page.getByRole("region", { name: de["schritt.gespraech"] });
  const aussage = gespraech.locator("span", { hasText: "nur teilweise entfernt." }).last();
  await expect(aussage.getByRole("button", { name: "S. 15", exact: true })).toBeVisible();
  expect(await aussage.evaluate((s) => s.textContent.trim())).toBe(
    "Bei der Tonsillotomie (TT) wird die Tonsille nur teilweise entfernt. S. 15",
  );
  const bitte = gespraech.locator("span", { hasText: "Bitte gib das in deinen eigenen Worten wieder." }).last();
  await expect(bitte.getByRole("button")).toHaveCount(0);
  await expect(gespraech.getByRole("button", { name: "S. 15", exact: true })).toHaveCount(1);
  // Der Absatz bleibt: Der zweite Satz steht tiefer als der Knopf, nicht in dessen Zeile.
  const knopf = await aussage.getByRole("button").boundingBox();
  const wort = await bitte.evaluate((s) => {
    const bereich = document.createRange();
    const knoten = [...s.childNodes].find((k) => k.textContent?.includes("Bitte"));
    if (!knoten) throw new Error("Satz ohne Text");
    bereich.selectNodeContents(knoten);
    return bereich.getBoundingClientRect().top;
  });
  expect(wort).toBeGreaterThan((knopf?.y ?? 0) + (knopf?.height ?? 0));
});

test("Turn 25: Jede Kurzform hat ihren Knopf hinter ihrem Teil, ohne Marke davor heisst er Stelle unklar", async ({
  person: { page },
}) => {
  const dokumentId = await themaMitSkript(page, SKRIPT_ZITAT);
  await turnyAbfangen(page, dokumentId, TURN_25);
  await sessionStarten(page);
  await page.getByRole("tabpanel").getByRole("button", { name: de["schritt.neu_fuer_mich"] }).click();

  const gespraech = page.getByRole("region", { name: de["schritt.gespraech"] });
  await expect(gespraech.getByRole("button", { name: "S. 15", exact: true })).toHaveCount(5);
  await expect(gespraech.getByText(/\[Z\d/)).toHaveCount(0);
  const schmerzen = gespraech.locator("span", { hasText: "weniger Schmerzen" }).last();
  expect(await schmerzen.evaluate((s) => s.textContent.trim())).toBe("Die Tonsillotomie hat Vorteile: weniger Schmerzen S. 15");
  const zusatz = gespraech.locator("span", { hasText: "besonders bei Kindern unter 3 Jahren." }).last();
  await expect(zusatz.getByRole("button")).toHaveCount(0);
});

test("Kurzform ohne Marke davor: Die Person sieht Stelle unklar statt [Z6]", async ({ person: { page } }) => {
  const dokumentId = await themaMitSkript(page, SKRIPT_ZITAT);
  await turnyAbfangen(page, dokumentId, "Die Tonsillotomie macht weniger Schmerzen [Z6], sagt die Folie.\n\n<frage>Was folgt daraus?</frage>");
  await sessionStarten(page);
  await page.getByRole("tabpanel").getByRole("button", { name: de["schritt.neu_fuer_mich"] }).click();

  const gespraech = page.getByRole("region", { name: de["schritt.gespraech"] });
  const aussage = gespraech.locator("span", { hasText: "weniger Schmerzen" }).last();
  await expect(aussage.getByRole("button", { name: de["schritt.beleg.unklar"] })).toBeDisabled();
  await expect(gespraech.getByText("[Z6]")).toHaveCount(0);
});

// Ticket 132: Die Marke nennt Zeilen und steht vor der Aussage. Der Knopf steht trotzdem hinter der Aussage. Der
// geöffnete Beleg zeigt den Text der Zeilen, der Ausschnitt markiert genau diese Zeilen im PDF gelb. Zeilen, die es nicht
// gibt, zeigen "Stelle unklar": sofort mit dem Urteil der Quellenprüfung, ohne Urteil nach dem Öffnen.
const ERKLAERUNG_ZEILEN =
  "Danke für deine Vermutung, sie wird nicht bewertet. [D1 S. 1 Z3] ACE-Hemmer senken die Nachlast. " +
  "[D1 S. 1 Z9] Die Vorlast hängt am Volumen. [D1 S. 1 Z7-8] Das Herz pumpt leichter.\n\n" +
  "<frage>Gib in eigenen Worten wieder, was die Nachlast ist.</frage>";

test("Marke mit Zeilen vor der Aussage: Knopf dahinter, Text der Zeilen sichtbar, Klick markiert die Zeilen gelb", async ({
  person: { page },
}) => {
  const dokumentId = await themaMitSkript(page, SKRIPT_ZITAT);
  await turnyAbfangen(page, dokumentId, ERKLAERUNG_ZEILEN, [
    { urteil: "gestuetzt", stelle: null },
    { urteil: "stelle_unklar", stelle: null },
  ]);
  await sessionStarten(page);
  await page.getByRole("tabpanel").getByRole("button", { name: de["schritt.neu_fuer_mich"] }).click();

  const gespraech = page.getByRole("region", { name: de["schritt.gespraech"] });
  await expect(gespraech.getByText(/Z3|Z9/)).toHaveCount(0);
  // Der Knopf steht hinter der Aussage, die auf die Marke folgt.
  const aussage = gespraech.locator("span", { hasText: "ACE-Hemmer senken die Nachlast." }).last();
  await expect(aussage.getByRole("button", { name: "S. 1", exact: true })).toBeVisible();
  expect(await aussage.evaluate((s) => s.textContent.trim())).toBe("ACE-Hemmer senken die Nachlast. S. 1");
  // Zeile 9 gibt es nicht. Die Quellenprüfung meldet es, der Knopf heisst sofort "Stelle unklar".
  const unklar = gespraech.locator("span", { hasText: "Die Vorlast hängt am Volumen." }).last();
  await expect(unklar.getByRole("button", { name: de["schritt.beleg.unklar"] })).toBeDisabled();
  // Ohne Urteil erkennt der Knopf es, sobald der Server die Zeilen nicht findet.
  const ohneUrteil = gespraech.locator("span", { hasText: "Das Herz pumpt leichter." }).last();
  await ohneUrteil.getByRole("button", { name: "S. 1", exact: true }).click();
  await expect(ohneUrteil.getByRole("button", { name: de["schritt.beleg.unklar"] })).toBeVisible();

  await aussage.getByRole("button", { name: "S. 1", exact: true }).click();
  const ausschnitt = gespraech.getByRole("button", { name: "„ACE-Hemmer senken die Nachlast deutlich.“" });
  await expect(ausschnitt).toBeVisible();
  await ausschnitt.click();

  await expect(page.getByRole("tab", { name: de["schritt.reiter.viewer"], exact: true })).toHaveAttribute("aria-selected", "true");
  const fundstelle = page.getByRole("tabpanel").locator(".fundstelle");
  await expect(fundstelle).toHaveCount(1, { timeout: 15_000 });
  await expect(fundstelle).toHaveCSS("background-color", "rgb(253, 240, 184)");
  // Gelb ist genau Zeile 3, so wie der Browser sie im Text-Layer misst.
  const zeile = await page.locator(".textLayer span", { hasText: "ACE-Hemmer senken die Nachlast deutlich." }).evaluate((span) => {
    const knoten = span.firstChild;
    if (!knoten?.textContent) throw new Error("Zeile ohne Text");
    const bereich = document.createRange();
    bereich.setStart(knoten, 0);
    bereich.setEnd(knoten, knoten.textContent.length);
    const r = bereich.getBoundingClientRect();
    return { links: r.left, rechts: r.right, oben: r.top, unten: r.bottom };
  });
  const f = await fundstelle.boundingBox();
  if (!f) throw new Error("Fundstelle ohne Fläche");
  expect(Math.abs(f.x - zeile.links)).toBeLessThanOrEqual(2);
  expect(Math.abs(f.x + f.width - zeile.rechts)).toBeLessThanOrEqual(2);
  expect(f.y).toBeGreaterThanOrEqual(zeile.oben - 4);
  expect(f.y + f.height).toBeLessThanOrEqual(zeile.unten + 4);
});

test("Neu für mich schickt die Einschätzung ohne Sicherheit ab", async ({ person: { page } }) => {
  const dokumentId = await themaMitSkript(page);
  const eingaben = await turnyAbfangen(page, dokumentId);
  await sessionStarten(page);

  await page.getByRole("tabpanel").getByRole("button", { name: de["schritt.neu_fuer_mich"] }).click();

  await expect(page.getByRole("region", { name: de["schritt.gespraech"] }).getByRole("button", { name: "S. 3", exact: true })).toBeVisible();
  expect(eingaben).toEqual([{ text: de["schritt.neu_fuer_mich"], sicherheit: null, neuFuerMich: true }]);
});

// Ticket 15: Fällt eine Lernzielfrage durch die Prüfung, schickt der Server "neu" und Turny beginnt von vorn. Die Person
// sieht danach nur den zweiten Anlauf.
test("nach neu verschwindet der erste Anlauf aus dem Gespräch", async ({ person: { page } }) => {
  const dokumentId = await themaMitSkript(page);
  const eingaben = await turnyAbfangen(page, dokumentId);
  const ERSTER = "Erster Anlauf, gleich verworfen.";
  const text = "Gut wiedergegeben. ACE-Hemmer senken die Nachlast. [D1 S. 3]\n\n<frage>Was ändert sich für das Herz?</frage>";
  await page.route("**/api/sessions/*/turny", async (route) => {
    eingaben.push(route.request().postDataJSON());
    const ereignisse = [
      { art: "stueck", text: ERSTER },
      { art: "neu" },
      { art: "stueck", text },
      { art: "fertig", nachricht: { id: crypto.randomUUID(), rolle: "turny", text, zeitpunkt: new Date().toISOString() } },
    ];
    await route.fulfill({
      headers: { "content-type": "text/event-stream" },
      body: ereignisse.map((e) => `event: ${e.art}\ndata: ${JSON.stringify(e)}\n\n`).join(""),
    });
  });
  // Nach Turnys Antwort lädt die Oberfläche das Gespräch neu. Bis zur Freigabe steht im Gespräch, was gestreamt kam.
  let freigeben = () => {};
  const freigabe = new Promise<void>((erfuellen) => {
    freigeben = erfuellen;
  });
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    if (eingaben.length > 0) await freigabe;
    await route.fallback();
  });
  await sessionStarten(page);

  const zug = page.getByRole("tabpanel");
  await zug.getByRole("textbox", { name: de["schritt.eingabe"] }).fill("Den Kreislauf grob.");
  await zug.getByRole("button", { name: de["schritt.senden"] }).click();

  const gespraech = page.getByRole("region", { name: de["schritt.gespraech"] });
  await expect(gespraech.getByText("Gut wiedergegeben.")).toBeVisible();
  await expect(gespraech.getByText(ERSTER)).toHaveCount(0);
  freigeben();
});

// Ticket 15: Die Antwort auf eine Lernzielfrage geht mit der Sicherheit ab, die Bewertung kommt erst danach.
test("die Lernzielfrage fragt die Sicherheit zusammen mit der Antwort ab", async ({ person: { page } }) => {
  const dokumentId = await themaMitSkript(page);
  const eingaben = await turnyAbfangen(page, dokumentId);
  const frage = "Ein Patient nimmt neu einen ACE-Hemmer. Was ändert sich für sein Herz?";
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const dokumente: Gespraech["dokumente"] = [{ kurz: "D1", id: dokumentId, dateiname: "skript.pdf", art: "pdf" }];
    const gespraech: Gespraech = { nachrichten: [], offen: { art: "lernzielfrage", text: frage }, dokumente, bewertungen: [], grobfragen: [], hinweise: [] };
    await route.fulfill({ json: gespraech });
  });
  await sessionStarten(page);

  const zug = page.getByRole("tabpanel");
  await expect(zug.getByText(frage)).toBeVisible();
  await expect(zug.getByText(de["schritt.format.frei"])).toBeVisible();
  await expect(zug.getByText(de["schritt.wie_sicher"])).toBeVisible();
  await expect(zug.getByRole("button", { name: de["schritt.weiss_nicht"] })).toBeVisible();
  await zug.getByRole("slider", { name: de["schritt.sicherheit"] }).fill("5");
  await zug.getByRole("textbox", { name: de["schritt.eingabe"] }).fill("Weniger Nachlast.");
  await zug.getByRole("button", { name: de["schritt.senden"] }).click();

  await expect.poll(() => eingaben).toEqual([{ text: "Weniger Nachlast.", sicherheit: 90, neuFuerMich: false }]);
});

// Ticket 16: Nach der Antwort auf eine Lernzielfrage steht die Bewertung als Karte unter der Antwort, wie im Mockup.
// Den Kasten mit Ergebnis, Stand, XP und Punkten sieht die Person erst, wenn der Versuch abgeschlossen ist.
test("die Bewertung steht als Karte unter der Antwort, nach einer richtigen Antwort mit Punkten, Fundstelle und Meldung", async ({
  person: { page },
}) => {
  const dokumentId = await themaMitSkript(page);
  await turnyAbfangen(page, dokumentId);
  const zeit = new Date().toISOString();
  const falsch = crypto.randomUUID();
  const richtig = crypto.randomUUID();
  const versuchId = crypto.randomUUID();
  const meldungen: string[] = [];
  await page.route("**/api/versuche/*/loesung-falsch", async (route) => {
    meldungen.push(route.request().url());
    await route.fulfill({ status: 204 });
  });
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const gespraech: Gespraech = {
      nachrichten: [
        { id: falsch, rolle: "person", text: "ACE-Hemmer erhöhen die Nachlast.", sicherheit: 70, zeitpunkt: zeit },
        { id: richtig, rolle: "person", text: "Die Nachlast sinkt.", sicherheit: 70, zeitpunkt: zeit },
      ],
      offen: null,
      dokumente: [{ kurz: "D1", id: dokumentId, dateiname: "skript.pdf", art: "pdf" }],
      hinweise: [],
      bewertungen: [
        {
          versuchId,
          nachrichtId: richtig,
          ergebnis: "richtig",
          stand: "unaided",
          xp: 10,
          fehlvorstellung: true,
          wackelig: true,
          punkte: [
            { nr: 1, wortlaut: "ACE-Hemmer senken die Nachlast", urteil: "vorhanden", beleg: { dokument: "D1", seite: 3, zeitmarke: null } },
            { nr: 2, wortlaut: "Das Herz pumpt gegen weniger Druck", urteil: "vorhanden", beleg: null },
          ],
          loesungGemeldet: false,
        },
      ],
      grobfragen: [],
    };
    await route.fulfill({ json: gespraech });
  });
  await sessionStarten(page);

  const gespraech = page.getByRole("region", { name: de["schritt.gespraech"] });
  // Ticket 17: Unter der falschen Antwort steht kein Kasten, der Versuch war dort noch nicht abgeschlossen.
  await expect(gespraech.getByRole("group", { name: de["bewertung.titel"] })).toHaveCount(1);
  const karte = gespraech.getByRole("group", { name: de["bewertung.titel"] });
  await expect(gespraech.getByText("ACE-Hemmer erhöhen die Nachlast.")).toBeVisible();

  await expect(karte.getByText(de["bewertung.ergebnis.richtig"], { exact: true })).toBeVisible();
  await expect(karte.getByText(de["stand.unaided"], { exact: true })).toBeVisible();
  await expect(karte.getByText(de["bewertung.wackelig"])).toBeVisible();
  await expect(karte.getByText(de["bewertung.fehlvorstellung"])).toBeVisible();
  await expect(karte.getByText("+10 XP")).toBeVisible();
  await expect(karte.getByText(de["bewertung.punkte"])).toBeVisible();
  await expect(karte.getByText("ACE-Hemmer senken die Nachlast")).toBeVisible();
  await expect(karte.getByText(de["urteil.vorhanden"], { exact: true })).toHaveCount(2);

  await karte.getByRole("button", { name: de["bewertung.melden"] }).click();
  // Ticket 72: "Lösung scheint falsch" öffnet das Feedback-Fenster mit eigenen Kategorien. Die Quellenprüfung läuft
  // weiter, auch wenn die Person das Fenster schliesst.
  const fenster = page.getByRole("dialog", { name: de["melden.titel.loesung"] });
  for (const k of ["bewertung", "musterantwort", "quelle"] as const) {
    await expect(fenster.getByRole("button", { name: de[`melden.kategorie.${k}`] })).toBeVisible();
  }
  await expect(fenster.getByText(de["melden.kontext.loesung"])).toBeVisible();
  await fenster.getByRole("button", { name: de["melden.schliessen"] }).click();
  await expect(fenster).toBeHidden();
  await expect(karte.getByRole("status")).toHaveText(de["bewertung.gemeldet"]);
  expect(meldungen).toEqual([expect.stringContaining(`/api/versuche/${versuchId}/loesung-falsch`)]);

  await karte.getByRole("button", { name: "S. 3", exact: true }).click();
  await karte.getByRole("button", { name: AUSSCHNITT_S3 }).click();
  await expect(page.getByRole("tab", { name: de["schritt.reiter.viewer"], exact: true })).toHaveAttribute("aria-selected", "true");
});

// Ticket 17 und 88: Nach einer falschen Antwort steht der eine Hinweis des Turns als eigene Karte mit seiner Kategorie
// im Gespräch, im Antwortbereich der zweite Anlauf. Schreibt Turny zwei, steht nur der erste da, den der Server zählt.
// Ticket 230: Einen Knopf für Hinweise gibt es nicht mehr, die Person bittet im Text darum.
test("ein Hinweis pro Turn als Karte mit Kategorie, im Antwortbereich der zweite Anlauf und kein Knopf für Hinweise", async ({
  person: { page },
}) => {
  const dokumentId = await themaMitSkript(page);
  await turnyAbfangen(page, dokumentId);
  const zeit = new Date().toISOString();
  const schleife = crypto.randomUUID();
  const zweite = crypto.randomUUID();
  const offeneFrage = "Was macht ein ACE-Hemmer mit der Nachlast?";
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const gespraech: Gespraech = {
      nachrichten: [
        { id: crypto.randomUUID(), rolle: "person", text: "Sie erhöhen die Nachlast.", sicherheit: 70, zeitpunkt: zeit },
        {
          id: schleife,
          rolle: "turny",
          text: `Deine Antwort ist leider nicht korrekt.\n\n<hinweis kategorie="widerspruch">Wenn sie die Nachlast erhöhten, warum entlasten sie dann das Herz?</hinweis>\n<hinweis kategorie="eingrenzen">Was muss das Herz bei jedem Schlag überwinden?</hinweis>\n<frage>${offeneFrage}</frage>`,
          sicherheit: null,
          zeitpunkt: zeit,
        },
        { id: crypto.randomUUID(), rolle: "person", text: "Gib mir einen Anker.", sicherheit: null, zeitpunkt: zeit },
        {
          id: zweite,
          rolle: "turny",
          text: `<hinweis kategorie="anker">Das stand im Skript auf der Seite zur Nachlast. [D1 S. 3]</hinweis>\n<frage>${offeneFrage}</frage>`,
          sicherheit: null,
          zeitpunkt: zeit,
        },
      ],
      offen: { art: "schleife", text: offeneFrage },
      dokumente: [{ kurz: "D1", id: dokumentId, dateiname: "skript.pdf", art: "pdf" }],
      bewertungen: [],
      hinweise: [
        { nachrichtId: schleife, kategorie: "widerspruch" },
        { nachrichtId: zweite, kategorie: "anker" },
      ],
      grobfragen: [],
    };
    await route.fulfill({ json: gespraech });
  });
  await sessionStarten(page);

  const gespraech = page.getByRole("region", { name: de["schritt.gespraech"] });
  const karte = gespraech.getByRole("note").first();
  await expect(karte.getByText("Hinweis · Widerspruch")).toBeVisible();
  await expect(karte.getByText("Wenn sie die Nachlast erhöhten, warum entlasten sie dann das Herz?")).toBeVisible();
  await expect(gespraech.getByRole("note")).toHaveCount(2);
  await expect(gespraech.getByText("Was muss das Herz bei jedem Schlag überwinden?")).toHaveCount(0);
  await expect(gespraech.getByText("Deine Antwort ist leider nicht korrekt.")).toBeVisible();
  const zug = page.getByRole("tabpanel");
  await expect(zug.getByText(offeneFrage)).toBeVisible();
  await expect(zug.getByText(de["schritt.zweiter_anlauf"])).toBeVisible();
  await expect(zug.getByRole("button", { name: /^(Hinweis|Spiegeln|Eingrenzen|Vergleich|Anker|Widerspruch)$/ })).toHaveCount(0);

  const anker = gespraech.getByRole("note").nth(1);
  await expect(anker.getByText("Hinweis · Anker")).toBeVisible();
  await anker.getByRole("button", { name: "S. 3", exact: true }).click();
  await anker.getByRole("button", { name: AUSSCHNITT_S3 }).click();
  await expect(page.getByRole("tab", { name: de["schritt.reiter.viewer"], exact: true })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: de["schritt.reiter.antwort"] }).click();
  await expect(zug.getByText(offeneFrage)).toBeVisible();
});

// Ticket 18: Über der Lernzielfrage steht ihre Eigenschaft. "Anpassen" ändert Ziel, Tiefe, Abfrage-Abstand, Regler und
// Materialtreue der laufenden Session, gespeichert über den echten Server.
test("Eigenschaft über der Frage, Session anpassen speichert Ziel, Tiefe, Regler und Materialtreue", async ({ person: { page } }) => {
  const dokumentId = await themaMitSkript(page);
  await turnyAbfangen(page, dokumentId);
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const dokumente: Gespraech["dokumente"] = [{ kurz: "D1", id: dokumentId, dateiname: "skript.pdf", art: "pdf" }];
    const offen = { art: "lernzielfrage" as const, text: "Wie hängen Vorlast und Nachlast zusammen?", eigenschaften: ["big_picture" as const] };
    await route.fulfill({ json: { nachrichten: [], offen, dokumente, bewertungen: [], hinweise: [], grobfragen: [] } satisfies Gespraech });
  });
  await sessionStarten(page);

  await expect(page.getByRole("tabpanel").getByText(de["schritt.eigenschaft.big_picture"])).toBeVisible();

  const knopf = page.getByRole("button", { name: de["anpassen.knopf"] });
  await expect(knopf).toHaveAttribute("title", de["anpassen.knopf_hilfe"]);
  await knopf.click();
  const dialog = page.getByRole("dialog", { name: de["anpassen.titel"] });
  await expect(dialog.getByText(de["anpassen.ab_naechster"])).toBeVisible();
  await dialog.getByRole("radio", { name: new RegExp(de["neue_session.fokus.anwenden"]) }).click();
  await dialog.getByRole("radio", { name: new RegExp(de["neue_session.tiefe.detail"]) }).click();
  await dialog.getByRole("slider", { name: de["neue_session.regler.transfer"] }).fill("0");
  await expect(dialog.getByRole("slider", { name: de["neue_session.regler.apply"] })).toHaveAttribute("aria-valuetext", de["neue_session.stufe.maximal"]);
  const materialtreue = dialog.getByRole("radiogroup", { name: de["rahmen.materialtreue"] });
  await expect(materialtreue.getByRole("radio", { name: de["rahmen.materialtreue.strikt"] })).toHaveAttribute("aria-checked", "true");
  await materialtreue.getByRole("radio", { name: de["rahmen.materialtreue.normal"] }).click();
  // Ticket 87: Weglassen und Filter auch hier, jedes Feld mit vorausgewähltem Häkchen.
  await dialog.getByText(de["neue_session.weglassen_filter"]).click();
  await dialog.getByRole("textbox", { name: de["rahmen.weglassen"] }).fill("Kinderkardiologie");
  const haekchen = dialog.getByRole("checkbox", { name: de["session.fuer_thema"] });
  await expect(haekchen).toHaveCount(3);
  for (const h of await haekchen.all()) await expect(h).toBeChecked();
  const gespeichert = page.waitForResponse((r) => r.url().endsWith("/einstellungen") && r.request().method() === "PATCH");
  await dialog.getByRole("button", { name: de["anpassen.uebernehmen"] }).click();
  const antwort = await gespeichert;
  expect(antwort.status()).toBe(200);
  await expect(dialog).toHaveCount(0);

  const { id } = sessionSchema.parse(await antwort.json());
  const session = sessionSchema.parse(await (await page.request.get(`/api/sessions/${id}`)).json());
  expect(session).toMatchObject({ fokus: "anwenden", tiefe: "detail", materialtreue: "normal", weglassen: "Kinderkardiologie", regler: { apply: "maximal", transfer: "aus" } });
  const { rahmen } = themaSchema.parse(await (await page.request.get(`/api/themen/${session.themaId ?? ""}`)).json());
  expect(rahmen).toMatchObject({ weglassen: "Kinderkardiologie", materialtreue: "normal" });

  await page.getByRole("button", { name: de["anpassen.knopf"] }).click();
  await expect(page.getByRole("dialog", { name: de["anpassen.titel"] }).getByRole("slider", { name: de["neue_session.regler.transfer"] })).toHaveAttribute(
    "aria-valuetext",
    de["neue_session.stufe.aus"],
  );
});

// Ticket 19 und 110: Nach einer motivationalen Abweichung steht unter der Nachricht der Person die Grobfrage wie im
// Mockup, mit drei Knöpfen und "Weiter". Die Person wählt eine Gruppe. Danach steht an ihrer Stelle Turnys Feinfrage mit
// den Vermutungen als Knöpfen, dem Feld "Etwas anderes" und "Zurück".
test("die Grobfrage nach einer Abweichung: eine Gruppe wählen, Weiter, danach die Feinfrage, Zurück zeigt die Grobfrage wieder", async ({ person: { page } }) => {
  const dokumentId = await themaMitSkript(page);
  await turnyAbfangen(page, dokumentId);
  const zeit = new Date().toISOString();
  const abweichung = crypto.randomUUID();
  const gesendet: { url: string; daten: unknown }[] = [];
  const feinfrage = { text: "Was passt am ehesten?", vermutungen: ["Ich habe Angst, Fehler zu machen", "Es muss perfekt sitzen"] };
  let gewaehlt: Gespraech["grobfragen"][number]["gewaehlt"] = null;
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const gespraech: Gespraech = {
      nachrichten: [{ id: abweichung, rolle: "person", text: "Wozu brauch ich das überhaupt?", sicherheit: null, zeitpunkt: zeit }],
      offen: { art: "einschaetzung", text: FRAGE },
      dokumente: [{ kurz: "D1", id: dokumentId, dateiname: "skript.pdf", art: "pdf" }],
      bewertungen: [],
      hinweise: [],
      grobfragen: [{ nachrichtId: abweichung, gewaehlt, feinfrage: gewaehlt === null ? null : feinfrage, laeuft: false }],
    };
    await route.fulfill({ json: gespraech });
  });
  await page.route("**/api/sessions/*/grobfragen/**", async (route) => {
    gesendet.push({ url: route.request().url(), daten: route.request().postDataJSON() });
    if (route.request().url().endsWith("/zurueck")) {
      gewaehlt = null;
      await route.fulfill({ status: 204 });
      return;
    }
    gewaehlt = "angst";
    const fertig = { art: "fertig", nachricht: { id: abweichung, rolle: "turny", text: feinfrage.text, zeitpunkt: zeit } };
    await route.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: `event: fertig\ndata: ${JSON.stringify(fertig)}\n\n` });
  });
  await sessionStarten(page);

  const karte = page.getByRole("group", { name: de["grobfrage.titel"] });
  await expect(karte.getByText(de["grobfrage.frage"])).toBeVisible();
  await karte.getByRole("button", { name: de["grobfrage.weiter"] }).click();
  await expect(karte.getByRole("status")).toHaveText(de["grobfrage.mindestens_eine"]);
  expect(gesendet).toEqual([]);

  // Eine Wahl: Der zweite Klick ersetzt den ersten.
  await karte.getByRole("button", { name: de["grobfrage.prozess"] }).click();
  await karte.getByRole("button", { name: de["grobfrage.angst"] }).click();
  await expect(karte.getByRole("button", { name: de["grobfrage.prozess"] })).toHaveAttribute("aria-pressed", "false");
  await expect(karte.getByRole("button", { name: de["grobfrage.angst"] })).toHaveAttribute("aria-pressed", "true");
  await karte.getByRole("button", { name: de["grobfrage.weiter"] }).click();

  const fein = page.getByRole("group", { name: de["feinfrage.titel"] });
  await expect(fein.getByText(feinfrage.text)).toBeVisible();
  await expect(fein.getByRole("button", { name: "Es muss perfekt sitzen" })).toBeVisible();
  await expect(fein.getByRole("textbox", { name: de["feinfrage.anderes"] })).toBeVisible();
  await expect(karte).toHaveCount(0);
  expect(gesendet).toEqual([{ url: expect.stringContaining(`/grobfragen/${abweichung}`), daten: { gruppe: "angst" } }]);

  await fein.getByRole("button", { name: de["feinfrage.zurueck"] }).click();
  await expect(karte.getByText(de["grobfrage.frage"])).toBeVisible();
  // Die offene Frage bleibt im Antwortbereich.
  await expect(page.getByText(FRAGE)).toBeVisible();
});

test("S3 Nr. 3: die Quellenprüfung kennzeichnet andere Seite und nicht gestützt hinter dem Beleg", async ({ person: { page } }) => {
  const dokumentId = await themaMitSkript(page);
  await turnyAbfangen(page, dokumentId);
  const zeit = new Date().toISOString();
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const gespraech: Gespraech = {
      nachrichten: [
        {
          id: crypto.randomUUID(),
          rolle: "turny",
          // Der erste Fakt steht auf Seite 3, Turny nennt Seite 2. Der zweite steht nicht im Skript.
          text:
            "ACE-Hemmer senken die Nachlast. [D1 S. 2] Knopfbatterien verursachen eine Kolliquationsnekrose. [D1 S. 1] " +
            "Diuretika gehören zur Therapie. [D1 S. 2]\n\n<frage>Was senkt ein ACE-Hemmer?</frage>",
          sicherheit: null,
          zeitpunkt: zeit,
          fundstellen: [
            { urteil: "andere_seite", stelle: { dokument: "D1", seite: 3, zeitmarke: null } },
            { urteil: "nicht_gestuetzt", stelle: null },
            { urteil: "gestuetzt", stelle: null },
          ],
        },
      ],
      offen: { art: "probe", text: "Was senkt ein ACE-Hemmer?" },
      dokumente: [{ kurz: "D1", id: dokumentId, dateiname: "skript.pdf", art: "pdf" }],
      bewertungen: [],
      hinweise: [],
      grobfragen: [],
    };
    await route.fulfill({ json: gespraech });
  });
  await sessionStarten(page);

  const gespraech = page.getByRole("region", { name: de["schritt.gespraech"] });
  // Turnys Belege bleiben, wie er sie nannte. Dahinter steht, was die Prüfung fand, nur bei einer Abweichung.
  await expect(gespraech.getByRole("button", { name: "S. 2", exact: true })).toHaveCount(2);
  await expect(gespraech.getByText(de["schritt.quelle.nicht_gestuetzt"])).toHaveCount(1);
  await expect(gespraech.getByText(de["schritt.quelle.nicht_gestuetzt"])).toHaveAttribute("title", de["schritt.quelle.nicht_gestuetzt.titel"]);
  const andere = gespraech.getByRole("button", { name: "andere Seite · S. 3" });
  await expect(andere).toHaveCount(1);
  await expect(andere).toHaveAttribute("title", de["schritt.quelle.andere_seite.titel"]);

  // Die andere Seite öffnet das Dokument dort, wo die Aussage steht.
  await andere.click();
  await expect(page.getByRole("tab", { name: de["schritt.reiter.viewer"], exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("skript.pdf · S. 3 / 3 · Fundstellen gelb")).toBeVisible({ timeout: 15_000 });

  // Ticket 126: Mehrere Belege klappen unabhängig auf. Ein Klick auf die Seite im geöffneten Beleg schliesst nur ihn.
  const erster = gespraech.getByRole("button", { name: "S. 2", exact: true }).first();
  const zweiter = gespraech.getByRole("button", { name: "S. 1", exact: true });
  await erster.click();
  await zweiter.click();
  await expect(gespraech.getByRole("button", { name: "„Therapie Diuretika und ACE-Hemmer“" })).toBeVisible();
  await expect(gespraech.getByRole("button", { name: "„Einleitung Kreislauf und Herz“" })).toBeVisible();
  await erster.click();
  await expect(erster).toHaveAttribute("aria-expanded", "false");
  await expect(gespraech.getByRole("button", { name: "„Therapie Diuretika und ACE-Hemmer“" })).toHaveCount(0);
  await expect(gespraech.getByRole("button", { name: "„Einleitung Kreislauf und Herz“" })).toBeVisible();
});

// Ticket 22: Modellwissen steht mit der Marke "Modellwissen, ohne Beleg" hinter der Aussage. Ein Widerspruch im Material
// zeigt beide Fundstellen wie im Mockup, mit dem Vorschlag und der Attrappe "Externe Evidenz suchen".
test("Modellwissen ist gekennzeichnet, ein Widerspruch zeigt beide Fundstellen, die Attrappe zählt den Klick und erklärt ihn", async ({
  person: { page },
}) => {
  const dokumentId = await themaMitSkript(page);
  await turnyAbfangen(page, dokumentId);
  const zeit = new Date().toISOString();
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const gespraech: Gespraech = {
      nachrichten: [
        {
          id: crypto.randomUUID(),
          rolle: "turny",
          text:
            "ACE-Hemmer senken die Nachlast. [D1 S. 3] Sie hemmen das Angiotensin-Converting-Enzym. [Modellwissen] " +
            "Die Seiten 2 und 3 widersprechen sich. Du kannst eine Stelle wählen oder es offen lassen.\n" +
            "<widerspruch>\nDiuretika sind Mittel der ersten Wahl. [D1 S. 2]\nACE-Hemmer sind Mittel der ersten Wahl. [D1 S. 3]\n" +
            "<vorschlag>Schau in der aktuellen Leitlinie nach.</vorschlag>\n</widerspruch>\n<frage>Was senkt ein ACE-Hemmer?</frage>",
          sicherheit: null,
          zeitpunkt: zeit,
          fundstellen: [
            { urteil: "gestuetzt", stelle: null },
            { urteil: "gestuetzt", stelle: null },
            { urteil: "gestuetzt", stelle: null },
          ],
        },
      ],
      offen: { art: "probe", text: "Was senkt ein ACE-Hemmer?" },
      dokumente: [{ kurz: "D1", id: dokumentId, dateiname: "skript.pdf", art: "pdf" }],
      bewertungen: [],
      hinweise: [],
      grobfragen: [],
    };
    await route.fulfill({ json: gespraech });
  });
  const klicks: string[] = [];
  await page.route("**/api/attrappen/*", async (route) => {
    klicks.push(route.request().url());
    await route.fulfill({ status: 201 });
  });
  await sessionStarten(page);

  const gespraech = page.getByRole("region", { name: de["schritt.gespraech"] });
  const modellwissen = gespraech.getByText(de["schritt.modellwissen"], { exact: true });
  await expect(modellwissen).toHaveCount(1);
  await expect(modellwissen).toHaveAttribute("title", de["schritt.modellwissen.titel"]);
  await expect(gespraech.getByText("[Modellwissen]")).toHaveCount(0);

  const karte = gespraech.getByRole("note", { name: de["schritt.widerspruch"] });
  await expect(karte.getByText(de["schritt.widerspruch"])).toBeVisible();
  await expect(karte.getByText("Diuretika sind Mittel der ersten Wahl.")).toBeVisible();
  await expect(karte.getByText("ACE-Hemmer sind Mittel der ersten Wahl.")).toBeVisible();
  await expect(karte.getByText("Schau in der aktuellen Leitlinie nach.")).toBeVisible();
  // Beide Fundstellen öffnen das Dokument an ihrer Seite.
  await karte.getByRole("button", { name: "skript · S. 2" }).click();
  await expect(page.getByText("skript.pdf · S. 2 / 3 · Fundstellen gelb")).toBeVisible({ timeout: 15_000 });
  await expect(karte.getByRole("button", { name: "skript · S. 3" })).toBeVisible();

  await karte.getByRole("button", { name: de["schritt.externe_evidenz"] }).click();
  await expect(karte.getByRole("status")).toContainText(de["attrappe.hinweis"]);
  expect(klicks).toEqual([expect.stringContaining("/api/attrappen/externe_evidenz")]);
});

// Ticket 23: Die Person überspringt die offene Frage mit Gründen, Mehrfachauswahl wie im Mockup. Danach steht im
// Gespräch eine Zeile mit den Gründen, die Frage zählt nicht als Versuch.
test("Überspringen mit Gründen: ohne Grund ein Hinweis, Gründe und anderer Grund gehen an den Server, danach eine Zeile", async ({
  person: { page },
}) => {
  const dokumentId = await themaMitSkript(page);
  await turnyAbfangen(page, dokumentId);
  const zeit = new Date().toISOString();
  const frage = "Ein Patient nimmt neu einen ACE-Hemmer. Was ändert sich für sein Herz?";
  const neueFrage = "Was senkt ein ACE-Hemmer?";
  const gesendet: unknown[] = [];
  const ZEILE = "Frage übersprungen · Grund: Frage ist unklar, Gerade zu schwer, „Zu viele Begriffe“";
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const gespraech: Gespraech = {
      nachrichten:
        gesendet.length === 0
          ? []
          : [
              { id: crypto.randomUUID(), rolle: "person", text: ZEILE, sicherheit: null, zeitpunkt: zeit, uebersprungen: true },
              { id: crypto.randomUUID(), rolle: "turny", text: `Danke, ich frage enger.\n\n<frage>${neueFrage}</frage>`, sicherheit: null, zeitpunkt: zeit },
            ],
      offen: { art: "lernzielfrage", text: gesendet.length === 0 ? frage : neueFrage },
      dokumente: [{ kurz: "D1", id: dokumentId, dateiname: "skript.pdf", art: "pdf" }],
      bewertungen: [],
      hinweise: [],
      grobfragen: [],
    };
    await route.fulfill({ json: gespraech });
  });
  await page.route("**/api/sessions/*/ueberspringen", async (route) => {
    gesendet.push(route.request().postDataJSON());
    const text = `Danke, ich frage enger.\n\n<frage>${neueFrage}</frage>`;
    const fertig = { art: "fertig", nachricht: { id: crypto.randomUUID(), rolle: "turny", text, zeitpunkt: zeit } };
    await route.fulfill({
      headers: { "content-type": "text/event-stream" },
      body: `event: stueck\ndata: ${JSON.stringify({ art: "stueck", text })}\n\nevent: fertig\ndata: ${JSON.stringify(fertig)}\n\n`,
    });
  });
  await sessionStarten(page);

  const zug = page.getByRole("tabpanel");
  await expect(zug.getByText(frage)).toBeVisible();
  const knopf = zug.getByRole("button", { name: de["ueberspringen.knopf"] });
  await expect(knopf).toHaveAttribute("title", de["ueberspringen.knopf_hilfe"]);
  await knopf.click();

  const wahl = zug.getByRole("group", { name: de["ueberspringen.titel"] });
  await expect(wahl.getByText(de["ueberspringen.hilfe"])).toBeVisible();
  // Ohne Grund geht nichts an den Server.
  await wahl.getByRole("button", { name: de["ueberspringen.knopf"], exact: true }).click();
  await expect(wahl.getByRole("status")).toHaveText(de["ueberspringen.ohne_grund"]);
  expect(gesendet).toEqual([]);

  // "Zurück zur Frage" schliesst die Wahl und verwirft sie.
  await wahl.getByRole("button", { name: de["ueberspringen.grund.unklar"] }).click();
  await wahl.getByRole("button", { name: de["ueberspringen.zurueck"] }).click();
  await expect(wahl).toHaveCount(0);
  await knopf.click();
  await expect(wahl.getByRole("button", { name: de["ueberspringen.grund.unklar"] })).toHaveAttribute("aria-pressed", "false");

  await wahl.getByRole("button", { name: de["ueberspringen.grund.unklar"] }).click();
  await wahl.getByRole("button", { name: de["ueberspringen.grund.kann_ich_schon"] }).click();
  await wahl.getByRole("button", { name: de["ueberspringen.grund.zu_schwer"] }).click();
  await wahl.getByRole("button", { name: de["ueberspringen.grund.kann_ich_schon"] }).click();
  await expect(wahl.getByRole("button", { name: de["ueberspringen.grund.kann_ich_schon"] })).toHaveAttribute("aria-pressed", "false");
  await wahl.getByRole("textbox", { name: de["ueberspringen.anderer"] }).fill("Zu viele Begriffe");
  await wahl.getByRole("button", { name: de["ueberspringen.knopf"], exact: true }).click();

  await expect.poll(() => gesendet).toEqual([{ gruende: ["unklar", "zu_schwer"], anderer: "Zu viele Begriffe" }]);
  const gespraech = page.getByRole("region", { name: de["schritt.gespraech"] });
  await expect(gespraech.getByText(`${ZEILE} · ${de["ueberspringen.zaehlt_nicht"]}`)).toBeVisible();
  await expect(gespraech.getByText(de["schritt.du"])).toHaveCount(0);
  await expect(zug.getByText(neueFrage)).toBeVisible();
  await expect(wahl).toHaveCount(0);
});

// Ticket 23: Multiple Choice wie im Mockup: Optionen mit Buchstaben unter der Frage, eine wählbar, dazu das Pflichtfeld
// "Dein Denkweg". Ohne Denkweg geht nichts ab. Die Bewertungskarte nennt zuerst die richtige Option mit Urteil.
test("Multiple Choice: Option wählen, ohne Denkweg ein Hinweis, mit Denkweg geht beides an den Server", async ({ person: { page } }) => {
  const dokumentId = await themaMitSkript(page);
  const eingaben = await turnyAbfangen(page, dokumentId);
  const frage = "Ein Patient nimmt neu einen ACE-Hemmer. Was senkt das Mittel vor allem?";
  const optionen = ["Die Vorlast", "Die Nachlast", "Die Herzfrequenz"];
  const DENKWEG = "Das Herz pumpt gegen weniger Druck, das ist die Nachlast.";
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const dokumente: Gespraech["dokumente"] = [{ kurz: "D1", id: dokumentId, dateiname: "skript.pdf", art: "pdf" }];
    const offen = { art: "lernzielfrage" as const, text: frage, format: "multiple_choice" as const, optionen };
    await route.fulfill({ json: { nachrichten: [], offen, dokumente, bewertungen: [], hinweise: [], grobfragen: [] } satisfies Gespraech });
  });
  await sessionStarten(page);

  const zug = page.getByRole("tabpanel");
  await expect(zug.getByText(frage)).toBeVisible();
  await expect(zug.getByText(de["schritt.format.mc"])).toBeVisible();
  const wahl = zug.getByRole("group", { name: de["schritt.optionen"] });
  await expect(wahl.getByRole("button")).toHaveText(["A Die Vorlast", "B Die Nachlast", "C Die Herzfrequenz"]);
  await wahl.getByRole("button", { name: "A Die Vorlast" }).click();
  await wahl.getByRole("button", { name: "B Die Nachlast" }).click();
  await expect(wahl.getByRole("button", { name: "B Die Nachlast" })).toHaveAttribute("aria-pressed", "true");
  await expect(wahl.getByRole("button", { name: "A Die Vorlast" })).toHaveAttribute("aria-pressed", "false");

  // Mit Option, aber ohne Denkweg: Hinweis statt Antwort.
  await zug.getByRole("button", { name: de["schritt.senden"] }).click();
  await expect(zug.getByRole("status")).toHaveText(de["schritt.denkweg_pflicht"]);
  expect(eingaben).toEqual([]);

  await zug.getByRole("slider", { name: de["schritt.sicherheit"] }).fill("4");
  const denkweg = zug.getByRole("textbox", { name: de["schritt.denkweg"] });
  await expect(denkweg).toHaveAttribute("placeholder", de["schritt.denkweg"]);
  await denkweg.fill(DENKWEG);
  await zug.getByRole("button", { name: de["schritt.senden"] }).click();

  await expect.poll(() => eingaben).toEqual([{ text: DENKWEG, sicherheit: 70, neuFuerMich: false, option: 1 }]);
});

// Ticket 122: Bei offener Multiple-Choice-Frage ist "Dein Denkweg" gesperrt, bis eine Option gewählt ist, und das
// gesperrte Feld sagt, dass zuerst eine Option nötig ist (03-lernablauf.md, "Format"; Ausnahme vom Mockup in
// 00-ueberblick.md). Ohne Option geht nichts an den Server. "Weiss nicht" geht ohne Option.
async function mcOhneWahl(page: Page) {
  const dokumentId = await themaMitSkript(page);
  const eingaben = await turnyAbfangen(page, dokumentId);
  const frage = "Ein Patient nimmt neu einen ACE-Hemmer. Was senkt das Mittel vor allem?";
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const dokumente: Gespraech["dokumente"] = [{ kurz: "D1", id: dokumentId, dateiname: "skript.pdf", art: "pdf" }];
    const offen = { art: "lernzielfrage" as const, text: frage, format: "multiple_choice" as const, optionen: ["Die Vorlast", "Die Nachlast"] };
    await route.fulfill({ json: { nachrichten: [], offen, dokumente, bewertungen: [], hinweise: [], grobfragen: [] } satisfies Gespraech });
  });
  await sessionStarten(page);
  const zug = page.getByRole("tabpanel");
  await expect(zug.getByText(frage)).toBeVisible();
  return { zug, eingaben };
}

test("Multiple Choice: Denkweg gesperrt ohne Option, frei nach Wahl einer Option", async ({ person: { page } }) => {
  const { zug, eingaben } = await mcOhneWahl(page);
  const DENKWEG = "Keine passt ganz, am ehesten sinkt der Druck, gegen den das Herz pumpt.";

  const denkweg = zug.getByRole("textbox", { name: de["schritt.denkweg"] });
  await expect(denkweg).toBeDisabled();
  await expect(denkweg).toHaveAttribute("placeholder", de["schritt.option_pflicht"]);
  await expect(zug.getByRole("button", { name: de["schritt.senden"] })).toBeDisabled();
  expect(eingaben).toEqual([]);

  // Eine Option zu wählen gibt das Feld frei, danach geht die Antwort mit Option ab.
  await zug.getByRole("group", { name: de["schritt.optionen"] }).getByRole("button", { name: "B Die Nachlast" }).click();
  await expect(denkweg).toBeEnabled();
  await expect(denkweg).toHaveAttribute("placeholder", de["schritt.denkweg"]);
  await zug.getByRole("slider", { name: de["schritt.sicherheit"] }).fill("4");
  await denkweg.fill(DENKWEG);
  await zug.getByRole("button", { name: de["schritt.senden"] }).click();
  await expect.poll(() => eingaben).toEqual([{ text: DENKWEG, sicherheit: 70, neuFuerMich: false, option: 1 }]);
});

test("Multiple Choice: Weiss nicht geht ohne gewählte Option an den Server", async ({ person: { page } }) => {
  const { zug, eingaben } = await mcOhneWahl(page);

  await zug.getByRole("button", { name: de["schritt.weiss_nicht"] }).click();
  await expect.poll(() => eingaben).toEqual([{ text: de["schritt.weiss_nicht"], sicherheit: null, neuFuerMich: false, option: null }]);
});

test("Multiple Choice: die Bewertungskarte nennt die richtige Option mit Urteil zur Wahl der Person", async ({ person: { page } }) => {
  const dokumentId = await themaMitSkript(page);
  await turnyAbfangen(page, dokumentId);
  const zeit = new Date().toISOString();
  const antwort = crypto.randomUUID();
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const gespraech: Gespraech = {
      nachrichten: [{ id: antwort, rolle: "person", text: "A · Die Vorlast sinkt.", sicherheit: 70, zeitpunkt: zeit }],
      offen: null,
      dokumente: [{ kurz: "D1", id: dokumentId, dateiname: "skript.pdf", art: "pdf" }],
      hinweise: [],
      bewertungen: [
        {
          versuchId: crypto.randomUUID(),
          nachrichtId: antwort,
          ergebnis: "falsch",
          stand: "wrong",
          xp: 0,
          fehlvorstellung: false,
          wackelig: false,
          option: { optionen: ["Die Vorlast", "Die Nachlast", "Die Herzfrequenz"], richtig: 1, gewaehlt: 0 },
          punkte: [{ nr: 1, wortlaut: "Das Herz pumpt gegen weniger Druck", urteil: "fehlt", beleg: null }],
          loesungGemeldet: false,
        },
      ],
      grobfragen: [],
    };
    await route.fulfill({ json: gespraech });
  });
  await sessionStarten(page);

  const karte = page.getByRole("region", { name: de["schritt.gespraech"] }).getByRole("group", { name: de["bewertung.titel"] });
  const zeilen = karte.locator(".ergebnis-punkt");
  await expect(zeilen).toHaveCount(2);
  await expect(zeilen.first()).toContainText("B · Die Nachlast");
  await expect(zeilen.first()).toContainText(de["urteil.falsch"]);
  await expect(zeilen.nth(1)).toContainText("Das Herz pumpt gegen weniger Druck");
});

// Ticket 120: "Turny fragen" mit Nebenfrage. Die Nebenfrage steht in einem eigenen Feld ausserhalb des Hauptchats.
test("Nebenfrage: Turny fragt zurück, dann antwortet er im eigenen Feld, die offene Frage bleibt", async ({ person: { page } }) => {
  const dokumentId = await themaMitSkript(page);
  await turnyAbfangen(page, dokumentId);
  const frage = "Ein Patient nimmt neu einen ACE-Hemmer. Was ändert sich für sein Herz?";
  const RUECKFRAGE = "Was denkst du selbst: Gegen was pumpt das Herz an?";
  const ANTWORT = 'Ja, mit dem Druck liegst du richtig: Die Nachlast ist der Druck, gegen den das Herz pumpt. [D1 S. 3 "senken die Nachlast"]';
  /** Ticket 130: Die Person sieht die Marke ohne ihr Zitat. */
  const SICHTBAR = "Ja, mit dem Druck liegst du richtig: Die Nachlast ist der Druck, gegen den das Herz pumpt. [D1 S. 3]";
  const nebenfragen: NonNullable<Gespraech["nebenfragen"]> = [];
  const eingaben: unknown[] = [];
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const dokumente: Gespraech["dokumente"] = [{ kurz: "D1", id: dokumentId, dateiname: "skript.pdf", art: "pdf" }];
    const gespraech: Gespraech = {
      nachrichten: [],
      offen: { art: "lernzielfrage", text: frage },
      dokumente,
      bewertungen: [],
      grobfragen: [],
      hinweise: [],
      nebenfragen,
    };
    await route.fulfill({ json: gespraech });
  });
  await page.route("**/api/sessions/*/nebenfragen", async (route) => {
    const { text } = route.request().postDataJSON() as { text: string };
    eingaben.push({ text });
    const letzte = nebenfragen.at(-1);
    let antwort: string;
    if (letzte && letzte.gedanke === null) {
      letzte.gedanke = text;
      letzte.antwort = antwort = ANTWORT;
    } else {
      nebenfragen.push({ id: crypto.randomUUID(), frage: text, rueckfrage: (antwort = RUECKFRAGE), gedanke: null, antwort: null });
    }
    const fertig = { art: "fertig", nachricht: { id: crypto.randomUUID(), rolle: "turny", text: antwort, zeitpunkt: new Date().toISOString() } };
    await route.fulfill({
      headers: { "content-type": "text/event-stream" },
      body: `event: stueck\ndata: ${JSON.stringify({ art: "stueck", text: antwort })}\n\nevent: fertig\ndata: ${JSON.stringify(fertig)}\n\n`,
    });
  });
  await sessionStarten(page);

  const zug = page.getByRole("tabpanel");
  await zug.getByRole("button", { name: de["turny_fragen.knopf"] }).click();
  await page.getByRole("menuitem", { name: de["turny_fragen.nebenfrage"] }).click();
  const feld = page.getByRole("region", { name: de["nebenfrage.titel"] });
  await expect(feld.getByText(de["nebenfrage.ausserhalb"])).toBeVisible();
  await feld.getByRole("textbox", { name: de["nebenfrage.eingabe"] }).fill("Was ist eigentlich die Nachlast?");
  await feld.getByRole("button", { name: de["nebenfrage.fragen"] }).click();
  await expect(feld.getByText(RUECKFRAGE)).toBeVisible();
  await feld.getByRole("textbox", { name: de["nebenfrage.eingabe"] }).fill("Irgendwas mit Druck?");
  await feld.getByRole("button", { name: de["nebenfrage.fragen"] }).click();

  await expect(feld.getByText(SICHTBAR, { exact: true })).toBeVisible();
  await expect(feld.getByText("Was ist eigentlich die Nachlast?")).toBeVisible();
  expect(eingaben).toEqual([{ text: "Was ist eigentlich die Nachlast?" }, { text: "Irgendwas mit Druck?" }]);
  // Ausserhalb des Hauptchats, und die offene Frage bleibt.
  await expect(page.getByRole("region", { name: de["schritt.gespraech"] }).getByText(SICHTBAR)).toHaveCount(0);
  await expect(zug.getByText(frage)).toBeVisible();
});

// Ticket 120: "Turny fragen" → "als Diagramm erklären" öffnet "Visualisieren als …". Das Diagramm steht im Hauptchat.
test("Diagramm: Auswahl der Art, Erzeugen, Turny zeichnet es im Gespräch, die offene Frage bleibt", async ({ person: { page } }) => {
  const dokumentId = await themaMitSkript(page);
  await turnyAbfangen(page, dokumentId);
  const frage = "Ein Patient nimmt neu einen ACE-Hemmer. Was ändert sich für sein Herz?";
  const BITTE = "Visualisiere als Mindmap: Nachlast";
  const TURNY = "Mindmap zu „Nachlast“:\n\n```mermaid\nmindmap\n  root((Nachlast))\n    Druck\n    Herzarbeit\n```\n\nDie Nachlast ist der Druck, gegen den das Herz pumpt. [D1 S. 1]";
  const nachrichten: Gespraech["nachrichten"] = [];
  const eingaben: unknown[] = [];
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const dokumente: Gespraech["dokumente"] = [{ kurz: "D1", id: dokumentId, dateiname: "skript.pdf", art: "pdf" }];
    const gespraech: Gespraech = { nachrichten, offen: { art: "lernzielfrage", text: frage }, dokumente, bewertungen: [], grobfragen: [], hinweise: [] };
    await route.fulfill({ json: gespraech });
  });
  await page.route("**/api/sessions/*/diagramm", async (route) => {
    eingaben.push(route.request().postDataJSON());
    const zeitpunkt = new Date().toISOString();
    nachrichten.push(
      { id: crypto.randomUUID(), rolle: "person", text: BITTE, sicherheit: null, zeitpunkt },
      { id: crypto.randomUUID(), rolle: "turny", text: `${TURNY}\n\n<frage>${frage}</frage>`, sicherheit: null, zeitpunkt },
    );
    const fertig = { art: "fertig", nachricht: { id: crypto.randomUUID(), rolle: "turny", text: TURNY, zeitpunkt } };
    await route.fulfill({
      headers: { "content-type": "text/event-stream" },
      body: `event: stueck\ndata: ${JSON.stringify({ art: "stueck", text: TURNY })}\n\nevent: fertig\ndata: ${JSON.stringify(fertig)}\n\n`,
    });
  });
  await sessionStarten(page);

  const zug = page.getByRole("tabpanel");
  await zug.getByRole("button", { name: de["turny_fragen.knopf"] }).click();
  await page.getByRole("menuitem", { name: de["turny_fragen.diagramm"] }).click();
  const auswahl = page.getByRole("region", { name: de["diagramm.titel"] });
  for (const art of ["ablauf", "mindmap", "sequenz", "einordnen", "zeitstrahl", "zustaende"] as const) {
    await expect(auswahl.getByRole("button", { name: de[`diagramm.art.${art}`] })).toBeVisible();
  }
  await expect(auswahl.getByRole("button", { name: de["diagramm.art.ablauf"] })).toHaveAttribute("aria-pressed", "true");
  await auswahl.getByRole("button", { name: de["diagramm.art.mindmap"] }).click();
  await auswahl.getByRole("textbox").fill("Nachlast");
  await auswahl.getByRole("button", { name: de["diagramm.erzeugen"] }).click();

  const chat = page.getByRole("region", { name: de["schritt.gespraech"] });
  await expect(chat.getByText(BITTE)).toBeVisible();
  await expect(chat.getByRole("img", { name: de["diagramm.bild"] }).locator("svg")).toBeVisible();
  await expect(chat.getByText("```mermaid")).toHaveCount(0);
  await expect(auswahl).toHaveCount(0);
  expect(eingaben).toEqual([{ art: "mindmap", worueber: "Nachlast" }]);
  await expect(zug.getByText(frage)).toBeVisible();
});

// Ticket 120, für Ticket 121: Der Server kann beide Wege von aussen öffnen, mit dem Text der Eingabe vorausgefüllt.
test("von aussen: das Ereignis turny_fragen öffnet Nebenfrage oder Visualisieren mit vorausgefülltem Text", async ({ person: { page } }) => {
  const dokumentId = await themaMitSkript(page);
  await turnyAbfangen(page, dokumentId);
  const frage = "Ein Patient nimmt neu einen ACE-Hemmer. Was ändert sich für sein Herz?";
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const dokumente: Gespraech["dokumente"] = [{ kurz: "D1", id: dokumentId, dateiname: "skript.pdf", art: "pdf" }];
    const gespraech: Gespraech = { nachrichten: [], offen: { art: "lernzielfrage", text: frage }, dokumente, bewertungen: [], grobfragen: [], hinweise: [] };
    await route.fulfill({ json: gespraech });
  });
  const wege = [
    { art: "turny_fragen", weg: "nebenfrage", text: "Was ist eigentlich die Nachlast?" },
    { art: "turny_fragen", weg: "diagramm", text: "Nachlast" },
  ];
  await page.route("**/api/sessions/*/turny", async (route) => {
    const ereignis = wege.shift();
    await route.fulfill({
      headers: { "content-type": "text/event-stream" },
      body: `event: turny_fragen\ndata: ${JSON.stringify(ereignis)}\n\n`,
    });
  });
  await sessionStarten(page);
  const zug = page.getByRole("tabpanel");
  const antwortfeld = zug.getByRole("textbox", { name: de["schritt.eingabe"] });
  const senden = zug.getByRole("button", { name: de["schritt.senden"] });

  await antwortfeld.fill("Was ist eigentlich die Nachlast?");
  await senden.click();
  const feld = page.getByRole("region", { name: de["nebenfrage.titel"] });
  await expect(feld.getByRole("textbox", { name: de["nebenfrage.eingabe"] })).toHaveValue("Was ist eigentlich die Nachlast?");

  await antwortfeld.fill("Zeig mir die Nachlast als Diagramm");
  await senden.click();
  const auswahl = page.getByRole("region", { name: de["diagramm.titel"] });
  await expect(auswahl.getByRole("textbox")).toHaveValue("Nachlast");
  await expect(feld).toHaveCount(0);
  await expect(zug.getByText(frage)).toBeVisible();
});

// Ticket 72: Jede Nachricht von Turny hat das Fähnchen "Melden". Es öffnet das Feedback-Fenster über der Session.
// Absenden ist gesperrt ohne Kategorie und Text, das Häkchen "Kontext mitschicken" ist vorausgewählt. Nach dem Absenden
// schliesst das Fenster, "Danke, gemeldet." erscheint, und die Session steht noch da.
test("das Fähnchen an Turnys Nachricht öffnet das Feedback-Fenster, Absenden erst mit Auswahl, danach die Bestätigung", async ({
  person: { page },
}) => {
  const dokumentId = await themaMitSkript(page);
  await turnyAbfangen(page, dokumentId);
  const gesendet: unknown[] = [];
  await page.route("**/api/meldungen", async (route) => {
    gesendet.push(route.request().postDataJSON());
    await route.fulfill({ status: 204 });
  });
  await sessionStarten(page);
  const zug = page.getByRole("tabpanel");
  await zug.getByRole("textbox", { name: de["schritt.eingabe"] }).fill("Den Kreislauf grob.");
  await zug.getByRole("button", { name: de["schritt.senden"] }).click();
  const gespraech = page.getByRole("region", { name: de["schritt.gespraech"] });
  await expect(gespraech.getByText("ACE-Hemmer senken die Nachlast.", { exact: false }).first()).toBeVisible();

  await gespraech.getByRole("button", { name: de["melden.fahne"], exact: true }).first().click();

  const fenster = page.getByRole("dialog", { name: de["melden.titel.turny"] });
  const absenden = fenster.getByRole("button", { name: de["melden.absenden"] });
  await expect(absenden).toBeDisabled();
  await expect(fenster.getByRole("checkbox", { name: de["melden.kontext"] })).toBeChecked();
  await expect(fenster.getByText(de["melden.kontext.turny"])).toBeVisible();
  await fenster.getByRole("button", { name: de["melden.kategorie.frage_unklar"] }).click();
  await fenster.getByRole("button", { name: de["melden.kategorie.zu_schwer"] }).click();
  await expect(absenden).toBeEnabled();
  await absenden.click();

  await expect(fenster).toBeHidden();
  await expect(page.getByRole("status").filter({ hasText: de["melden.danke"] })).toBeVisible();
  await expect(gespraech).toBeVisible();
  expect(gesendet).toEqual([
    expect.objectContaining({ ort: "turny", kategorien: ["frage_unklar", "zu_schwer"], kontextMitschicken: true }),
  ]);
});
