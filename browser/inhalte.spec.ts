import type { Page } from "@playwright/test";
import { diagrammSchema, dokumentHochgeladenSchema, dokumentSchema, lernzielListeSchema, notizSchema, sessionSchema, skizzeSchema, themaSchema, type Gespraech, type PlanSchritt } from "../src/shared/schemas";
import { pngBauen } from "../test/png";
import { de, expect, kartenEinfuegen, leisteOeffnen, sessionstatusSetzen, test } from "./fixtures";

// Ticket 36: Inhalte nach Art. Ein Eintrag unter Inhalte in der Seitenleiste öffnet die Seite seiner Art, wie im
// Mockup. Jede Seite sucht im Browser über Titel und Text ihrer Einträge (04-oberflaeche.md, Zeile "Inhalte").

const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };

/** Öffnet über die Seitenleiste, Reiter Inhalte, die Seite einer Art und gibt sie zurück. */
async function seiteOeffnen(page: Page, name: string) {
  const nav = await leisteOeffnen(page);
  await nav.getByRole("tab", { name: de["leiste.reiter.inhalte"] }).click();
  await nav.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await expect(nav).toBeHidden();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  return page.getByRole("main");
}

/** Absatz, wie BlockNote ihn speichert. */
function absatz(id: string, text: string) {
  return {
    id,
    type: "paragraph",
    props: { backgroundColor: "default", textColor: "default", textAlignment: "left" },
    content: [{ type: "text", text, styles: {} }],
    children: [],
  };
}

async function notizAnlegen(page: Page, titel: string, text: string) {
  const notiz = notizSchema.parse(await (await page.request.post("/api/notizen", { headers: ursprung, data: {} })).json());
  const geaendert = await page.request.patch(`/api/notizen/${notiz.id}`, { headers: ursprung, data: { titel, inhalt: [absatz("a", text)] } });
  expect(geaendert.ok()).toBe(true);
}

async function themaMitLernzielen(page: Page) {
  const thema = themaSchema.parse(await (await page.request.post("/api/themen", { headers: ursprung, data: { name: "Herzinsuffizienz" } })).json());
  const lernziele = lernzielListeSchema.parse(
    await (
      await page.request.post(`/api/themen/${thema.id}/lernziele`, {
        headers: ursprung,
        data: {
          lernziele: [
            { wortlaut: "die Ursachen nennen", denkstufe: "remember", erkennbarAn: "nennt Ischämie und Hypertonie" },
            { wortlaut: "die Wirkung der ACE-Hemmer erklären", denkstufe: "understand", erkennbarAn: "" },
          ],
        },
      })
    ).json(),
  );
  return { thema, lernziele };
}

/** Die Session braucht zum Öffnen Plan und Gespräch. Beides kommt abgefangen, das Modell schreibt hier nicht. */
async function planUndGespraechAbfangen(page: Page) {
  await page.route("**/api/sessions/*/plan", async (route) => {
    const gelesen = sessionSchema.parse(
      await (await route.fetch({ method: "GET", url: route.request().url().replace(/\/plan$/, "") })).json(),
    );
    const plan: PlanSchritt[] = [{ nr: 1, name: "Ursachen", status: "laeuft", voraussetzungen: [], gruppe: null, lernziele: [] }];
    await route.fulfill({ status: 201, json: { ...gelesen, plan } });
  });
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const gespraech: Gespraech = { nachrichten: [], offen: null, dokumente: [], bewertungen: [], grobfragen: [], hinweise: [] };
    await route.fulfill({ json: gespraech });
  });
}

/** Lädt einen Text über die API hoch, in ein Thema oder ohne Thema, und wartet, bis er eingelesen ist. */
async function textHochladen(page: Page, themaId: string | null, name: string, text: string) {
  const antwort = await page.request.post(themaId === null ? "/api/dokumente" : `/api/themen/${themaId}/dokumente`, {
    headers: ursprung,
    multipart: { datei: { name, mimeType: "text/plain", buffer: Buffer.from(text) }, nichtVertraulich: "true" },
  });
  const { id } = dokumentHochgeladenSchema.parse(await antwort.json());
  await expect
    .poll(async () => dokumentSchema.parse(((await (await page.request.get(`/api/dokumente/${id}`)).json()) as { dokument: unknown }).dokument).status, {
      timeout: 30_000,
    })
    .toBe("bereit");
  return id;
}

async function skizzeAnlegen(page: Page, titel: string, text: string) {
  const angelegt = await page.request.post("/api/skizzen", {
    headers: ursprung,
    multipart: {
      titel,
      unterSkizzen: "true",
      szene: JSON.stringify({ elements: [{ id: "t1", type: "text", x: 0, y: 0, text }], files: {} }),
      bild: { name: "skizze.png", mimeType: "image/png", buffer: Buffer.from(pngBauen(40, 20)) },
    },
  });
  return skizzeSchema.pick({ id: true }).parse(await angelegt.json()).id;
}

test("Notizen: die Suche findet im Text, ein Klick öffnet die Notiz", async ({ person: { page } }) => {
  await notizAnlegen(page, "Herzzyklus", "Systole vor Diastole");
  await notizAnlegen(page, "Niere", "Die Henle-Schleife konzentriert den Harn");
  await page.reload();

  const seite = await seiteOeffnen(page, de["leiste.inhalte.notizen"]);
  const liste = seite.getByRole("list", { name: de["leiste.inhalte.notizen"] });
  await expect(liste.getByRole("listitem")).toHaveCount(2);
  await seite.getByRole("searchbox", { name: de["inhalte.suche.notizen"] }).fill("henle");
  await expect(liste.getByRole("listitem")).toHaveCount(1);
  await expect(liste).toContainText("Niere");
  await seite.getByRole("searchbox", { name: de["inhalte.suche.notizen"] }).fill("gibt es nicht");
  await expect(seite.getByText(de["inhalte.nichts"])).toBeVisible();
  await seite.getByRole("searchbox", { name: de["inhalte.suche.notizen"] }).fill("systole");
  await liste.getByRole("button", { name: /Herzzyklus/ }).click();

  await expect(page.getByRole("textbox", { name: de["notiz.titel"] })).toHaveValue("Herzzyklus");
});

test("Notizen: + Neue Notiz auf der Seite legt eine Notiz an und öffnet sie (Ticket 188)", async ({ person: { page } }) => {
  const seite = await seiteOeffnen(page, de["leiste.inhalte.notizen"]);
  await seite.getByRole("button", { name: new RegExp(`${de["leiste.inhalte.neue_notiz"]}$`) }).click();

  await expect(page.getByRole("textbox", { name: de["notiz.titel"] })).toBeVisible();
});

test("Lernziele: nach Thema gruppiert, Reiter nach Mitschrift mit Hilfe, ein Klick öffnet Mitschrift oder Thema", async ({
  person: { page },
}) => {
  const { thema, lernziele } = await themaMitLernzielen(page);
  const [l1] = lernziele;
  if (!l1) throw new Error("Testdaten: Lernziel fehlt");
  const session = sessionSchema.parse(
    await (await page.request.post("/api/sessions", { headers: ursprung, data: { themaId: thema.id, lernzielIds: [l1.id] } })).json(),
  );
  const geaendert = await page.request.patch(`/api/sessions/${session.id}/mitschrift`, {
    headers: ursprung,
    data: { markdown: "## Fähigkeiten\n### Ursachen nennen\nIschämie, Hypertonie" },
  });
  expect(geaendert.ok()).toBe(true);
  await page.reload();

  const seite = await seiteOeffnen(page, de["leiste.inhalte.lernziele"]);
  const gruppe = seite.getByRole("region", { name: "Herzinsuffizienz" });
  const erstes = gruppe.getByRole("button", { name: /L1/ });
  const zweites = gruppe.getByRole("button", { name: /L2/ });
  await expect(erstes).toContainText("die Ursachen nennen");
  await expect(erstes).toContainText(de["lernziele.denkstufe.remember"]);
  await expect(erstes).toContainText(de["stand.open"]);
  await expect(erstes).toContainText(session.name);
  await expect(zweites).toContainText(de["inhalte.lernziele.keine_mitschrift"]);
  await expect(seite.getByRole("img", { name: de["inhalte.lernziele.reiter_hilfe"] })).toBeVisible();
  await expect(seite.getByRole("img", { name: de["inhalte.stand_hilfe"] })).toBeVisible();

  const reiter = seite.getByRole("group", { name: de["inhalte.filter"] });
  await expect(reiter.getByRole("button")).toHaveText([
    `${de["inhalte.lernziele.alle"]} · 2`,
    `${de["inhalte.lernziele.in_mitschrift"]} · 1`,
    `${de["inhalte.lernziele.in_keiner"]} · 1`,
  ]);
  await reiter.getByRole("button", { name: new RegExp(`^${de["inhalte.lernziele.in_keiner"]}`) }).click();
  await expect(erstes).toBeHidden();
  await expect(zweites).toBeVisible();
  await reiter.getByRole("button", { name: new RegExp(`^${de["inhalte.lernziele.alle"]}`) }).click();

  await seite.getByRole("searchbox", { name: de["inhalte.suche.lernziele"] }).fill("hypertonie");
  await expect(erstes).toBeVisible();
  await expect(zweites).toBeHidden();
  await seite.getByRole("searchbox", { name: de["inhalte.suche.lernziele"] }).fill("");

  // Ohne Mitschrift öffnet ein Klick das Thema, mit Mitschrift die Session mit der Mitschrift im Viewer wie im Mockup.
  await zweites.click();
  await expect(page.getByRole("heading", { level: 1, name: thema.name })).toBeVisible();
  await seiteOeffnen(page, de["leiste.inhalte.lernziele"]);
  await planUndGespraechAbfangen(page);
  await page.getByRole("main").getByRole("button", { name: /L1/ }).click();
  await expect(page.getByRole("tab", { name: de["schritt.reiter.viewer"], selected: true })).toBeVisible();
  await expect(page.getByRole("tabpanel").getByRole("heading", { name: de["viewer.mitschrift_eintrag"] })).toBeVisible();
  await expect(page.getByText("Ischämie, Hypertonie")).toBeVisible();
});

test("Karten: Tabelle mit Stand und Fällig wie im Mockup, ein Klick öffnet die Karte, Abfragen und Zur Auswahl", async ({
  person: { page },
}) => {
  const { lernziele } = await themaMitLernzielen(page);
  const karten = (await kartenEinfuegen(
    lernziele.map((l) => ({ id: l.id, kurznummer: l.kurznummer })),
    [
      { frage: "Welche Ursachen hat eine Herzinsuffizienz?", antwort: "Ischämie, Hypertonie" },
      { frage: "Wie wirken ACE-Hemmer?", antwort: "Sie senken die Nachlast" },
    ],
  )) as { id: string }[];
  await page.request.patch(`/api/karten/${karten[1]?.id ?? ""}`, { headers: ursprung, data: { unklar: true } });
  await page.reload();

  const seite = await seiteOeffnen(page, de["leiste.inhalte.karten"]);
  await expect(seite.getByText("2 von 2 Karten · alle Themen")).toBeVisible();
  const tabelle = seite.getByRole("table", { name: de["leiste.inhalte.karten"] });
  await expect(tabelle.getByRole("columnheader")).toHaveText([de["inhalte.karten.karte"], de["inhalte.karten.stand"], de["inhalte.karten.faellig"], ""]);
  // Ticket 214: Die Löschspalte zeigt keinen Kopf, Bildschirmleser lesen "Löschen".
  await expect(tabelle.getByRole("columnheader").nth(3)).toHaveAccessibleName(de["loeschen"]);
  const zeile = tabelle.getByRole("row", { name: /Wie wirken ACE-Hemmer/ });
  // Unter der Frage Thema und Kurznummer, die Markierung "?" wie im Mockup; Stand ist der des Lernziels.
  await expect(zeile).toContainText("Herzinsuffizienz · L2 · ?");
  await expect(zeile).toContainText(de["stand.open"]);
  await expect(zeile).toContainText(de["inhalte.karten.heute_faellig"]);

  await seite.getByRole("searchbox", { name: de["inhalte.suche.karten"] }).fill("nachlast");
  await expect(tabelle.getByRole("row")).toHaveCount(2);
  await expect(seite.getByText("1 von 2 Karten · alle Themen")).toBeVisible();

  // Ein Klick auf die Karte öffnet sie selbst, wie TL.startItem im Mockup, nicht ihr Thema (Nutzer, 14.12.2026).
  await zeile.getByRole("button", { name: /Wie wirken ACE-Hemmer/ }).click();
  await expect(page.getByRole("heading", { name: `${de["leiste.inhalte.karten"]} · 1 / 1` })).toBeVisible();
  await expect(page.getByText("Wie wirken ACE-Hemmer?")).toBeVisible();
  await page.getByRole("button", { name: de["wiederholen.beenden"] }).click();

  const zurueck = page.getByRole("main");
  await expect(zurueck.getByRole("heading", { level: 1, name: de["leiste.inhalte.karten"] })).toBeVisible();
  await zurueck.getByRole("row", { name: /Welche Ursachen/ }).getByRole("button", { name: de["inhalte.karten.abfragen"] }).click();
  await expect(page.getByText("Welche Ursachen hat eine Herzinsuffizienz?")).toBeVisible();
  await expect(page.getByRole("heading", { name: `${de["leiste.inhalte.karten"]} · 1 / 1` })).toBeVisible();
  await page.getByRole("button", { name: de["wiederholen.beenden"] }).click();

  await page.getByRole("main").getByRole("button", { name: de["inhalte.karten.zur_auswahl"] }).click();
  await expect(page.getByRole("heading", { name: de["grosse_liste.titel"], level: 1 })).toBeVisible();
});

test("Mitschriften: Raster mit Status, Konzepten und Öffnen wie im Mockup, Suche im Text der Blöcke", async ({ person: { page } }) => {
  const sessions = [];
  for (const [schwerpunkt, markdown] of [
    ["Nachlast", "## Konzepte\n### Nachlast\nDruck, gegen den das Herz pumpt\n### Vorlast\nFüllung"],
    ["Niere", "## Fakten\nDie Henle-Schleife konzentriert den Harn"],
  ] as const) {
    const session = sessionSchema.parse(
      await (await page.request.post("/api/sessions", { headers: ursprung, data: { themaId: null, schwerpunkt } })).json(),
    );
    const geaendert = await page.request.patch(`/api/sessions/${session.id}/mitschrift`, { headers: ursprung, data: { markdown } });
    expect(geaendert.ok()).toBe(true);
    sessions.push(session);
  }
  const [nachlast, niere] = sessions;
  if (!nachlast || !niere) throw new Error("Testdaten: Sessions fehlen");
  await page.reload();

  const seite = await seiteOeffnen(page, de["leiste.inhalte.mitschriften"]);
  await expect(seite.getByText(de["inhalte.mitschriften.unterzeile"])).toBeVisible();
  const raster = seite.getByRole("list", { name: de["leiste.inhalte.mitschriften"] });
  const karten = raster.locator("> li");
  await expect(karten).toHaveCount(2);
  const karte = karten.filter({ hasText: nachlast.name });
  await expect(karte.getByText(de["inhalte.mitschriften.status.laeuft"], { exact: true })).toBeVisible();
  await expect(karte).toContainText(`0 ${de["inhalte.mitschriften.lernziele"]} · 2 ${de["inhalte.mitschriften.konzepte"]}`);
  await expect(karte.getByRole("listitem")).toHaveText(["Nachlast", "Vorlast"]);
  await expect(karten.filter({ hasText: niere.name })).toContainText(de["inhalte.mitschriften.keine_konzepte"]);

  await seite.getByRole("searchbox", { name: de["inhalte.suche.mitschriften"] }).fill("herz pumpt");
  await expect(karten.filter({ hasText: niere.name })).toBeHidden();
  await planUndGespraechAbfangen(page);
  await karte.getByRole("button", { name: de["inhalte.oeffnen"] }).click();

  await expect(page.getByRole("tab", { name: de["schritt.reiter.viewer"], selected: true })).toBeVisible();
  await expect(page.getByRole("tabpanel").getByRole("heading", { name: de["viewer.mitschrift_eintrag"] })).toBeVisible();
  await expect(page.getByText("Druck, gegen den das Herz pumpt")).toBeVisible();
});

test("Diagramme: Raster mit Reitern, Herkunft und Bild, Suche über Titel und Code, Eigenes Diagramm im Editor", async ({
  person: { page },
}) => {
  const eigenes = diagrammSchema.parse(await (await page.request.post("/api/diagramme", { headers: ursprung, data: {} })).json());
  const geaendert = await page.request.patch(`/api/diagramme/${eigenes.id}`, {
    headers: ursprung,
    data: { titel: "Frank-Starling", mermaid: "flowchart LR\n  A[Vorlast] --> B[Schlagvolumen]" },
  });
  expect(geaendert.ok()).toBe(true);
  const session = sessionSchema.parse(
    await (await page.request.post("/api/sessions", { headers: ursprung, data: { themaId: null, schwerpunkt: "Nachlast" } })).json(),
  );
  const mitschrift = await page.request.patch(`/api/sessions/${session.id}/mitschrift`, {
    headers: ursprung,
    data: { markdown: "## Konzepte\n### Nachlast\n```mermaid\nflowchart TD\n  X[Druck] --> Y[Arbeit]\n```" },
  });
  expect(mitschrift.ok()).toBe(true);
  await page.reload();

  const seite = await seiteOeffnen(page, de["leiste.inhalte.diagramme"]);
  const reiter = seite.getByRole("group", { name: de["inhalte.filter"] });
  await expect(reiter.getByRole("button")).toHaveText([
    `${de["inhalte.diagramme.alle"]} · 2`,
    `${de["inhalte.diagramme.in_mitschrift"]} · 1`,
    `${de["inhalte.diagramme.nicht_in_mitschrift"]} · 1`,
  ]);
  await expect(seite.getByRole("img", { name: de["inhalte.diagramme.reiter_hilfe"] })).toBeVisible();
  const karten = seite.getByRole("list", { name: de["leiste.inhalte.diagramme"] }).locator("> li");
  await expect(karten).toHaveCount(2);
  const frank = karten.filter({ hasText: "Frank-Starling" });
  await expect(frank.getByText(de["inhalte.diagramme.badge.gespeichert"], { exact: true })).toBeVisible();
  await expect(frank).toContainText(de["inhalte.diagramme.quelle.eigen"]);
  await expect(frank.getByRole("img", { name: de["diagramm.bild"] })).toBeVisible();
  const nachlast = karten.filter({ hasText: "Nachlast" });
  await expect(nachlast.getByText(de["inhalte.diagramme.badge.in_mitschrift"], { exact: true })).toBeVisible();
  await expect(nachlast).toContainText(`${de["inhalte.diagramme.quelle.mitschrift"]} · ${session.name}`);

  await reiter.getByRole("button", { name: new RegExp(`^${de["inhalte.diagramme.in_mitschrift"]}`) }).click();
  await expect(karten).toHaveCount(1);
  await reiter.getByRole("button", { name: new RegExp(`^${de["inhalte.diagramme.alle"]}`) }).click();
  await seite.getByRole("searchbox", { name: de["inhalte.suche.diagramme"] }).fill("schlagvolumen");
  await expect(karten).toHaveCount(1);
  await expect(karten).toContainText("Frank-Starling");
  await frank.getByRole("button", { name: de["inhalte.oeffnen"] }).click();
  await expect(page.getByRole("textbox", { name: de["diagrammansicht.titel"] })).toHaveValue("Frank-Starling");

  await seiteOeffnen(page, de["leiste.inhalte.diagramme"]);
  await page.getByRole("main").getByRole("button", { name: de["inhalte.diagramme.eigenes"] }).click();
  const code = page.getByRole("textbox", { name: de["diagrammansicht.code"] });
  await expect(code).toHaveValue("flowchart LR\n  A[Begriff] --> B[Begriff]");
  await expect(page.getByRole("main")).toContainText(de["diagrammansicht.art.eigen"]);
  await expect(page.getByRole("link", { name: de["diagrammansicht.syntax"] })).toHaveAttribute("href", "https://mermaid.js.org/syntax/flowchart.html");
  await page.getByRole("textbox", { name: de["diagrammansicht.titel"] }).fill("Kreislauf");
  await code.fill("flowchart LR\n  Herz --> Lunge");
  await expect(page.getByRole("region", { name: de["diagrammansicht.vorschau"] }).getByRole("img", { name: de["diagramm.bild"] })).toContainText("Lunge");
  await expect(page.getByText(de["notiz.gespeichert"])).toBeVisible();

  const neu = await seiteOeffnen(page, de["leiste.inhalte.diagramme"]);
  await expect(neu.getByRole("list", { name: de["leiste.inhalte.diagramme"] }).locator("> li").filter({ hasText: "Kreislauf" })).toContainText("Lunge");
});

test("Skizzen: Raster mit Bild, Suche über Titel und Text, ein Klick öffnet die Skizze, Speichern überschreibt sie", async ({
  person: { page },
}) => {
  await skizzeAnlegen(page, "Herzzyklus", "Systole");
  const niere = await skizzeAnlegen(page, "Nephron", "Henle-Schleife");
  await page.reload();

  const seite = await seiteOeffnen(page, de["leiste.inhalte.skizzen"]);
  const raster = seite.getByRole("list", { name: de["leiste.inhalte.skizzen"] });
  await expect(raster.getByRole("listitem")).toHaveCount(2);
  await expect(raster.getByRole("img")).toHaveCount(2);
  await seite.getByRole("searchbox", { name: de["inhalte.suche.skizzen"] }).fill("henle");
  await expect(raster.getByRole("listitem")).toHaveCount(1);

  await raster.getByRole("button", { name: de["skizze.bearbeiten"] }).click();
  const dialog = page.getByRole("dialog", { name: de["skizze.titel_bearbeiten"] });
  await expect(dialog.getByRole("textbox", { name: de["skizze.name"] })).toHaveValue("Nephron");
  await expect(dialog.locator("canvas.interactive")).toBeVisible();
  await dialog.getByRole("textbox", { name: de["skizze.name"] }).fill("Nephron, ergänzt");
  await dialog.getByRole("button", { name: de["skizze.speichern"] }).click();
  await expect(dialog).toBeHidden();

  await expect(raster).toContainText("Nephron, ergänzt");
  const liste = skizzeSchema.pick({ id: true, titel: true }).array().parse(await (await page.request.get("/api/skizzen")).json());
  expect(liste).toHaveLength(2);
  expect(liste.find((s) => s.id === niere)?.titel).toBe("Nephron, ergänzt");
});

test("Quellen: alle Dokumente als Tabelle wie Karten, auch Nicht zugeordnet, Suche im Text, ein Klick öffnet das Dokument", async ({
  person: { page },
}) => {
  const thema = themaSchema.parse(await (await page.request.post("/api/themen", { headers: ursprung, data: { name: "Herzinsuffizienz" } })).json());
  await textHochladen(page, thema.id, "ekg.txt", "Das EKG misst die elektrische Aktivität des Herzens.");
  await textHochladen(page, null, "niere.txt", "Die Henle-Schleife konzentriert den Harn.");
  await page.reload();

  const seite = await seiteOeffnen(page, de["leiste.inhalte.quellen"]);
  await expect(seite.getByText(de["inhalte.anzahl"].replace("{anzahl}", "2"))).toBeVisible();
  const tabelle = seite.getByRole("table", { name: de["leiste.inhalte.quellen"] });
  await expect(tabelle.getByRole("columnheader")).toHaveText([de["inhalte.quellen.quelle"], de["inhalte.quellen.art"], de["inhalte.quellen.hochgeladen"], ""]);
  // Ticket 212: Die Löschspalte zeigt keinen Kopf, Bildschirmleser lesen "Löschen".
  await expect(tabelle.getByRole("columnheader").nth(3)).toHaveAccessibleName(de["loeschen"]);
  await expect(tabelle.getByRole("row", { name: /ekg\.txt/ })).toContainText("Herzinsuffizienz");
  await expect(tabelle.getByRole("row", { name: /ekg\.txt/ })).toContainText(de["upload.art.text"]);
  await expect(tabelle.getByRole("row", { name: /niere\.txt/ })).toContainText(de["leiste.nicht_zugeordnet"]);

  await seite.getByRole("searchbox", { name: de["inhalte.suche.quellen"] }).fill("henle");
  await expect(tabelle.getByRole("row")).toHaveCount(2);
  await tabelle.getByRole("button", { name: /niere\.txt/ }).click();

  await expect(page.getByRole("heading", { level: 1, name: "niere.txt" })).toBeVisible();
});

test("Sessions: Karten wie Mitschriften mit Status, Thema und Datum, Suche, ein Klick öffnet die Session", async ({ person: { page } }) => {
  const { thema, lernziele } = await themaMitLernzielen(page);
  const starten = async (data: object) =>
    sessionSchema.parse(await (await page.request.post("/api/sessions", { headers: ursprung, data })).json());
  const ekg = await starten({ themaId: thema.id, schwerpunkt: "EKG lesen", lernzielIds: [lernziele[0]?.id] });
  const niere = await starten({ themaId: null, schwerpunkt: "Henle-Schleife" });
  const lunge = await starten({ themaId: null, schwerpunkt: "Alveolen" });
  await sessionstatusSetzen(ekg.id, "abgeschlossen");
  await sessionstatusSetzen(lunge.id, "unterbrochen");
  await page.reload();

  const seite = await seiteOeffnen(page, de["leiste.inhalte.sessions"]);
  await expect(seite.getByText(de["inhalte.anzahl"].replace("{anzahl}", "3"))).toBeVisible();
  const karten = seite.getByRole("list", { name: de["leiste.inhalte.sessions"] }).locator("> li");
  await expect(karten).toHaveCount(3);
  const ekgKarte = karten.filter({ hasText: ekg.name });
  await expect(ekgKarte.getByText(de["inhalte.mitschriften.status.abgeschlossen"], { exact: true })).toBeVisible();
  await expect(ekgKarte).toContainText(`${thema.name} · `);
  await expect(karten.filter({ hasText: lunge.name }).getByText(de["inhalte.mitschriften.status.unterbrochen"], { exact: true })).toBeVisible();
  await expect(karten.filter({ hasText: niere.name }).getByText(de["inhalte.mitschriften.status.laeuft"], { exact: true })).toBeVisible();

  await seite.getByRole("searchbox", { name: de["inhalte.suche.sessions"] }).fill("henle");
  await expect(karten).toHaveCount(1);
  await planUndGespraechAbfangen(page);
  // Der Test endet erst, wenn der abgefangene Plan geliefert ist, sonst bricht das Abfangen beim Aufräumen ab.
  const planGeliefert = page.waitForResponse((r) => r.url().endsWith(`/api/sessions/${niere.id}/plan`));
  await karten.getByRole("button", { name: de["inhalte.oeffnen"] }).click();

  await expect(page.getByRole("heading", { level: 1, name: niere.name })).toBeVisible();
  await planGeliefert;
});

// Ticket 281, entschieden am 20.12.2026 vom Gründer: In jeder Ansicht steht das Suchfeld unter der Überschrift und der
// Knopf zum Hinzufügen an derselben Stelle, Plus und Beschriftung in einem Kasten.
const BILDER_281 = process.env.TURNED_BILDER_281;

test("Hinzufügen und Suchfeld stehen in jeder Ansicht gleich, die Beschriftung liegt im Kasten (Ticket 281)", async ({ person: { page } }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const ansichten = [
    { art: "diagramme", knopf: de["inhalte.diagramme.eigenes"] },
    { art: "skizzen", knopf: de["inhalte.neue_skizze"] },
    { art: "notizen", knopf: de["leiste.inhalte.neue_notiz"] },
    { art: "todos", knopf: de["todo.neu"] },
  ] as const;
  const lagen: { rechts: number; oben: number; suche: number; sucheLinks: number }[] = [];
  for (const a of ansichten) {
    const seite = await seiteOeffnen(page, de[`leiste.inhalte.${a.art}`]);
    const titel = await seite.getByRole("heading", { level: 1 }).boundingBox();
    const suche = await seite.getByRole("searchbox", { name: de[`inhalte.suche.${a.art}`] }).boundingBox();
    const knopf = seite.getByRole("button", { name: a.knopf });
    const kasten = await knopf.boundingBox();
    if (!titel || !suche || !kasten) throw new Error("Überschrift, Suchfeld oder Knopf fehlt");
    // Das Suchfeld beginnt unter der Überschrift, der Knopf steht auf ihrer Höhe.
    expect(suche.y).toBeGreaterThanOrEqual(titel.y + titel.height);
    expect(kasten.y).toBeLessThan(titel.y + titel.height);
    // Die Beschriftung ist nicht abgeschnitten und der Kasten dunkelgrün.
    expect(await knopf.evaluate((k) => k.scrollWidth <= k.clientWidth)).toBe(true);
    await expect(knopf).toHaveCSS("background-color", "rgb(15, 46, 39)");
    lagen.push({ rechts: Math.round(kasten.x + kasten.width), oben: Math.round(kasten.y), suche: Math.round(suche.y), sucheLinks: Math.round(suche.x) });
    if (BILDER_281) await page.screenshot({ path: `${BILDER_281}/${a.art}.png` });
  }
  for (const lage of lagen) expect(lage).toEqual(lagen[0]);
});

test("Karten, Sessions und Quellen haben auf ihrer Seite ein Plus", async ({ person: { page } }) => {
  for (const [art, knopf, titel] of [
    ["karten", "wiederholen.neue_karte", "karten.erstellen"],
    ["sessions", "leiste.plus_session", "neue_session.titel"],
    ["quellen", "start.erstellen.dokument", "upload.titel"],
  ] as const) {
    const seite = await seiteOeffnen(page, de[`leiste.inhalte.${art}`]);
    await seite.getByRole("button", { name: de[knopf], exact: true }).click();
    await expect(page.getByRole("dialog", { name: de[titel] })).toBeVisible();
    await page.reload();
  }
});

test("In den Übersichten direkt löschen, nach einer Rückfrage (Ticket 654)", async ({ person: { page } }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  const { lernziele } = await themaMitLernzielen(page);
  await kartenEinfuegen(lernziele, [{ frage: "Was senkt die Nachlast?", antwort: "ACE-Hemmer" }]);
  await notizAnlegen(page, "Klappenfehler", "Stenose");
  await notizAnlegen(page, "Vitien", "Insuffizienz");
  const d = diagrammSchema.parse(await (await page.request.post("/api/diagramme", { headers: ursprung, data: {} })).json());
  await page.request.patch(`/api/diagramme/${d.id}`, { headers: ursprung, data: { titel: "Frank-Starling" } });
  await page.request.post("/api/sessions", { headers: ursprung, data: { themaId: null, schwerpunkt: "Alveolen" } });
  await page.reload();

  const arten = [
    ["diagramme", ".skizzen-karte", "Frank-Starling"],
    ["sessions", ".skizzen-karte", "Alveolen"],
    ["notizen", ".inhalte-liste > li", "Klappenfehler"],
    ["karten", ".karten-tabelle tbody tr", "Nachlast"],
    ["lernziele", ".lernziel-zeile-mit", "die Ursachen nennen"],
  ] as const;
  for (const [art, zeile, text] of arten) {
    const seite = await seiteOeffnen(page, de[`leiste.inhalte.${art}`]);
    const eintrag = seite.locator(zeile).filter({ hasText: text });
    await eintrag.getByRole("button", { name: de.loeschen, exact: true }).click();
    const frage = eintrag.getByRole("alertdialog", { name: de.loeschen });
    await expect(frage).toBeInViewport({ ratio: 1 });
    if (process.env.TURNED_BILDER_654) await page.screenshot({ path: `${process.env.TURNED_BILDER_654}/${art}.png` });
    await frage.getByRole("button", { name: de.loeschen, exact: true }).click();
    await expect(eintrag).toHaveCount(0);
  }
  const papierkorb = await (await page.request.get("/api/papierkorb")).text();
  for (const text of ["Frank-Starling", "Klappenfehler"]) expect(papierkorb).toContain(text);
});
