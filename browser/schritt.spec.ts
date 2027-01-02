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
  type Evidenz,
} from "../src/shared/schemas";
import { de, expect, leisteOeffnen, test } from "./fixtures";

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

const FRAGE = "Schreibe alles auf, was du über „Der Kreislauf“ weisst und wo du dich unsicher fühlst.";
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
  dokumente: Gespraech["dokumente"] = [{ kurz: "D1", id: dokumentId, dateiname: "skript.pdf", art: "pdf" }],
): Promise<unknown[]> {
  const eingaben: unknown[] = [];
  await page.route("**/api/sessions/*/plan", async (route) => {
    const gelesen = sessionSchema.parse(
      await (await route.fetch({ method: "GET", url: route.request().url().replace(/\/plan$/, "") })).json(),
    );
    const plan: PlanSchritt[] = [{ nr: 1, name: "Der Kreislauf", status: "laeuft", voraussetzungen: [], gruppe: null, lernziele: [] }];
    await route.fulfill({ status: 201, json: { ...gelesen, plan } });
  });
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
  // Ticket 707: Lernziele ohne Dokument wählen keines vor.
  await dialog.getByRole("button", { name: /skript\.pdf/ }).click();
  await expect(dialog.getByText("1 Lernziele gewählt · 12 min")).toBeVisible();
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] }).click();
  await page.getByRole("dialog", { name: de["ablenkung.titel"] }).getByRole("button", { name: de["ablenkung.trotzdem"] }).click();
}

/** Ticket 222: Screenshots für den Nutzer, nur wenn `TURNED_BILDER` gesetzt ist. Sonst landen sie in der Testablage. */
const BILDER_222 = process.env.TURNED_BILDER ?? "browser/ergebnisse/bilder-222";

test("Einschätzung mit Sicherheit, dann Belege mit Seite, Klick klappt Dokument und Ausschnitt auf, Ausschnitt öffnet den Viewer", async ({
  person: { page },
}) => {
  const dokumentId = await themaMitSkript(page);
  const eingaben = await turnyAbfangen(page, dokumentId);
  await sessionStarten(page);

  const zug = page.getByRole("tabpanel");
  await expect(zug.locator(".zug-frage")).toBeVisible();
  await expect(zug.getByText(FRAGE)).toBeVisible();
  await expect(zug.getByRole("button", { name: de["schritt.weiss_nicht"] })).toBeVisible();
  await zug.getByRole("slider", { name: de["schritt.sicherheit"] }).fill("70");
  await zug.getByRole("textbox", { name: de["schritt.eingabe"] }).fill("Den Kreislauf grob.");
  await zug.getByRole("button", { name: de["schritt.senden"] }).click();

  const gespraech = page.getByRole("region", { name: de["schritt.gespraech"] });
  await expect(gespraech.getByText("70 % sicher")).toBeVisible();
  expect(eingaben).toEqual([{ text: "Den Kreislauf grob.", sicherheit: 70 }]);
  // Die Frage steht im Bereich "Frage", nicht im Gespräch.
  await expect(zug.getByText("Gib in eigenen Worten wieder, was die Nachlast ist.")).toBeVisible();
  await expect(zug.locator(".zug-frage")).toBeVisible();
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

test("Ticket 255: Belege tragen die Farbe ihres Dokuments, ab dem siebten von vorn, auch aufgeklappt", async ({ person: { page } }) => {
  const dokumentId = await themaMitSkript(page);
  // D3 liegt im Papierkorb und fehlt. Die übrigen behalten ihre Farbe.
  const farben = {
    D1: "rgba(224, 172, 0, 0.28)",
    D2: "rgba(236, 117, 0, 0.28)",
    D4: "rgba(120, 82, 238, 0.28)",
    D5: "rgba(8, 109, 221, 0.28)",
    D6: "rgba(8, 185, 78, 0.28)",
    D7: "rgba(224, 172, 0, 0.28)",
  };
  const text = Object.keys(farben).map((d) => `Aussage zu ${d} [${d} S. ${d.slice(1)}].`).join(" ");
  const dokumente = Object.keys(farben).map((kurz) => ({ kurz, id: dokumentId, dateiname: `${kurz}.pdf`, art: "pdf" as const }));
  await turnyAbfangen(page, dokumentId, text, undefined, undefined, dokumente);
  await sessionStarten(page);
  // Erst mit dem Plan klicken: Während der Planerstellung merkt "Weiss nicht" die Antwort nur vor (Ticket 356).
  await page.getByRole("tabpanel").getByRole("button", { name: de["schritt.weiss_nicht"] }).click();

  const gespraech = page.getByRole("region", { name: de["schritt.gespraech"] });
  for (const [kurz, farbe] of Object.entries(farben)) {
    await expect(gespraech.getByRole("button", { name: `S. ${kurz.slice(1)}`, exact: true })).toHaveCSS("background-color", farbe);
  }
  await gespraech.getByRole("button", { name: "S. 2", exact: true }).click();
  await expect(gespraech.locator(".beleg.offen")).toHaveCSS("background-color", farben.D2);
});

test("Ticket 275: Der Beleg eines gelöschten Dokuments sagt, dass es fehlt, die übrigen öffnen weiter", async ({ person: { page } }) => {
  const dokumentId = await themaMitSkript(page);
  // D1 ist endgültig gelöscht. Das Skript behält D2.
  const dokumente = [{ kurz: "D2", id: dokumentId, dateiname: "skript.pdf", art: "pdf" as const }];
  await turnyAbfangen(page, dokumentId, "Alte Aussage [D1 S. 4]. Neue Aussage [D2 S. 1].", undefined, undefined, dokumente);
  await sessionStarten(page);
  // Erst mit dem Plan klicken: Während der Planerstellung merkt "Weiss nicht" die Antwort nur vor (Ticket 356).
  await page.getByRole("tabpanel").getByRole("button", { name: de["schritt.weiss_nicht"] }).click();

  const gespraech = page.getByRole("region", { name: de["schritt.gespraech"] });
  const fehlt = gespraech.getByRole("button", { name: de["schritt.beleg.fehlt"], exact: true });
  await expect(fehlt).toBeDisabled();
  await expect(fehlt).toHaveAttribute("title", de["schritt.beleg.fehlt.titel"]);
  await expect(gespraech.getByRole("button", { name: "S. 4", exact: true })).toHaveCount(0);
  await expect(gespraech.getByRole("button", { name: "S. 1", exact: true })).toBeEnabled();
  if (process.env.BILDER_275) await page.screenshot({ path: `${process.env.BILDER_275}/beleg-fehlt.png` });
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
  await page.getByRole("tabpanel").getByRole("button", { name: de["schritt.weiss_nicht"] }).click();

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
  await page.getByRole("tabpanel").getByRole("button", { name: de["schritt.weiss_nicht"] }).click();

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
  await page.getByRole("tabpanel").getByRole("button", { name: de["schritt.weiss_nicht"] }).click();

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
  await page.getByRole("tabpanel").getByRole("button", { name: de["schritt.weiss_nicht"] }).click();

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
  await page.getByRole("tabpanel").getByRole("button", { name: de["schritt.weiss_nicht"] }).click();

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
  await page.getByRole("tabpanel").getByRole("button", { name: de["schritt.weiss_nicht"] }).click();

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

// Ticket 406: Der Regler hat keine Startstufe. Senden bleibt gesperrt, bis die Person eine Stufe anklickt, auch 50 %.
test("Ohne gewählte Sicherheit ist Senden gesperrt, 50 % muss die Person anklicken, danach steht der Regler wieder leer", async ({
  person: { page },
}) => {
  const dokumentId = await themaMitSkript(page);
  const eingaben = await turnyAbfangen(page, dokumentId);
  await sessionStarten(page);

  const zug = page.getByRole("tabpanel");
  const senden = zug.getByRole("button", { name: de["schritt.senden"] });
  await zug.getByRole("textbox", { name: de["schritt.eingabe"] }).fill("Den Kreislauf grob.");
  await expect(senden).toBeDisabled();
  await zug.getByRole("slider", { name: de["schritt.sicherheit"] }).click();
  await expect(senden).toBeEnabled();
  await senden.click();

  await expect.poll(() => eingaben).toEqual([{ text: "Den Kreislauf grob.", sicherheit: 50 }]);
  await expect(zug.getByRole("slider", { name: de["schritt.sicherheit"] })).toHaveAttribute("aria-valuetext", de["wiederholen.nicht_gewaehlt"]);
});

// Ticket 412: Wo Senden nur wegen der fehlenden Stufe gesperrt ist, sagt ein Hinweis warum.
test("Ohne gewählte Sicherheit erklärt ein Hinweis, warum Senden gesperrt ist", async ({ person: { page } }) => {
  const dokumentId = await themaMitSkript(page);
  const eingaben = await turnyAbfangen(page, dokumentId);
  await sessionStarten(page);

  const zug = page.getByRole("tabpanel");
  const feld = zug.getByRole("textbox", { name: de["schritt.eingabe"] });
  const senden = zug.getByRole("button", { name: de["schritt.senden"] });
  const hinweis = zug.getByText(de["schritt.sicherheit_hinweis"], { exact: true });

  // Leere Antwort: gesperrt aus anderem Grund, kein Hinweis.
  await feld.focus();
  await page.keyboard.press("Enter");
  await expect(hinweis).toHaveCount(0);
  await expect(senden).not.toHaveAttribute("title", de["schritt.sicherheit_hinweis"]);

  // Antwort ohne Stufe: der Knopf trägt den Hinweis, Enter zeigt ihn beim Regler, die Antwort bleibt im Feld.
  await feld.fill("Den Kreislauf grob.");
  await expect(senden).toHaveAttribute("title", de["schritt.sicherheit_hinweis"]);
  await feld.press("Enter");
  await expect(hinweis).toBeVisible();
  await expect(feld).toHaveText("Den Kreislauf grob.");
  expect(eingaben).toEqual([]);

  // Mit Stufe verschwindet der Hinweis, Enter sendet.
  await zug.getByRole("slider", { name: de["schritt.sicherheit"] }).click();
  await expect(hinweis).toHaveCount(0);
  await feld.press("Enter");
  await expect.poll(() => eingaben).toEqual([{ text: "Den Kreislauf grob.", sicherheit: 50 }]);
});

test("Weiss nicht schickt die Einschätzung ohne Sicherheit ab", async ({ person: { page } }) => {
  const dokumentId = await themaMitSkript(page);
  const eingaben = await turnyAbfangen(page, dokumentId);
  await sessionStarten(page);

  await page.getByRole("tabpanel").getByRole("button", { name: de["schritt.weiss_nicht"] }).click();

  await expect(page.getByRole("region", { name: de["schritt.gespraech"] }).getByRole("button", { name: "S. 3", exact: true })).toBeVisible();
  expect(eingaben).toEqual([{ text: de["schritt.weiss_nicht"], sicherheit: null }]);
});

// Ticket 15: Fällt eine Lernzielfrage durch die Prüfung, schickt der Server "neu" und Turny beginnt von vorn. Ticket
// 765: Der erste Anlauf bleibt stehen, bis der zweite fertig ist. Danach sieht die Person nur den zweiten.
test("nach neu löst der fertige zweite Anlauf den ersten im Gespräch ab", async ({ person: { page } }) => {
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
  await zug.getByRole("slider", { name: de["schritt.sicherheit"] }).click();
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
  await expect(zug.locator(".zug-frage")).toBeVisible();
  await expect(zug.getByText(de["schritt.wie_sicher"])).toBeVisible();
  await expect(zug.getByRole("button", { name: de["schritt.weiss_nicht"] })).toBeVisible();
  await zug.getByRole("slider", { name: de["schritt.sicherheit"] }).fill("90");
  await zug.getByRole("textbox", { name: de["schritt.eingabe"] }).fill("Weniger Nachlast.");
  await zug.getByRole("button", { name: de["schritt.senden"] }).click();

  await expect.poll(() => eingaben).toEqual([{ text: "Weniger Nachlast.", sicherheit: 90 }]);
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
  await expect(fenster.getByText(de["melden.kontext.hilfe"])).toBeVisible();
  await expect(fenster.getByText(de["melden.an.loesung"])).toBeVisible();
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
  // Ticket 339: Der Zusatz "Zweiter Anlauf, nutze den Hinweis links." entfällt, der Hinweis ist links leicht orange.
  await expect(zug.getByText("Zweiter Anlauf")).toHaveCount(0);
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
  // Ticket 254: Die Regler stehen in drei Zeilen zum Aufklappen.
  await dialog.getByRole("button", { name: /^Wie ist die Frage gebaut\?/ }).click();
  await dialog.getByRole("button", { name: new RegExp(`^${de["fragearten.gruppe.arbeiten"]}`) }).click();
  await dialog.getByRole("slider", { name: de["neue_session.regler.transfer"] }).fill("0");
  await expect(dialog.getByRole("slider", { name: de["neue_session.regler.apply"] })).toHaveAttribute("aria-valuetext", de["neue_session.stufe.maximal"]);
  const materialtreue = dialog.getByRole("radiogroup", { name: de["rahmen.materialtreue"] });
  await expect(materialtreue.getByRole("radio", { name: de["rahmen.materialtreue.normal"] })).toHaveAttribute("aria-checked", "true");
  await materialtreue.getByRole("radio", { name: de["rahmen.materialtreue.strikt"] }).click();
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
  expect(session).toMatchObject({ fokus: "anwenden", tiefe: "detail", materialtreue: "strikt", weglassen: "Kinderkardiologie", regler: { apply: "maximal", transfer: "aus" } });
  const { rahmen } = themaSchema.parse(await (await page.request.get(`/api/themen/${session.themaId ?? ""}`)).json());
  expect(rahmen).toMatchObject({ weglassen: "Kinderkardiologie", materialtreue: "strikt" });

  // Ticket 254: Der gespeicherte Regler bleibt und gilt als von Hand geändert.
  await page.getByRole("button", { name: de["anpassen.knopf"] }).click();
  const wieder = page.getByRole("dialog", { name: de["anpassen.titel"] });
  await expect(wieder.getByRole("radio", { name: new RegExp(de["neue_session.fokus.anwenden"]) })).toHaveAttribute("aria-checked", "true");
  await expect(wieder.getByText("Du hast 1 Regler geändert: Transfer.")).toBeVisible();
  await wieder.getByRole("button", { name: /^Wie ist die Frage gebaut\?/ }).click();
  await expect(wieder.getByRole("slider", { name: de["neue_session.regler.transfer"] })).toHaveAttribute("aria-valuetext", de["neue_session.stufe.aus"]);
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
      nachrichten: [{ id: abweichung, rolle: "person", text: "Wozu brauch ich das überhaupt?", sicherheit: null, zeitpunkt: zeit, neben: "abweichung" }],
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

  // Ticket 554: Die Grobfrage steht mit der Eingabe der Person als grauer Block im Verlauf, das Nebenfenster bleibt zu.
  const block = page.getByRole("region", { name: de["neben.art.abweichung"] });
  const karte = block.getByRole("group", { name: de["grobfrage.titel"] });
  await expect(block.getByText("Wozu brauch ich das überhaupt?")).toBeVisible();
  await expect(karte.getByText(de["grobfrage.frage"])).toBeVisible();
  await expect(page.getByRole("region", { name: de["neben.titel"] })).toBeHidden();
  // Solange die Frage dort wartet, ist die Eingabe in "Frage" gesperrt und weist auf den Block hin.
  const zug = page.getByRole("tabpanel");
  await expect(zug.getByText(FRAGE)).toBeVisible();
  await expect(zug.getByText(de["neben.sperre"])).toBeVisible();
  await expect(zug.getByRole("textbox")).toHaveCount(0);
  await page.screenshot({ path: `${BILDER_222}/1-grobfrage-wartet.png` });
  await karte.getByRole("button", { name: de["grobfrage.weiter"] }).click();
  await expect(karte.getByRole("status")).toHaveText(de["grobfrage.mindestens_eine"]);
  expect(gesendet).toEqual([]);

  // Eine Wahl: Der zweite Klick ersetzt den ersten.
  await karte.getByRole("button", { name: de["grobfrage.prozess"] }).click();
  await karte.getByRole("button", { name: de["grobfrage.angst"] }).click();
  await expect(karte.getByRole("button", { name: de["grobfrage.prozess"] })).toHaveAttribute("aria-pressed", "false");
  await expect(karte.getByRole("button", { name: de["grobfrage.angst"] })).toHaveAttribute("aria-pressed", "true");
  await karte.getByRole("button", { name: de["grobfrage.weiter"] }).click();

  const fein = block.getByRole("group", { name: de["feinfrage.titel"] });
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
// zeigt beide Fundstellen wie im Mockup, mit dem Vorschlag und dem Knopf "Externe Evidenz suchen".
test("Modellwissen ist gekennzeichnet, ein Widerspruch zeigt beide Fundstellen, der Knopf öffnet die Suche im Web mit Vorschlag", async ({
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
  // Ticket 709: Die Suche spielt der Browser nach. Zuerst wie ohne Zugang, dann mit einer Quelle. Ticket 303: Die Frage
  // zum Widerspruch schreibt sonst Turnys Modell.
  await page.route("**/api/websuche/vorschlag", (route) =>
    route.fulfill({ json: { frage: "Erste Wahl bei Herzinsuffizienz: ACE-Hemmer oder Diuretika?" } }),
  );
  let weg: "tavily" | null = null;
  await page.route("**/api/evidenz", (route) => route.fulfill({ json: { weg } }));
  const gesucht: unknown[] = [];
  await page.route("**/api/evidenz/suche", async (route) => {
    gesucht.push(route.request().postDataJSON());
    if (gesucht.length === 1) return route.fulfill({ status: 503, json: { code: "keine_websuche" } });
    const antwort: Evidenz = {
      teilfragen: [],
      quellen: [{ titel: "Leitlinie Herzinsuffizienz", url: "https://leitlinie.invalid/hf", auszug: "ACE-Hemmer zuerst.", art: "Leitlinie", jahr: 2023, umfang: "auszug", seiten: null }],
      bericht: null,
    };
    return route.fulfill({ json: antwort });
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

  // Ticket 709: Ohne Zugang fehlt der Knopf. Turned fragt neu, wenn "Einstellungen" schliesst.
  const suchen = karte.getByRole("button", { name: de["schritt.externe_evidenz"] });
  await expect(suchen).toHaveCount(0);
  weg = "tavily";
  await (await leisteOeffnen(page)).getByRole("button", { name: de["einstellungen.titel"] }).click();
  await page.getByRole("dialog", { name: de["einstellungen.titel"] }).getByRole("button", { name: de["einstellungen.schliessen"] }).click();
  // Der Knopf öffnet den Reiter "Aus dem Web" mit der Frage zum Widerspruch, gesucht wird erst mit "Suchen".
  await suchen.click();
  const fenster = page.getByRole("dialog", { name: de["upload.titel"] });
  await expect(fenster.getByText("Schau in der aktuellen Leitlinie nach.", { exact: false })).toBeVisible();
  await expect(fenster.getByRole("textbox", { name: de["evidenz.auftrag"] })).toHaveValue("Erste Wahl bei Herzinsuffizienz: ACE-Hemmer oder Diuretika?");
  if (process.env.TURNED_BILDER) await page.screenshot({ path: `${process.env.TURNED_BILDER}/709-session-widerspruch.png` });
  // Ticket 790: Ohne häufige Quellen führt das Fenster zu den Einstellungen. Was dort steht, ist danach ein Knopf.
  await fenster.getByRole("button", { name: de["evidenz.quellen_eintragen"] }).click();
  const einstellungen = page.getByRole("dialog", { name: de["einstellungen.titel"] });
  const quelle = einstellungen.getByRole("textbox", { name: de["einstellungen.quellen_neu"] });
  await expect(quelle).toBeInViewport();
  await quelle.fill("Lehrbücher");
  await quelle.press("Enter");
  await einstellungen.getByRole("button", { name: de["einstellungen.schliessen"] }).click();
  expect(gesucht).toHaveLength(0);
  await fenster.getByRole("button", { name: de["evidenz.suchen"] }).click();
  await expect(fenster.getByRole("alert")).toHaveText(de["websuche.keine"]);
  await fenster.getByRole("button", { name: "Lehrbücher" }).click();
  if (process.env.TURNED_BILDER) await page.screenshot({ path: `${process.env.TURNED_BILDER}/790-reiter.png` });
  await fenster.getByRole("button", { name: de["evidenz.suchen"] }).click();
  await fenster.getByRole("button", { name: `${de["evidenz.hinzufuegen"]}: Leitlinie Herzinsuffizienz` }).click();
  await expect(fenster.getByText(de["evidenz.alle_drin"])).toBeVisible();
  expect(gesucht[1]).toMatchObject({
    auftrag: "Erste Wahl bei Herzinsuffizienz: ACE-Hemmer oder Diuretika?",
    quellen: ["Lehrbücher"],
    andere: "",
    sessionId: expect.any(String),
  });
  if (process.env.TURNED_BILDER) await page.screenshot({ path: `${process.env.TURNED_BILDER}/709-session-hinzugefuegt.png` });
  await fenster.getByRole("button", { name: de["evidenz.fertig"] }).click();
  // Zurück bei der Karte, der Fund ist im Kontext der Session.
  await expect(karte).toBeVisible();
  const sessionId = (gesucht[1] as { sessionId: string }).sessionId;
  await expect.poll(async () => await (await page.request.get(`/api/sessions/${sessionId}/kontext`)).text()).toContain("Leitlinie Herzinsuffizienz");

  // Schliesst das Fenster während der Suche, führt die Kopfleiste zurück in diese Session.
  let weiter = () => {};
  await page.route("**/api/evidenz/suche", async (route) => {
    await new Promise<void>((los) => (weiter = los));
    await route.fallback();
  });
  await suchen.click();
  await fenster.getByRole("button", { name: de["evidenz.suchen"] }).click();
  await expect(fenster.getByText(de["evidenz.sucht"])).toBeVisible();
  await fenster.getByRole("button", { name: de["evidenz.fertig"] }).click();
  await page.locator("button.hintergrundarbeit").click();
  await page.getByRole("dialog", { name: de["hintergrund.arbeit.titel"] }).getByRole("button", { name: de["schritt.externe_evidenz"] }).click();
  await expect(fenster.getByText(de["evidenz.sucht"])).toBeVisible();
  weiter();
  await expect(fenster.getByRole("link", { name: "Leitlinie Herzinsuffizienz" })).toBeVisible();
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
  await expect(zug.locator(".zug-frage")).toBeVisible();
  const wahl = zug.getByRole("group", { name: de["schritt.optionen"] });
  await expect(wahl.getByRole("button")).toHaveText(["A Die Vorlast", "B Die Nachlast", "C Die Herzfrequenz"]);
  await wahl.getByRole("button", { name: "A Die Vorlast" }).click();
  await wahl.getByRole("button", { name: "B Die Nachlast" }).click();
  await expect(wahl.getByRole("button", { name: "B Die Nachlast" })).toHaveAttribute("aria-pressed", "true");
  await expect(wahl.getByRole("button", { name: "A Die Vorlast" })).toHaveAttribute("aria-pressed", "false");

  // Mit Option, aber ohne Denkweg: Hinweis statt Antwort.
  await zug.getByRole("slider", { name: de["schritt.sicherheit"] }).click();
  await zug.getByRole("button", { name: de["schritt.senden"] }).click();
  await expect(zug.getByRole("status")).toHaveText(de["schritt.denkweg_pflicht"]);
  expect(eingaben).toEqual([]);

  await zug.getByRole("slider", { name: de["schritt.sicherheit"] }).fill("70");
  const denkweg = zug.getByRole("textbox", { name: de["schritt.denkweg"] });
  await expect(denkweg).toHaveAttribute("aria-placeholder", de["schritt.denkweg"]);
  await denkweg.fill(DENKWEG);
  await zug.getByRole("button", { name: de["schritt.senden"] }).click();

  await expect.poll(() => eingaben).toEqual([{ text: DENKWEG, sicherheit: 70, option: 1 }]);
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
  await expect(denkweg).toHaveAttribute("aria-placeholder", de["schritt.option_pflicht"]);
  await expect(zug.getByRole("button", { name: de["schritt.senden"] })).toBeDisabled();
  expect(eingaben).toEqual([]);

  // Eine Option zu wählen gibt das Feld frei, danach geht die Antwort mit Option ab.
  await zug.getByRole("group", { name: de["schritt.optionen"] }).getByRole("button", { name: "B Die Nachlast" }).click();
  await expect(denkweg).toBeEnabled();
  await expect(denkweg).toHaveAttribute("aria-placeholder", de["schritt.denkweg"]);
  await zug.getByRole("slider", { name: de["schritt.sicherheit"] }).fill("70");
  await denkweg.fill(DENKWEG);
  await zug.getByRole("button", { name: de["schritt.senden"] }).click();
  await expect.poll(() => eingaben).toEqual([{ text: DENKWEG, sicherheit: 70, option: 1 }]);
});

test("Multiple Choice: Weiss nicht geht ohne gewählte Option an den Server", async ({ person: { page } }) => {
  const { zug, eingaben } = await mcOhneWahl(page);

  await zug.getByRole("button", { name: de["schritt.weiss_nicht"] }).click();
  await expect.poll(() => eingaben).toEqual([{ text: de["schritt.weiss_nicht"], sicherheit: null, option: null }]);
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
  const SICHTBAR = "Ja, mit dem Druck liegst du richtig: Die Nachlast ist der Druck, gegen den das Herz pumpt.";
  const nebenfragen: NonNullable<Gespraech["nebenfragen"]> = [];
  const eingaben: unknown[] = [];
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const dokumente: Gespraech["dokumente"] = [{ kurz: "D1", id: dokumentId, dateiname: "skript.pdf", art: "pdf" }];
    const gespraech: Gespraech = {
      // Ticket 321: Die Karte hängt unter Turnys letzter Nachricht und umrandet sie. Ohne Nachricht gibt es keine Marke. Ihre Zeit liegt vor den Nebenfragen, die Karte zeigt nur, was danach geschah.
      nachrichten: [{ id: crypto.randomUUID(), rolle: "turny", text: "Wir beginnen bei der Nachlast.", sicherheit: null, zeitpunkt: "2026-01-01T00:00:00.000Z" }],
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
      nebenfragen.push({ id: crypto.randomUUID(), frage: text, rueckfrage: (antwort = RUECKFRAGE), gedanke: null, antwort: null, zeitpunkt: new Date().toISOString() });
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
  // Ticket 321: Die Nebenfrage steht in einer Karte unter Turnys letzter Nachricht, die grün umrandet ist.
  const feld = page.getByRole("region", { name: de["nebenfrage.titel"] });
  await expect(feld).toBeVisible();
  await expect(page.locator(".nachricht-marke")).toHaveCount(1);
  await feld.getByRole("textbox", { name: de["nebenfrage.eingabe"] }).fill("Was ist eigentlich die Nachlast?");
  await feld.getByRole("button", { name: de["nebenfrage.fragen"], exact: true }).click();
  await expect(feld.getByText(RUECKFRAGE)).toBeVisible();
  // Ticket 222: Turnys Rückfrage wartet in der Karte, solange ist die Eingabe in "Frage" gesperrt.
  await expect(zug.getByText(de["neben.sperre_schliessbar"])).toBeVisible();
  await expect(zug.getByRole("textbox", { name: de["schritt.eingabe"] })).toHaveCount(0);
  // Ticket 767: Ein Klick daneben lässt die Karte offen. Ticket 321: Nach dem Kreuz öffnet der Hinweis rechts sie wieder, die Marke bleibt.
  await page.getByRole("tab", { name: de["schritt.reiter.viewer"] }).click();
  await expect(feld).toBeVisible();
  await feld.getByRole("button", { name: de["karte.schliessen"] }).click();
  await expect(feld).toHaveCount(0);
  await expect(page.locator(".nachricht-marke")).toHaveCount(1);
  await page.getByRole("tab", { name: de["schritt.reiter.antwort"] }).click();
  // Ticket 475: Geschlossen gibt die Karte "Frage" frei, ohne dass die Person Turnys Rückfrage beantwortet.
  const hauptfeld = zug.getByRole("textbox", { name: de["schritt.eingabe"] });
  await expect(hauptfeld).toBeEditable();
  await page.getByRole("button", { name: de["neben.oeffnen"] }).click();
  await expect(hauptfeld).toHaveCount(0);
  await feld.getByRole("button", { name: de["karte.schliessen"] }).click();
  await expect(hauptfeld).toBeEditable();
  // Ebenso das angeheftete Nebenfenster.
  await page.getByRole("button", { name: de["neben.oeffnen"] }).click();
  await feld.getByRole("button", { name: de["karte.anheften"] }).click();
  await expect(hauptfeld).toHaveCount(0);
  await page.getByRole("button", { name: de["neben.schliessen"] }).click();
  await expect(hauptfeld).toBeEditable();
  await page.getByRole("button", { name: de["neben.oeffnen"] }).click();
  await expect(feld.getByText(RUECKFRAGE)).toBeVisible();
  // Ticket 476: Umschalt+Enter macht eine neue Zeile und das Feld wächst, Enter sendet.
  const nebenfeld = feld.getByRole("textbox", { name: de["nebenfrage.eingabe"] });
  const einzeilig = (await nebenfeld.boundingBox())?.height ?? 0;
  await nebenfeld.fill("Irgendwas");
  await nebenfeld.press("Shift+Enter");
  await nebenfeld.pressSequentially("mit Druck?");
  expect((await nebenfeld.boundingBox())?.height ?? 0).toBeGreaterThan(einzeilig + 10);
  await nebenfeld.press("Enter");

  await expect(feld.getByText(SICHTBAR)).toBeVisible();
  await expect(feld.getByText("[D1")).toHaveCount(0);

  // Ticket 476: Die Karte lässt sich unten rechts in Höhe und Breite ziehen, die linke obere Ecke bleibt stehen.
  const vorher = await feld.boundingBox();
  const griff = await feld.getByRole("separator", { name: de["neben.groesse"] }).boundingBox();
  if (!vorher || !griff) throw new Error("Karte oder Griff fehlt");
  await page.mouse.move(griff.x + 9, griff.y + 9);
  await page.mouse.down();
  await page.mouse.move(griff.x + 89, griff.y + 69, { steps: 4 });
  await page.mouse.up();
  const nachher = await feld.boundingBox();
  expect(nachher?.width).toBeCloseTo(vorher.width + 80, 0);
  expect(nachher?.height).toBeCloseTo(vorher.height + 60, 0);
  expect(nachher?.x).toBeCloseTo(vorher.x, 0);
  expect(nachher?.y).toBeCloseTo(vorher.y, 0);

  // Ticket 476: Der Beleg klappt in der Karte auf und führt in den Viewer, die Karte bleibt offen.
  await feld.getByRole("button", { name: "S. 3", exact: true }).click();
  await feld.locator(".beleg-ausschnitt").click();
  await expect(page.getByRole("tab", { name: de["schritt.reiter.viewer"] })).toHaveAttribute("aria-selected", "true");
  await expect(feld).toBeVisible();
  await expect(page.getByText(/S\. 3 \/ 3/)).toBeVisible();
  // Ticket 767: Auch ein Klick daneben lässt sie danach offen.
  await page.getByRole("tab", { name: de["schritt.reiter.antwort"] }).click();
  await expect(feld.getByText("Was ist eigentlich die Nachlast?")).toBeVisible();
  expect(eingaben).toEqual([{ text: "Was ist eigentlich die Nachlast?" }, { text: "Irgendwas\nmit Druck?" }]);
  // Ausserhalb des Hauptchats, und die offene Frage bleibt. Die Karte liegt nur über dem Verlauf.
  await expect(page.locator(".schritt-verlauf > .schritt-turny", { hasText: SICHTBAR })).toHaveCount(0);
  // Escape schliesst die Karte.
  await page.keyboard.press("Escape");
  await expect(feld).toHaveCount(0);
  await expect(zug.getByText(frage)).toBeVisible();
  await expect(zug.getByRole("textbox", { name: de["schritt.eingabe"] })).toBeVisible();
});

// Ticket 767: Das Feld leert sich beim Senden. Kommt die Frage nicht an, steht sie wieder da, vor dem inzwischen Getippten.
test("Nebenfrage: das Feld leert sich beim Senden, nach einem Fehler steht der Text wieder da", async ({ person: { page } }) => {
  const dokumentId = await themaMitSkript(page);
  await turnyAbfangen(page, dokumentId);
  let scheitern = () => {};
  const freigabe = new Promise<void>((fertig) => {
    scheitern = fertig;
  });
  await page.route("**/api/sessions/*/nebenfragen", async (route) => {
    await freigabe;
    await route.fulfill({
      headers: { "content-type": "text/event-stream" },
      body: `event: fehler\ndata: ${JSON.stringify({ art: "fehler", code: "turny_fehler" })}\n\n`,
    });
  });
  await sessionStarten(page);
  await page.getByRole("tabpanel").getByRole("button", { name: de["turny_fragen.knopf"] }).click();
  await page.getByRole("menuitem", { name: de["turny_fragen.nebenfrage"] }).click();
  const karte = page.getByRole("region", { name: de["nebenfrage.titel"] });
  const feld = karte.getByRole("textbox", { name: de["nebenfrage.eingabe"] });
  await feld.fill("Was ist die Nachlast?");
  await feld.press("Enter");
  await expect(feld).toHaveText("");
  await expect(karte.locator(".nebenfrage-du")).toHaveText("Was ist die Nachlast?");
  await feld.fill("Und die Vorlast?");
  scheitern();
  await expect(feld).toHaveText("Was ist die Nachlast?\nUnd die Vorlast?");
});

// Ticket 371, entschieden am 22.12.2026 vom Gründer: Eine verschobene Karte liegt über allem anderen der Session, auch über den Reitern.
// Seit Ticket 550 liegt der Plan selbst in einem Reiter.
test("Nebenfrage: zieht die Person die Karte auf die Reiter, liegt sie darüber", async ({ person: { page } }) => {
  const dokumentId = await themaMitSkript(page);
  await turnyAbfangen(page, dokumentId);
  await sessionStarten(page);

  const zug = page.getByRole("tabpanel");
  await expect(zug.locator(".zug-frage")).toBeVisible();
  await zug.getByRole("button", { name: de["turny_fragen.knopf"] }).click();
  await page.getByRole("menuitem", { name: de["turny_fragen.nebenfrage"] }).click();
  const karte = page.getByRole("region", { name: de["nebenfrage.titel"] });
  await expect(karte).toBeVisible();

  const kopf = karte.locator(".nebenkarte-titel");
  const von = await kopf.boundingBox();
  const reiterBox = await page.getByRole("tablist", { name: de["schritt.reiter"] }).boundingBox();
  if (!von || !reiterBox) throw new Error("Karte oder Reiter ohne Lage");
  const ziel = { x: reiterBox.x + reiterBox.width / 2, y: reiterBox.y + reiterBox.height / 2 };
  await page.mouse.move(von.x + von.width / 2, von.y + von.height / 2);
  await page.mouse.down();
  await page.mouse.move(ziel.x, ziel.y, { steps: 12 });
  await page.mouse.up();

  // Der Punkt der Kopfzeile, der jetzt über den Reitern steht, gehört zur Karte.
  const nachher = await kopf.boundingBox();
  if (!nachher) throw new Error("Karte ohne Lage");
  const punkt = { x: nachher.x + nachher.width / 2, y: nachher.y + nachher.height / 2 };
  expect(punkt.y).toBeLessThan(reiterBox.y + reiterBox.height);
  const oben = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest(".nebenkarte") !== null, punkt);
  expect(oben).toBe(true);
});

// Ticket 554: Das Gespräch nach einer Abweichung läuft als grauer Block im Verlauf, mit den Knöpfen "Plan anpassen" und "Weiter lernen".
test("Abweichung: das Gespräch steht als Block im Verlauf mit seinem Eingabefeld, die Antwort geht von dort ab", async ({ person: { page } }) => {
  const dokumentId = await themaMitSkript(page);
  await turnyAbfangen(page, dokumentId);
  const zeit = new Date().toISOString();
  const anlass = crypto.randomUUID();
  const eingaben: unknown[] = [];
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const gespraech: Gespraech = {
      nachrichten: [
        { id: anlass, rolle: "person", text: "Wozu brauch ich das überhaupt?", sicherheit: null, zeitpunkt: zeit, neben: "abweichung" },
        { id: crypto.randomUUID(), rolle: "turny", text: "Was passt am ehesten?", sicherheit: null, zeitpunkt: zeit, neben: "abweichung" },
        { id: crypto.randomUUID(), rolle: "person", text: "Der Weg ist mir zu lang", sicherheit: null, zeitpunkt: zeit, neben: "abweichung" },
        { id: crypto.randomUUID(), rolle: "turny", text: "Du willst ans Ziel, der Weg zieht sich. Wollen wir den Plan kürzen?", sicherheit: null, zeitpunkt: zeit, neben: "abweichung", planwahl: true },
      ],
      offen: { art: "einschaetzung", text: FRAGE },
      dokumente: [{ kurz: "D1", id: dokumentId, dateiname: "skript.pdf", art: "pdf" }],
      bewertungen: [],
      hinweise: [],
      grobfragen: [{ nachrichtId: anlass, gewaehlt: "prozess", feinfrage: null, laeuft: true }],
    };
    await route.fulfill({ json: gespraech });
  });
  await page.route("**/api/sessions/*/turny", async (route) => {
    eingaben.push(route.request().postDataJSON());
    const fertig = { art: "fertig", nachricht: { id: crypto.randomUUID(), rolle: "turny", text: "Gut.", zeitpunkt: zeit } };
    await route.fulfill({ headers: { "content-type": "text/event-stream" }, body: `event: fertig\ndata: ${JSON.stringify(fertig)}\n\n` });
  });
  await sessionStarten(page);

  const fenster = page.getByRole("region", { name: de["neben.art.abweichung"] });
  await expect(fenster.getByText("Du willst ans Ziel, der Weg zieht sich. Wollen wir den Plan kürzen?")).toBeVisible();
  await expect(fenster.getByRole("group", { name: de["abweichung.planwahl"] }).getByRole("button", { name: de["abweichung.plan_anpassen"] })).toBeVisible();
  await expect(fenster.getByText("Wozu brauch ich das überhaupt?")).toBeVisible();
  await expect(fenster.getByText("Der Weg ist mir zu lang")).toBeVisible();
  await expect(page.getByRole("tabpanel").getByRole("textbox")).toHaveCount(0);
  await page.screenshot({ path: `${BILDER_222}/7-abweichung.png` });

  await fenster.getByRole("textbox", { name: de["abweichung.eingabe"] }).fill("Ja, kürzen wir.");
  await fenster.getByRole("button", { name: de["planmodus.senden"] }).click();
  await expect.poll(() => eingaben).toEqual([expect.objectContaining({ text: "Ja, kürzen wir.", sicherheit: null })]);
  await expect(fenster.getByRole("textbox", { name: de["abweichung.eingabe"] })).toHaveText("");
});

// Ticket 205: Bei "Angst und Anspannung" stehen die Atemübung und die eigenen Einträge unter Turnys Nachricht.
test("Anspannung: Atemübung, eigener Eintrag als Antwort, Neues speichern", async ({ person: { page } }) => {
  const dokumentId = await themaMitSkript(page);
  await page.request.patch("/api/ich", { headers: { origin: process.env.TURNED_BROWSER_URL ?? "" }, data: { ressourcen: ["Ein Spaziergang"] } });
  await page.reload();
  await turnyAbfangen(page, dokumentId);
  const zeit = new Date().toISOString();
  const anlass = crypto.randomUUID();
  const eingaben: unknown[] = [];
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const gespraech: Gespraech = {
      nachrichten: [
        { id: anlass, rolle: "person", text: "Ich habe Angst vor der Prüfung.", sicherheit: null, zeitpunkt: zeit, neben: "abweichung" },
        { id: crypto.randomUUID(), rolle: "turny", text: "Tee klingt gut. Was würde dir jetzt helfen?", sicherheit: null, zeitpunkt: zeit, neben: "abweichung", merken: [{ liste: "ressourcen", text: "Eine Tasse Tee" }] },
      ],
      offen: { art: "einschaetzung", text: FRAGE },
      dokumente: [{ kurz: "D1", id: dokumentId, dateiname: "skript.pdf", art: "pdf" }],
      bewertungen: [],
      hinweise: [],
      grobfragen: [{ nachrichtId: anlass, gewaehlt: "angst", feinfrage: null, laeuft: true }],
    };
    await route.fulfill({ json: gespraech });
  });
  await page.route("**/api/sessions/*/turny", async (route) => {
    eingaben.push(route.request().postDataJSON());
    const fertig = { art: "fertig", nachricht: { id: crypto.randomUUID(), rolle: "turny", text: "Gut.", zeitpunkt: zeit } };
    await route.fulfill({ headers: { "content-type": "text/event-stream" }, body: `event: fertig\ndata: ${JSON.stringify(fertig)}\n\n` });
  });
  await sessionStarten(page);

  const hilfe = page.getByRole("region", { name: de["neben.art.abweichung"] }).getByRole("group", { name: de["guttun.ressourcen"] });
  await hilfe.getByRole("button", { name: de["warten.atmen"] }).click();
  const uebung = page.getByRole("dialog", { name: de["atem.titel"] });
  await expect(uebung).toBeVisible();
  await uebung.getByRole("button", { name: de["atem.beenden"] }).click();
  await expect(uebung).toBeHidden();
  await page.getByRole("button", { name: de["guttun.ressourcen_speichern"].replace("{eintrag}", "Eine Tasse Tee") }).click();
  await expect(page.getByText(de["guttun.gespeichert"].replace("{eintrag}", "Eine Tasse Tee"))).toBeVisible();
  await expect(hilfe.getByRole("button", { name: "Eine Tasse Tee" })).toBeVisible();
  await hilfe.getByRole("button", { name: "Ein Spaziergang" }).click();
  await expect.poll(() => eingaben).toEqual([expect.objectContaining({ text: "Das hilft mir jetzt: Ein Spaziergang" })]);
});

// Ticket 554: Ein Wunsch zum Plan steht mit Turnys Antwort als grauer Block an seiner Stelle im Verlauf.
test("Planwunsch: der Block steht im Verlauf, klappt zu, und Rückgängig nimmt die Änderung zurück", async ({ person: { page } }) => {
  const dokumentId = await themaMitSkript(page);
  await turnyAbfangen(page, dokumentId);
  const frage = "Ein Patient nimmt neu einen ACE-Hemmer. Was ändert sich für sein Herz?";
  const um = (minute: number) => new Date(Date.UTC(2026, 11, 20, 10, minute)).toISOString();
  const antwortId = crypto.randomUUID();
  let planGeaendert: "rueckgaengig_moeglich" | "zurueckgenommen" = "rueckgaengig_moeglich";
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const gespraech: Gespraech = {
      nachrichten: [
        { id: crypto.randomUUID(), rolle: "turny", text: "Das Herz pumpt gegen einen Widerstand.", sicherheit: null, zeitpunkt: um(0) },
        { id: "10000000-0000-4000-8000-000000000001", rolle: "person", text: "Lass die ACE-Hemmer heute weg.", sicherheit: null, zeitpunkt: um(3), neben: "plan" },
        { id: antwortId, rolle: "turny", text: "Gut, ich lasse die Gruppe aus.", sicherheit: null, zeitpunkt: um(4), neben: "plan", planGeaendert },
      ],
      offen: { art: "lernzielfrage", text: frage },
      dokumente: [{ kurz: "D1", id: dokumentId, dateiname: "skript.pdf", art: "pdf" }],
      bewertungen: [],
      grobfragen: [],
      hinweise: [],
    };
    await route.fulfill({ json: gespraech });
  });
  await page.route(`**/api/sessions/*/planaenderungen/${antwortId}/rueckgaengig`, async (route) => {
    planGeaendert = "zurueckgenommen";
    await route.fulfill({ response: await route.fetch({ method: "GET", url: route.request().url().replace(/\/planaenderungen.*$/, "") }) });
  });
  await sessionStarten(page);

  const verlauf = page.getByRole("region", { name: de["schritt.gespraech"] });
  const block = verlauf.getByRole("region", { name: de["neben.art.plan"] });
  await expect(block.getByText("Lass die ACE-Hemmer heute weg.")).toBeVisible();
  await expect(block.getByText(de["planaenderung.geaendert"], { exact: true })).toBeVisible();
  // Nichts wartet: Die Lernfrage bleibt offen, das Nebenfenster zu.
  await expect(page.getByRole("tabpanel").getByRole("textbox", { name: de["schritt.eingabe"] })).toBeVisible();
  await expect(page.getByRole("region", { name: de["neben.titel"] })).toBeHidden();
  await page.screenshot({ path: `${BILDER_222}/3-planwunsch.png` });

  // Zugeklappt bleibt "Plan geändert" mit "Rückgängig" stehen.
  await block.getByRole("button", { name: new RegExp(`^${de["neben.art.plan"]}`) }).click();
  await expect(block.getByText("Lass die ACE-Hemmer heute weg.")).toBeHidden();
  await block.getByRole("button", { name: de["planaenderung.rueckgaengig"] }).click();
  await expect(block.getByText(de["planaenderung.zurueckgenommen"]).last()).toBeVisible();
  await expect(block.getByRole("button", { name: de["planaenderung.rueckgaengig"] })).toHaveCount(0);
});

// Ticket 120: "Turny fragen" → "als Diagramm erklären" öffnet "Visualisieren als …". Das Diagramm steht im Hauptchat.
test("Diagramm: Auswahl der Art, Erzeugen, Turny zeichnet es im Gespräch, die offene Frage bleibt", async ({ person: { page } }) => {
  const dokumentId = await themaMitSkript(page);
  await turnyAbfangen(page, dokumentId);
  const frage = "Ein Patient nimmt neu einen ACE-Hemmer. Was ändert sich für sein Herz?";
  const BITTE = "Visualisiere als Begriffe und Aufbau: Nachlast";
  const TURNY = "```svg\n<svg viewBox=\"0 0 720 88\"><title>Nachlast und Herzarbeit</title><rect x=\"24\" y=\"20\" width=\"160\" height=\"48\" fill=\"#e3f1e8\"/><rect x=\"300\" y=\"20\" width=\"176\" height=\"48\"/><text x=\"104\" y=\"49\" text-anchor=\"middle\">Druck</text></svg>\n```\n\nDie Nachlast ist der Druck, gegen den das Herz pumpt. [D1 S. 1]";
  const nachrichten: Gespraech["nachrichten"] = [];
  const eingaben: unknown[] = [];
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const dokumente: Gespraech["dokumente"] = [{ kurz: "D1", id: dokumentId, dateiname: "skript.pdf", art: "pdf" }];
    const gespraech: Gespraech = { nachrichten, offen: { art: "lernzielfrage", text: frage }, dokumente, bewertungen: [], grobfragen: [], hinweise: [] };
    await route.fulfill({ json: gespraech });
  });
  await page.route("**/api/sessions/*/diagramm", async (route) => {
    eingaben.push(route.request().postDataJSON());
    // Ticket 602: Der erste Anlauf misslingt.
    if (eingaben.length === 1) {
      await route.fulfill({
        headers: { "content-type": "text/event-stream" },
        body: `event: fehler\ndata: ${JSON.stringify({ art: "fehler", code: "diagramm_unbrauchbar" })}\n\n`,
      });
      return;
    }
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
  // Ticket 556: Ohne "Nachbearbeitbar" holt der Browser weder eine Zeichnung noch Excalidraw.
  const fuerExcalidraw: string[] = [];
  page.on("request", (r) => {
    if (/\/zeichnung$|zeichnungAlsSkizze|Zeichenflaeche/.test(r.url())) fuerExcalidraw.push(r.url());
  });
  await sessionStarten(page);

  const zug = page.getByRole("tabpanel");
  await zug.getByRole("button", { name: de["turny_fragen.knopf"] }).click();
  await page.getByRole("menuitem", { name: de["turny_fragen.diagramm"] }).click();
  const auswahl = page.getByRole("region", { name: de["diagramm.titel"] });
  // Ticket 602: zwei Schritte. Die Arten erscheinen erst nach "Bestimmtes Diagramm", ohne Art lässt sich nichts erzeugen.
  await expect(auswahl.getByRole("button", { name: de["diagramm.art.begriffe"] })).toHaveCount(0);
  await expect(auswahl.getByRole("button", { name: de["diagramm.art.automatisch"] })).toHaveAttribute("aria-pressed", "true");
  await auswahl.getByRole("button", { name: de["diagramm.art.bestimmt"] }).press("Enter");
  await expect(auswahl.getByRole("button", { name: de["diagramm.erzeugen"] })).toBeDisabled();
  await auswahl.getByRole("button", { name: de["diagramm.art.eigene"] }).press("Enter");
  await page.setViewportSize({ width: 390, height: 844 });
  await auswahl.screenshot({ path: `${process.env.TURNED_BILDER ?? "browser/ergebnisse"}/diagramm-arten-390.png` });
  expect(await auswahl.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1280, height: 720 });
  await auswahl.screenshot({ path: `${process.env.TURNED_BILDER ?? "browser/ergebnisse"}/diagramm-arten-1280.png` });
  await expect(auswahl.getByRole("textbox", { name: de["diagramm.eigene_form"] })).toBeFocused();
  await expect(auswahl.getByRole("button", { name: de["diagramm.erzeugen"] })).toBeDisabled();
  await auswahl.getByRole("button", { name: de["diagramm.art.begriffe"] }).click();
  await auswahl.getByRole("button", { name: de["diagramm.machart.hochwertig"] }).press("Enter");
  await auswahl.getByRole("textbox").fill("Nachlast");
  await auswahl.getByRole("button", { name: de["diagramm.erzeugen"] }).click();

  await expect(page.getByText(de["turny.diagramm_unbrauchbar"])).toBeVisible();
  await page.screenshot({ path: `${process.env.TURNED_BILDER ?? "browser/ergebnisse"}/diagramm-misslungen.png` });
  await page.getByRole("button", { name: de["session.nochmal"] }).click();

  const chat = page.getByRole("region", { name: de["schritt.gespraech"] });
  await expect(chat.getByText(BITTE)).toBeVisible();
  await expect(chat.getByRole("img", { name: "Nachlast und Herzarbeit" }).locator("svg")).toBeVisible();
  // Ticket 549: In einem niedrigen Verlauf staucht das Gespräch das Diagramm nicht zu einem Streifen.
  await page.setViewportSize({ width: 1280, height: 400 });
  const gestaucht = await chat.getByRole("img", { name: "Nachlast und Herzarbeit" }).evaluate((bild) => bild.scrollHeight - bild.clientHeight);
  expect(gestaucht).toBeLessThanOrEqual(1);
  await expect(chat.getByText("```svg")).toHaveCount(0);
  await expect(auswahl).toHaveCount(0);
  const eingabe = { art: "begriffe", worueber: "Nachlast", form: "", machart: "hochwertig" };
  expect(eingaben).toEqual([eingabe, eingabe]);
  expect(fuerExcalidraw).toEqual([]);
  await expect(zug.getByText(frage)).toBeVisible();

  // Ticket 604: Beim nächsten Mal ist die zuletzt benutzte Machart gewählt.
  await zug.getByRole("button", { name: de["turny_fragen.knopf"] }).click();
  await page.getByRole("menuitem", { name: de["turny_fragen.diagramm"] }).click();
  await expect(auswahl.getByRole("button", { name: de["diagramm.machart.hochwertig"] })).toHaveAttribute("aria-pressed", "true");
});

// Ticket 374: "Turny soll …" ist ein Dropdown unter dem Pfeil, rechtsbündig, über dem übrigen Inhalt. Klick daneben und
// Escape schliessen es.
test("Turny soll …: Dropdown rechtsbündig unter dem Pfeil, Escape und Klick daneben schliessen es", async ({ person: { page } }) => {
  const dokumentId = await themaMitSkript(page);
  await turnyAbfangen(page, dokumentId);
  const frage = "Ein Patient nimmt neu einen ACE-Hemmer. Was ändert sich für sein Herz?";
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const dokumente: Gespraech["dokumente"] = [{ kurz: "D1", id: dokumentId, dateiname: "skript.pdf", art: "pdf" }];
    const gespraech: Gespraech = { nachrichten: [], offen: { art: "lernzielfrage", text: frage }, dokumente, bewertungen: [], grobfragen: [], hinweise: [] };
    await route.fulfill({ json: gespraech });
  });
  await sessionStarten(page);

  const zug = page.getByRole("tabpanel");
  const pfeil = zug.getByRole("button", { name: de["turny_fragen.knopf"] });
  const gruppe = zug.locator(".senden-gruppe");
  const menue = page.getByRole("menu", { name: de["turny_fragen.soll"] });
  await expect(menue).toHaveCount(0);
  await pfeil.click();
  await expect(menue).toBeVisible();
  // Ticket 763: die Reihenfolge des Gründers.
  await expect(menue.getByRole("menuitem")).toHaveText([de["turny_fragen.nebenfrage"], de["turny_fragen.einfacher"], de["turny_fragen.diagramm"]].map((text) => new RegExp(`${text}$`)));
  const g = await gruppe.boundingBox();
  const m = await menue.boundingBox();
  if (!g || !m) throw new Error("Pille oder Dropdown ohne Ausmasse");
  expect(m.y).toBeGreaterThanOrEqual(g.y + g.height - 1);
  expect(Math.abs(m.x + m.width - (g.x + g.width))).toBeLessThanOrEqual(2);
  expect(await menue.evaluate((e) => getComputedStyle(e).boxShadow)).not.toBe("none");
  // Es liegt über dem übrigen Inhalt: Der Punkt in seiner Mitte trifft das Dropdown selbst.
  expect(await menue.evaluate((e) => {
    const r = e.getBoundingClientRect();
    return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  })).toBe(true);

  await page.keyboard.press("Escape");
  await expect(menue).toHaveCount(0);
  await pfeil.click();
  await expect(menue).toBeVisible();
  await zug.getByText(frage).click();
  await expect(menue).toHaveCount(0);
});

// Ticket 763: "einfacher erklären" schickt genau eine Bitte ab, öffnet die Karte und lässt Getipptes stehen.
test("Einfacher erklären: im Hauptchat und in der Karte je eine Bitte, das Getippte bleibt", async ({ person: { page } }) => {
  const dokumentId = await themaMitSkript(page);
  await turnyAbfangen(page, dokumentId);
  const frage = "Ein Patient nimmt neu einen ACE-Hemmer. Was ändert sich für sein Herz?";
  const TURNY = "Die Nachlast ist der Druck, gegen den das Herz pumpt.";
  const nebenfragen: NonNullable<Gespraech["nebenfragen"]> = [];
  const eingaben: unknown[] = [];
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const gespraech: Gespraech = { nachrichten: [], offen: { art: "lernzielfrage", text: frage }, dokumente: [], bewertungen: [], grobfragen: [], hinweise: [], nebenfragen };
    await route.fulfill({ json: gespraech });
  });
  await page.route("**/api/sessions/*/nebenfragen", async (route) => {
    eingaben.push(route.request().postDataJSON());
    nebenfragen.push({ id: crypto.randomUUID(), frage: de["turny_fragen.einfacher_bitte"], rueckfrage: null, gedanke: null, antwort: TURNY, zeitpunkt: new Date().toISOString() });
    const fertig = { art: "fertig", nachricht: { id: crypto.randomUUID(), rolle: "turny", text: TURNY, zeitpunkt: new Date().toISOString() } };
    await route.fulfill({ headers: { "content-type": "text/event-stream" }, body: `data: ${JSON.stringify(fertig)}\n\n` });
  });
  await sessionStarten(page);

  await page.getByRole("tabpanel").getByRole("button", { name: de["turny_fragen.knopf"] }).click();
  await page.getByRole("menuitem", { name: de["turny_fragen.einfacher"] }).click();
  const karte = page.getByRole("region", { name: de["nebenfrage.titel"] });
  await expect(karte.getByText(TURNY)).toHaveCount(1);
  const feld = karte.getByRole("textbox", { name: de["nebenfrage.eingabe"] });
  await feld.fill("Noch nicht fertig");
  await karte.getByRole("button", { name: de["turny_fragen.knopf"] }).click();
  await page.getByRole("menuitem", { name: de["turny_fragen.einfacher"] }).click();
  await expect(karte.getByText(TURNY)).toHaveCount(2);
  await expect(feld).toHaveText("Noch nicht fertig");
  expect(eingaben).toMatchObject([{ einfacher: "hauptchat" }, { einfacher: "nebenfrage" }]);
});

// Ticket 374: Das Feld der Nebenfrage hat denselben Pfeil. "als Diagramm erklären" zeigt das Diagramm in der Karte.
test("Nebenfrage: Pfeil mit Dropdown, Diagramm erscheint in der Karte der Nebenfrage", async ({ person: { page } }) => {
  const dokumentId = await themaMitSkript(page);
  await turnyAbfangen(page, dokumentId);
  const frage = "Ein Patient nimmt neu einen ACE-Hemmer. Was ändert sich für sein Herz?";
  const BITTE = "Visualisiere als Begriffe und Aufbau: Nachlast";
  const TURNY = "```svg\n<svg viewBox=\"0 0 720 88\"><title>Nachlast und Herzarbeit</title><rect x=\"24\" y=\"20\" width=\"160\" height=\"48\" fill=\"#e3f1e8\"/><rect x=\"300\" y=\"20\" width=\"176\" height=\"48\"/><text x=\"104\" y=\"49\" text-anchor=\"middle\">Druck</text></svg>\n```";
  const nebenfragen: NonNullable<Gespraech["nebenfragen"]> = [];
  const eingaben: unknown[] = [];
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const dokumente: Gespraech["dokumente"] = [{ kurz: "D1", id: dokumentId, dateiname: "skript.pdf", art: "pdf" }];
    const gespraech: Gespraech = { nachrichten: [], offen: { art: "lernzielfrage", text: frage }, dokumente, bewertungen: [], grobfragen: [], hinweise: [], nebenfragen };
    await route.fulfill({ json: gespraech });
  });
  await page.route("**/api/sessions/*/nebenfragen", async (route) => {
    eingaben.push(route.request().postDataJSON());
    nebenfragen.push({ id: crypto.randomUUID(), frage: BITTE, rueckfrage: null, gedanke: null, antwort: TURNY, zeitpunkt: new Date().toISOString() });
    const fertig = { art: "fertig", nachricht: { id: crypto.randomUUID(), rolle: "turny", text: TURNY, zeitpunkt: new Date().toISOString() } };
    await route.fulfill({
      headers: { "content-type": "text/event-stream" },
      body: `event: stueck\ndata: ${JSON.stringify({ art: "stueck", text: TURNY })}\n\nevent: fertig\ndata: ${JSON.stringify(fertig)}\n\n`,
    });
  });
  await sessionStarten(page);

  const zug = page.getByRole("tabpanel");
  await zug.getByRole("button", { name: de["turny_fragen.knopf"] }).click();
  await page.getByRole("menuitem", { name: de["turny_fragen.nebenfrage"] }).click();
  const karte = page.getByRole("region", { name: de["nebenfrage.titel"] });
  await expect(karte).toBeVisible();
  const pfeil = karte.getByRole("button", { name: de["turny_fragen.knopf"] });
  await pfeil.click();
  const menue = karte.getByRole("menu", { name: de["turny_fragen.soll"] });
  await expect(menue).toBeVisible();
  await expect(menue.getByRole("menuitem")).toHaveCount(3);
  await menue.getByRole("menuitem", { name: de["turny_fragen.diagramm"] }).click();
  const auswahl = karte.getByRole("region", { name: de["diagramm.titel"] });
  await auswahl.getByRole("button", { name: de["diagramm.art.bestimmt"] }).click();
  await auswahl.getByRole("button", { name: de["diagramm.art.begriffe"] }).click();
  await auswahl.getByRole("textbox").fill("Nachlast");
  await auswahl.getByRole("button", { name: de["diagramm.erzeugen"] }).click();

  await expect(karte.getByRole("img", { name: "Nachlast und Herzarbeit" }).locator("svg")).toBeVisible();
  await expect(karte.getByText("```svg")).toHaveCount(0);
  expect(eingaben).toMatchObject([{ diagramm: { art: "begriffe", worueber: "Nachlast", form: "", machart: "schnell" } }]);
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
    { art: "turny_fragen", weg: "diagramm", text: "Nachlast als Zeitstrahl", zeichnen: "zeit" },
  ];
  const zeichnungen: unknown[] = [];
  await page.route("**/api/sessions/*/zeichnung", async (route) => {
    zeichnungen.push(route.request().postDataJSON());
    await route.fulfill({ status: 502, json: { code: "turny_fehler" } });
  });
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
  // Ticket 406: Senden bleibt gesperrt, bis die Person eine Stufe wählt.
  await zug.getByRole("slider", { name: de["schritt.sicherheit"] }).click();
  await senden.click();
  const feld = page.getByRole("region", { name: de["nebenfrage.titel"] });
  await expect(feld.getByRole("textbox", { name: de["nebenfrage.eingabe"] })).toHaveText("Was ist eigentlich die Nachlast?");

  await antwortfeld.fill("Zeig mir die Nachlast als Diagramm");
  await zug.getByRole("slider", { name: de["schritt.sicherheit"] }).click();
  await senden.click();
  const auswahl = page.getByRole("region", { name: de["diagramm.titel"] });
  await expect(auswahl.getByRole("textbox")).toHaveValue("Nachlast");
  // Ticket 767: Der Klick auf "Senden" lag neben der Karte und lässt sie offen.
  await expect(feld).toBeVisible();
  await expect(zug.getByText(frage)).toBeVisible();

  // Ticket 604: Nennt die Bitte die Art, zeichnet die Auswahl in der Machart "Nachbearbeitbar" sofort, genau einmal.
  await antwortfeld.fill("Nachlast als Zeitstrahl");
  await zug.getByRole("slider", { name: de["schritt.sicherheit"] }).click();
  await senden.click();
  await expect(auswahl.getByText(de["diagramm.zeichnung_fehler"])).toBeVisible();
  expect(zeichnungen).toEqual([{ art: "zeit", worueber: "Nachlast als Zeitstrahl", form: "" }]);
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
  await page.route("**/api/meldungen/entwicklung", async (route) => {
    gesendet.push(route.request().postDataJSON());
    await route.fulfill({ status: 204 });
  });
  await sessionStarten(page);
  const zug = page.getByRole("tabpanel");
  await zug.getByRole("textbox", { name: de["schritt.eingabe"] }).fill("Den Kreislauf grob.");
  await zug.getByRole("slider", { name: de["schritt.sicherheit"] }).click();
  await zug.getByRole("button", { name: de["schritt.senden"] }).click();
  const gespraech = page.getByRole("region", { name: de["schritt.gespraech"] });
  await expect(gespraech.getByText("ACE-Hemmer senken die Nachlast.", { exact: false }).first()).toBeVisible();

  await gespraech.getByRole("button", { name: de["melden.fahne_titel"], exact: true }).first().click();

  const fenster = page.getByRole("dialog", { name: de["melden.titel.turny"] });
  const absenden = fenster.getByRole("button", { name: de["melden.absenden"] });
  await expect(absenden).toBeDisabled();
  await expect(fenster.getByRole("checkbox", { name: de["melden.kontext"] })).toBeChecked();
  await expect(fenster.getByText(de["melden.kontext.hilfe"])).toBeVisible();
  await expect(fenster.getByText(de["melden.an.turny"])).toBeVisible();
  await fenster.getByRole("button", { name: de["melden.kategorie.frage_unklar"] }).click();
  await fenster.getByRole("button", { name: de["melden.kategorie.zu_schwer"] }).click();
  await expect(absenden).toBeEnabled();
  await absenden.click();

  await expect(fenster).toBeHidden();
  await expect(page.getByRole("status").filter({ hasText: de["melden.danke"] })).toBeVisible();
  await expect(gespraech).toBeVisible();
  expect(gesendet).toEqual([
    expect.objectContaining({ text: expect.stringContaining(`Kategorien: ${de["melden.kategorie.frage_unklar"]}, ${de["melden.kategorie.zu_schwer"]}`) }),
  ]);
});

// Ticket 403: Ein Griff an der unteren linken Ecke des Nebenfensters zieht Breite des rechten Bereichs und Höhe zugleich. Beides bleibt im Browser gespeichert.
test("Nebenfenster: der Griff an der Ecke zieht Breite und Höhe, mit Maus und Tastatur, und beides gilt nach dem Neuladen", async ({ person: { page } }) => {
  await page.setViewportSize({ width: 1400, height: 1000 });
  const dokumentId = await themaMitSkript(page);
  await turnyAbfangen(page, dokumentId);
  const zeit = new Date().toISOString();
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const gespraech: Gespraech = {
      nachrichten: [],
      offen: { art: "einschaetzung", text: FRAGE },
      dokumente: [{ kurz: "D1", id: dokumentId, dateiname: "skript.pdf", art: "pdf" }],
      bewertungen: [],
      hinweise: [],
      grobfragen: [],
      nebenfragen: [
        ...[1, 2, 3].map(() => ({ id: crypto.randomUUID(), frage: "Was ist die Nachlast?", rueckfrage: "Was denkst du?", gedanke: "Druck", antwort: "Genau, der Druck, gegen den das Herz pumpt.", zeitpunkt: zeit })),
        { id: crypto.randomUUID(), frage: "Und die Vorlast?", rueckfrage: "Was denkst du dazu?", gedanke: null, antwort: null, zeitpunkt: zeit },
      ],
    };
    await route.fulfill({ json: gespraech });
  });
  await sessionStarten(page);
  // Turnys Rückfrage öffnet die Karte, "Anheften" dockt sie im Nebenfenster an.
  const anheften = () => page.getByRole("button", { name: de["karte.anheften"] }).click();
  await anheften();

  const fenster = page.getByRole("region", { name: de["neben.titel"] });
  const griff = fenster.getByRole("separator", { name: de["neben.groesse"] });
  const hoehe = () => fenster.evaluate((f) => Math.round(f.getBoundingClientRect().height));
  await expect(griff).toBeVisible();
  await expect(griff).toHaveAttribute("title", de["neben.groesse_ziehen"]);
  const seite = page.locator(".schritt-seite");
  const breite = () => seite.evaluate((f) => Math.round(f.getBoundingClientRect().width));
  const vorher = await hoehe();
  const breitVorher = await breite();

  // Maus: 100 px nach unten macht das Fenster 100 px höher, 50 px nach links den rechten Bereich 50 px breiter.
  const kasten = await griff.boundingBox();
  if (!kasten) throw new Error("Griff ohne Kasten");
  const x = kasten.x + kasten.width / 2;
  const y = kasten.y + kasten.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 50, y + 100, { steps: 5 });
  await page.mouse.up();
  await expect.poll(hoehe).toBe(vorher + 100);
  await expect.poll(breite).toBe(breitVorher + 50);

  // Tastatur: Pfeil runter 20 px höher, Pfeil hoch 20 px niedriger.
  await griff.focus();
  await page.keyboard.press("ArrowDown");
  await expect.poll(hoehe).toBe(vorher + 120);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect.poll(hoehe).toBe(vorher + 80);

  // Pfeile links und rechts ändern die Breite wie beim Breitengriff.
  await page.keyboard.press("ArrowLeft");
  await expect.poll(breite).toBe(breitVorher + 70);
  await page.keyboard.press("ArrowRight");
  await expect.poll(breite).toBe(breitVorher + 50);

  // Grenzen: Ganz hoch bleibt Kopf, Verlauf und Fuss sichtbar, ganz runter bleiben 120 px für den Reiter darunter.
  await page.keyboard.press("Home");
  const zug = page.getByRole("tabpanel");
  await expect.poll(async () => (await zug.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(120);
  await page.keyboard.press("End");
  const klein = await hoehe();
  expect(klein).toBeGreaterThan(100);
  expect(klein).toBeLessThan(vorher);
  await page.keyboard.press("Home");
  const gross = await hoehe();
  expect(gross).toBeGreaterThan(vorher + 80);

  // Vergrössern und Verkleinern arbeiten weiter, Verkleinern kehrt zur gezogenen Höhe zurück.
  await fenster.getByRole("button", { name: de["neben.vergroessern"] }).click();
  await expect(zug).toBeHidden();
  await fenster.getByRole("button", { name: de["neben.verkleinern"] }).click();
  await expect(zug).toBeVisible();
  await expect.poll(hoehe).toBe(gross);

  // Neuladen: Die gezogene Höhe gilt weiter. Der Klick auf "Verkleinern" nahm dem Griff den Fokus.
  await griff.focus();
  await page.keyboard.press("End");
  const breitKlein = await breite();
  await page.reload();
  await sessionStarten(page);
  await anheften();
  await expect.poll(hoehe).toBe(klein);
  await expect.poll(breite).toBe(breitKlein);
});
