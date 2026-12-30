import { randomBytes } from "node:crypto";
import pg from "pg";
import { test as basis, expect, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { poolOeffnen } from "../src/server/db/pool";
import { verbindungenAbleiten } from "../src/server/db/rollen";
import { EIGENER_ZWECK } from "../src/server/eigener-schluessel";
import { neueKarte } from "../src/server/fsrs";
import { STANDARD_MODELL } from "../src/server/gateway/anbieter";
import { kontoAnlegen } from "../src/server/konto";
import { schluesselAbleiten, verschluesseln } from "../src/server/verschluesselung";
import { MERKMAL_KOPF } from "../src/server/zugang";
import { dokumentHochgeladenSchema, dokumentSchema, gespraechSchema, sessionSchema, type Einlesestatus, type Gespraech, type PlanSchritt, type SessionStatus } from "../src/shared/schemas";
import { de } from "../src/shared/woerterbuch/de";
import { PERSON_COOKIE } from "./person";

export { expect, de };

function umgebung(name: string): string {
  const wert = process.env[name];
  if (!wert) throw new Error(`${name} fehlt. Starte die Tests mit npm run browser.`);
  return wert;
}

/** Ein frischer Benutzername, gültig nach `benutzernameSchema`. */
function neuerBenutzername(): string {
  return `p_${randomBytes(8).toString("hex")}`;
}

/**
 * Legt eine Person an, wählt sie mit dem Cookie im Browser der Seite und stimmt über die API zu wie beim ersten Start.
 * `zustimmen: false` lässt den ersten Start offen.
 */
export async function personOeffnen(
  personen: pg.Pool,
  kontext: BrowserContext,
  { begruessungOffen = false, zustimmen = true }: { begruessungOffen?: boolean; zustimmen?: boolean } = {},
): Promise<{ benutzername: string; personId: string }> {
  const adresse = umgebung("TURNED_BROWSER_URL");
  const benutzername = neuerBenutzername();
  const { personId } = await kontoAnlegen(personen, benutzername);
  await kontext.addCookies([{ name: PERSON_COOKIE, value: personId, url: adresse }]);
  if (!zustimmen) return { benutzername, personId };
  const kopf = { origin: adresse };
  const zugestimmt = await kontext.request.post(`${adresse}/api/zustimmungen`, {
    headers: kopf,
    data: { sprache: "de", arten: ["nutzungsbedingungen", "datenschutz"] },
  });
  if (zugestimmt.status() !== 204) throw new Error(`Zustimmen gab ${String(zugestimmt.status())}`);
  // Ticket 41: Turnys Begrüssung erscheint beim ersten Start über allem. Für alle Tests ausser denen der Begrüssung gilt
  // sie als gesehen, wie nach "Schliessen".
  if (!begruessungOffen) {
    const gesehen = await kontext.request.patch(`${adresse}/api/ich`, { headers: kopf, data: { begruessungGesehen: true } });
    if (!gesehen.ok()) throw new Error(`Begrüssung als gesehen setzen gab ${String(gesehen.status())}`);
  }
  return { benutzername, personId };
}

/** Gibt der Person einen eigenen Schlüssel für Anthropic, ohne den Prüfaufruf beim Speichern. Kein Anbieter kennt ihn. */
async function turnyVerbinden(personId: string): Promise<void> {
  const geheimnis = schluesselAbleiten(umgebung("TURNED_BROWSER_GEHEIMNIS"), EIGENER_ZWECK);
  const db = new pg.Client({ connectionString: umgebung("TURNED_BROWSER_DATENBANK") });
  await db.connect();
  await db.query("INSERT INTO eigener_schluessel (person_id, anbieter, modell_gut, schluessel) VALUES ($1, 'anthropic', $2, $3)", [
    personId,
    STANDARD_MODELL.anthropic,
    verschluesseln(geheimnis, personId, "nur-fuer-browser-tests"),
  ]);
  await db.end();
}

export interface Person {
  /** Der gespeicherte Name. Turned fragt nicht danach, Freunde und Challenges zeigen ihn. */
  benutzername: string;
  personId: string;
  page: Page;
}

/**
 * Ticket 315: Die Hinweise zum ersten Anblick fangen Klicks neben ihrer Stelle ab. Ausser `neuePerson` hat sie darum
 * jede Person abgeschaltet, wie nach dem Schalter in der Hilfe. Ticket 495: ebenso den Zähler "Noch n Hinweise" im Fuss
 * der Seitenleiste, wie nach seinem Kreuz.
 */
export async function hinweiseAus(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem("turned-hinweise-aus", "1");
    localStorage.setItem("turned-hinweise-zaehler-aus", "1");
  });
}

/**
 * `person`: eine frische Person auf der Übersicht, eigene pro Test, damit Tests sich nicht sehen.
 * `zweitePerson(browser)`: eine weitere Person in einem eigenen Browserkontext, also mit eigenen Cookies.
 * `neuePerson`: Turnys Begrüssung zum ersten Start steht noch offen (Ticket 41). Turny ist schon verbunden, ausser mit
 * `test.use({ verbunden: false })`, dann kommt vor der Begrüssung "Turny verbinden" (Ticket 610).
 */
export const test = basis.extend<
  { verbunden: boolean; person: Person; neuePerson: Person; zweitePerson: () => Promise<Person>; ohneCspVerstoss: undefined },
  { personen: pg.Pool }
>({
  baseURL: async ({}, use) => {
    await use(umgebung("TURNED_BROWSER_URL"));
  },
  // Ticket 696: Ohne das Merkmal der App weist der Server jede Anfrage ab. In der App setzt es der Hauptprozess.
  extraHTTPHeaders: async ({}, use) => {
    await use({ [MERKMAL_KOPF]: umgebung("TURNED_BROWSER_MERKMAL") });
  },
  verbunden: [true, { option: true }],
  personen: [
    async ({}, use) => {
      const { pool, schliessen } = poolOeffnen(verbindungenAbleiten(umgebung("TURNED_BROWSER_DATENBANK"), umgebung("TURNED_BROWSER_GEHEIMNIS")).auth);
      await use(pool);
      await schliessen();
    },
    { scope: "worker" },
  ],
  // Ticket 518: Blockiert die Content Security Policy etwas auf der Seite, scheitert der Test, auch wenn man es nicht sieht.
  ohneCspVerstoss: [
    async ({ page }, use) => {
      const verstoesse: string[] = [];
      page.on("console", (m) => {
        const text = m.text();
        // Excalidraw nennt esm.sh als Ausweichadresse seiner Schriften. turned liefert sie selbst aus, die Sperre ist gewollt.
        if (text.includes("Content Security Policy") && !text.startsWith("Loading the font 'https://esm.sh/@excalidraw/")) verstoesse.push(text);
      });
      await use(undefined);
      expect(verstoesse).toEqual([]);
    },
    { auto: true },
  ],
  person: async ({ personen, page }, use) => {
    const { benutzername, personId } = await personOeffnen(personen, page.context());
    await hinweiseAus(page);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: de["start.hallo"], exact: true })).toBeVisible();
    await use({ benutzername, personId, page });
  },
  neuePerson: async ({ personen, page, verbunden }, use) => {
    const { benutzername, personId } = await personOeffnen(personen, page.context(), { begruessungOffen: true });
    if (verbunden) await turnyVerbinden(personId);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: de["start.hallo"], exact: true })).toBeVisible();
    await use({ benutzername, personId, page });
  },
  zweitePerson: async ({ personen, browser, baseURL, extraHTTPHeaders }, use) => {
    const offen: Awaited<ReturnType<Browser["newContext"]>>[] = [];
    await use(async () => {
      const kontext = await browser.newContext({ baseURL, locale: "de-CH", reducedMotion: "reduce", extraHTTPHeaders });
      offen.push(kontext);
      const page = await kontext.newPage();
      const { benutzername, personId } = await personOeffnen(personen, page.context());
      await hinweiseAus(page);
      await page.goto("/");
      await expect(page.getByRole("heading", { name: de["start.hallo"], exact: true })).toBeVisible();
      return { benutzername, personId, page };
    });
    await Promise.all(offen.map((k) => k.close()));
  },
});

/**
 * Die Datei hinter einem Link zum Herunterladen. Ohne Klick: Playwright schickt die `extraHTTPHeaders` bei einem Download nicht
 * mit, der Server wiese ihn ab. Electron setzt das Merkmal auch dort (Ticket 696, geprüft mit Electron 45.8.2).
 */
export async function herunterladen(page: Page, link: Locator): Promise<{ name: string; inhalt: string }> {
  await expect(link).toHaveAttribute("download");
  const antwort = await page.request.get((await link.getAttribute("href")) ?? "");
  expect(antwort.status()).toBe(200);
  const angabe = antwort.headers()["content-disposition"] ?? "";
  const name = /filename\*=UTF-8''([^;]+)/.exec(angabe)?.[1] ?? /filename="?([^";]+)/.exec(angabe)?.[1] ?? "";
  return { name: decodeURIComponent(name), inhalt: await antwort.text() };
}

/** Die Seitenleiste hinter ☰. */
export function leiste(page: Page): Locator {
  return page.getByRole("navigation", { name: de["kopf.menue"] });
}

/**
 * Der Knopf mit dem Namen eines Ordners, Themas oder einer Notiz. Ticket 309: Daneben heisst "Mehr zu <Name>" ebenso,
 * er öffnet ein Menü und zählt hier nicht.
 */
export function eintrag(bereich: Locator, name: string): Locator {
  return bereich.getByRole("button", { name }).and(bereich.locator("button:not([aria-haspopup])"));
}

/**
 * Legt in der offenen Seitenleiste einen Ordner auf der obersten Ebene an. Ticket 309: Den ersten über den Link der
 * leeren Leiste (Tickets 480 und 494), sonst über das Plus am letzten Ordner der obersten Ebene.
 */
export async function ordnerAnlegen(nav: Locator, name: string): Promise<void> {
  const oben = nav.locator(".ordner-baum > .leiste-ordner > .zeile");
  if ((await oben.count()) === 0) {
    await nav
      .getByRole("button", { name: de["leiste.neu.ordner"], exact: true })
      .or(nav.getByRole("button", { name: de["leiste.erster_ordner"], exact: true }))
      .click();
  } else await oben.last().getByRole("button", { name: de["leiste.plus_ordner"] }).click();
  await nav.getByRole("textbox", { name: de["leiste.ordnername"] }).fill(name);
  await nav.getByRole("button", { name: de["leiste.ordner_anlegen"] }).click();
  await expect(eintrag(nav, name)).toBeVisible();
}

/**
 * Lädt eine Datei über die API als nicht vertraulich hoch und wartet, bis der Worker sie eingelesen hat. `pfad`:
 * "/api/dokumente" für "Nicht zugeordnet", sonst "/api/themen/<id>/dokumente". Gibt die ID des Dokuments zurück.
 * Ticket 499: Eine Seite mit nur einem Wort hält der Einleser für ein Bild und beschreibt sie mit dem Modell. Im Test
 * gibt es dafür keine Antwort, die Seite bleibt beim Einlesen. Darum steht in Testdateien ganzer Text, siehe `TEXTSEITE`.
 */
export async function hochladenBisBereit(page: Page, pfad: string, datei: { name: string; buffer: Uint8Array; mimeType?: string }): Promise<string> {
  const antwort = await page.request.post(pfad, {
    headers: { origin: new URL(page.url()).origin },
    multipart: { datei: { name: datei.name, mimeType: datei.mimeType ?? "application/pdf", buffer: Buffer.from(datei.buffer) }, nichtVertraulich: "true" },
  });
  if (!antwort.ok()) throw new Error(`Upload gab ${String(antwort.status())}`);
  const { id } = dokumentHochgeladenSchema.parse(await antwort.json());
  await expect
    .poll(async () => dokumentSchema.parse(((await (await page.request.get(`/api/dokumente/${id}`)).json()) as { dokument: unknown }).dokument).status, {
      timeout: 30_000,
    })
    .toBe("bereit");
  return id;
}

/** Eine PDF-Seite mit genug Text, dass der Einleser sie als Textseite liest. */
export const TEXTSEITE = {
  zeilen: [
    "Herzinsuffizienz",
    "Die Nachlast ist der Widerstand, gegen den das Herz sein Blut auswirft. Sie steigt mit dem Blutdruck.",
    "Die Vorlast ist die Dehnung der Kammer am Ende der Diastole. Sie steigt mit dem venösen Rückstrom zum Herzen.",
  ],
};

/** Öffnet die Seitenleiste über ☰ im Kopf. */
export async function leisteOeffnen(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: de["kopf.menue"], exact: true }).click();
  const nav = leiste(page);
  await expect(nav).toBeVisible();
  return nav;
}

/** Öffnet über die Lupe im Kopf die Suche im Vollbild (Ticket 248). Nur dort steht der Filter "Nicht zugeordnet" (Ticket 247). */
export async function sucheImVollbildOeffnen(page: Page): Promise<Locator> {
  await page.getByRole("banner").getByRole("button", { name: de["kopf.suche"], exact: true }).click();
  const nav = leiste(page);
  await expect(nav).toBeVisible();
  return nav;
}

/**
 * Ticket 320: der Chip einer Kategorie der Suche im Vollbild. Sein Name beginnt mit der Kategorie, danach kann die
 * Anzahl stehen.
 */
export function kategorieChip(nav: Locator, name: string): Locator {
  return nav.locator(".leiste-filter").getByRole("button", { name: new RegExp(`^${name}\\s*\\d*$`) });
}

/** Ticket 320: öffnet die Kategorien über das Filter-Symbol im Suchfeld, falls sie zu sind, und wählt eine. */
export async function kategorieWaehlen(nav: Locator, name: string): Promise<void> {
  const filter = nav.getByRole("button", { name: de["leiste.suche.filter"], exact: true });
  if ((await filter.getAttribute("aria-expanded")) !== "true") await filter.click();
  await kategorieChip(nav, name).click();
}

/** Prüft, dass `namen` in dieser Reihenfolge im sichtbaren Text von `bereich` stehen. Wartet, bis es stimmt. */
export async function reihenfolgeErwarten(bereich: Locator, namen: string[]): Promise<void> {
  await expect
    .poll(async () => {
      const text = await bereich.innerText();
      return namen
        .map((n) => ({ n, stelle: text.indexOf(n) }))
        .filter((x) => x.stelle >= 0)
        .sort((a, b) => a.stelle - b.stelle)
        .map((x) => x.n);
    })
    .toEqual(namen);
}

/** Legt ein Thema über die API an, als Vorbereitung für Tests, die nicht das Anlegen prüfen. Lädt die Seite danach neu. */
export async function themaVorbereiten(page: Page, name: string): Promise<void> {
  const antwort = await page.request.post("/api/themen", {
    headers: { origin: umgebung("TURNED_BROWSER_URL") },
    data: { name },
  });
  if (!antwort.ok()) throw new Error(`Thema anlegen gab ${String(antwort.status())}`);
  await page.reload();
}

/**
 * Setzt den Stand des Einlesens eines Dokuments direkt in der Datenbank, als Verwaltung an der Row-Level Security
 * vorbei. Für Zustände, die der Worker sonst nur kurz oder nie zeigt. Erst aufrufen, wenn der Worker fertig ist.
 */
export async function einlesestatusSetzen(dokumentId: string, status: Einlesestatus): Promise<void> {
  const client = new pg.Client({ connectionString: umgebung("TURNED_BROWSER_DATENBANK") });
  await client.connect();
  try {
    await client.query("UPDATE dokument SET status = $1 WHERE id = $2", [status, dokumentId]);
  } finally {
    await client.end();
  }
}

/** Setzt den Status einer Session direkt in der Datenbank, als Verwaltung an der Row-Level Security vorbei. */
export async function sessionstatusSetzen(sessionId: string, status: SessionStatus): Promise<void> {
  const client = new pg.Client({ connectionString: umgebung("TURNED_BROWSER_DATENBANK") });
  await client.connect();
  try {
    await client.query("UPDATE session SET status = $1 WHERE id = $2", [status, sessionId]);
  } finally {
    await client.end();
  }
}

/**
 * Schreibt Karteikarten direkt in die Datenbank, an der Row-Level Security vorbei, so wie der Server sie nach Turnys
 * Antwort speichert: sofort fällig, FSRS-Zustand einer neuen Karte. Turny ist im Browser-Test nicht erreichbar, darum
 * fängt der Test "Karten erstellen" ab und liefert diese Karten. Gibt sie in der Form der API zurück.
 */
export async function kartenEinfuegen(
  lernziele: { id: string; kurznummer: string }[],
  karten: { frage: string; antwort: string }[],
): Promise<unknown[]> {
  const client = new pg.Client({ connectionString: umgebung("TURNED_BROWSER_DATENBANK") });
  await client.connect();
  try {
    const neu: unknown[] = [];
    for (const [stelle, k] of karten.entries()) {
      const ziel = lernziele[stelle];
      if (!ziel) throw new Error("Zu wenige Lernziele für die Karten");
      const { faellig, fsrs } = neueKarte(new Date());
      const { rows } = await client.query<{ id: string; faellig: Date; gesperrt: boolean }>(
        `INSERT INTO karteikarte (person_id, lernziel_id, frage, antwort, faellig, fsrs)
         SELECT person_id, id, $2, $3, $4, $5 FROM lernziel WHERE id = $1 RETURNING id, faellig, gesperrt`,
        [ziel.id, k.frage, k.antwort, faellig, JSON.stringify(fsrs)],
      );
      const zeile = rows[0];
      if (!zeile) throw new Error("Karte nicht angelegt");
      neu.push({
        id: zeile.id,
        lernzielId: ziel.id,
        kurznummer: ziel.kurznummer,
        frage: k.frage,
        antwort: k.antwort,
        unklar: false,
        gesperrt: zeile.gesperrt,
        booster: false,
        faellig: zeile.faellig.toISOString(),
      });
    }
    return neu;
  } finally {
    await client.end();
  }
}

/**
 * Ticket 142: legt eine Session namens `name` an und ordnet ihr die Karten zu, als wären sie darin entstanden. So bilden
 * sie beim Wiederholen ein Set. Mit `material` gehört die Session zum Thema und hat dieses Dokument eingeschaltet
 * (Ticket 489). An der Row-Level Security vorbei, wie `kartenEinfuegen`.
 */
export async function setAnlegen(name: string, karteIds: string[], material?: { themaId: string; dokumentId: string }): Promise<void> {
  const client = new pg.Client({ connectionString: umgebung("TURNED_BROWSER_DATENBANK") });
  await client.connect();
  try {
    await client.query(
      `WITH s AS (
         INSERT INTO session (person_id, name, vorwissen, fokus, tiefe, abfrage_abstand, materialtreue, regler, thema_id)
         SELECT person_id, $1, 'erstes_lernen', 'verstehen', 'standard', 'schritt', 'normal', '{}', $4::uuid
         FROM karteikarte WHERE id = $2 RETURNING id, person_id
       ), d AS (
         INSERT INTO session_dokument (person_id, session_id, dokument_id, nr)
         SELECT person_id, id, $5::uuid, 1 FROM s WHERE $5::uuid IS NOT NULL
       )
       UPDATE karteikarte SET session_id = (SELECT id FROM s) WHERE id = ANY($3::uuid[])`,
      [name, karteIds[0], karteIds, material?.themaId ?? null, material?.dokumentId ?? null],
    );
  } finally {
    await client.end();
  }
}

/** Schreibt eine Antwort von Turny in die Session, an der Row-Level Security vorbei, wie der Server sie speichert. */
export async function antwortEinfuegen(sessionId: string, text: string): Promise<void> {
  const client = new pg.Client({ connectionString: process.env.TURNED_BROWSER_DATENBANK });
  await client.connect();
  try {
    await client.query(
      "INSERT INTO nachricht (person_id, rolle, text, session_id) SELECT person_id, 'turny', $2, id FROM session WHERE id = $1",
      [sessionId, text],
    );
  } finally {
    await client.end();
  }
}

/**
 * Startet eine Session ohne Thema über "Neue Session". Vor dem ersten Lesen des Gesprächs steht `text` darin. `offen`:
 * Das Gespräch meldet diese offene Frage, so wie in einem laufenden Schritt (Ticket 172).
 */
export async function sessionMitAntwort(page: Page, text: string, offen?: Gespraech["offen"]) {
  await page.route("**/api/sessions/*/plan", async (route) => {
    const gelesen = sessionSchema.parse(
      await (await route.fetch({ method: "GET", url: route.request().url().replace(/\/plan$/, "") })).json(),
    );
    const plan: PlanSchritt[] = [{ nr: 1, name: "Nachlast", status: "laeuft", voraussetzungen: [], gruppe: null, lernziele: [] }];
    await route.fulfill({ status: 201, json: { ...gelesen, plan } });
  });
  const eingefuegt = new Set<string>();
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const sessionId = /\/api\/sessions\/([^/]+)\/gespraech/.exec(route.request().url())?.[1] ?? "";
    if (!eingefuegt.has(sessionId)) {
      eingefuegt.add(sessionId);
      await antwortEinfuegen(sessionId, text);
    }
    if (!offen) {
      await route.continue();
      return;
    }
    const gespraech = gespraechSchema.parse(await (await route.fetch()).json());
    await route.fulfill({ json: { ...gespraech, offen } });
  });
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.session"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neue_session.titel"] });
  await dialog.getByRole("textbox", { name: de["neue_session.schwerpunkt"] }).fill("Nachlast");
  await dialog.getByRole("textbox", { name: de["lernziele.eigenes_platzhalter"] }).fill("Nachlast");
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] }).click();
  await page.getByRole("dialog", { name: de["ablenkung.titel"] }).getByRole("button", { name: de["ablenkung.trotzdem"] }).click();
}

/**
 * Ticket 244: Der Viewer zeigt nur, was in der Session liegt. Holt die ältere Notiz `name` über das Plus bei "Quellen" und
 * die Suche im Vollbild in die offene Session, wie die Person es tut.
 */
export async function zurSessionHolen(page: Page, name: string): Promise<void> {
  await page.getByRole("tab", { name: de["schritt.reiter.viewer"] }).click();
  await page.getByRole("tabpanel").getByRole("button", { name: de["kontext.hinzufuegen"] }).click();
  const nav = leiste(page);
  await nav.getByRole("searchbox", { name: de["leiste.suche"] }).fill(name);
  await nav.getByRole("button", { name: `${de["leiste.suche.zur_session"]}: ${name}` }).click();
  await nav.getByRole("button", { name: de["kontext.auswahl.fertig"] }).click();
}

/**
 * Ticket 217: öffnet im Reiter "Viewer" der Session den Eintrag `name`. Steht er schon offen, bleibt er; steht ein anderer
 * offen, geht es über die Übersicht. Gibt den Viewer zurück.
 */
export async function imViewerOeffnen(page: Page, name: string): Promise<Locator> {
  await page.getByRole("tab", { name: de["schritt.reiter.viewer"] }).click();
  const viewer = page.getByRole("tabpanel");
  if (await viewer.getByRole("heading", { name, exact: true }).isVisible()) return viewer;
  const zurueck = viewer.getByRole("button", { name: de["viewer.zur_uebersicht"] });
  if (await zurueck.isVisible()) await zurueck.click();
  await viewer.getByRole("region").getByRole("button", { name, exact: true }).first().click();
  return viewer;
}

/** Ticket 309: öffnet in einer Zeile der Seitenleiste das Menü hinter den drei Punkten und wählt einen Punkt. */
export async function menuePunkt(zeile: Locator, punkt: string): Promise<void> {
  await zeile.locator('button[aria-haspopup="menu"]').first().click();
  await zeile.getByRole("menuitem", { name: punkt, exact: true }).click();
}

/** Ticket 498: öffnet die grosse Ansicht der Liste über das Symbol auf der Übersicht. */
export async function listeVergroessern(page: Page): Promise<Locator> {
  await page.getByRole("region", { name: de["start.weitermachen"] }).getByRole("button", { name: de["leiste.suche.gross"] }).click();
  const liste = page.getByRole("region", { name: de["grosse_liste.titel"] });
  await expect(liste.getByRole("button", { name: de["leiste.suche.klein"] })).toBeVisible();
  return liste;
}

/** Ticket 570: Die Themenseite zeigt alle Sessions oder Karten erst nach "Gross öffnen" im Startkasten. */
export async function imThemaGross(page: Page, art: "sessions" | "karten"): Promise<void> {
  await page.locator(".startkasten").getByRole("button", { name: de["leiste.suche.gross"] }).click();
  await page.getByRole("group", { name: de["thema.umschalter"] }).getByRole("button", { name: de[`wiederholen.art.${art}`], exact: true }).click();
}
