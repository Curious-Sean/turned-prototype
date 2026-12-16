import { randomBytes, randomUUID } from "node:crypto";
import pg from "pg";
import { test as basis, expect, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { authErstellen, type Auth } from "../src/server/auth";
import { verbindungenAbleiten } from "../src/server/db/rollen";
import { neueKarte } from "../src/server/fsrs";
import { kontoAnlegen } from "../src/server/konto";
import { gespraechSchema, sessionSchema, type Einlesestatus, type Gespraech, type PlanSchritt, type SessionStatus } from "../src/shared/schemas";
import { de } from "../src/shared/woerterbuch/de";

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
 * Legt ein Konto an wie `npm run konto:anlegen`, meldet die Person über die API an und erledigt den ersten Login.
 * Die Cookies landen in `request`, bei `page.request` also im Browser der Seite.
 */
async function personAnmelden(
  auth: Auth,
  request: APIRequestContext,
  { begruessungOffen = false }: { begruessungOffen?: boolean } = {},
): Promise<{ benutzername: string; passwort: string }> {
  const adresse = umgebung("TURNED_BROWSER_URL");
  const benutzername = neuerBenutzername();
  const passwort = `start-${randomUUID()}`;
  await kontoAnlegen(auth, { benutzername, startpasswort: passwort });
  const kopf = { origin: adresse };
  const login = await request.post(`${adresse}/api/auth/sign-in/username`, {
    headers: kopf,
    data: { username: benutzername, password: passwort },
  });
  if (!login.ok()) throw new Error(`Anmelden gab ${String(login.status())}`);
  const neuesPasswort = randomUUID();
  const erster = await request.post(`${adresse}/api/erster-login`, {
    headers: kopf,
    data: { neuesPasswort, sprache: "de", zustimmungen: { nutzungsbedingungen: true, datenschutz: true } },
  });
  if (erster.status() !== 204) throw new Error(`Erster Login gab ${String(erster.status())}`);
  // Ticket 41: Turnys Begrüssung erscheint beim ersten Login über allem. Für alle Tests ausser denen der Begrüssung gilt
  // sie als gesehen, wie nach "Schliessen".
  if (!begruessungOffen) {
    const gesehen = await request.patch(`${adresse}/api/ich`, { headers: kopf, data: { begruessungGesehen: true } });
    if (!gesehen.ok()) throw new Error(`Begrüssung als gesehen setzen gab ${String(gesehen.status())}`);
  }
  return { benutzername, passwort: neuesPasswort };
}

export interface Person {
  benutzername: string;
  /** Das eigene Passwort aus dem ersten Login, etwa für "Konto löschen" (Ticket 165). */
  passwort: string;
  page: Page;
}

/**
 * `person`: eine frisch angemeldete Person auf der Übersicht, eigene pro Test, damit Tests sich nicht sehen.
 * `zweitePerson(browser)`: eine weitere Person in einem eigenen Browserkontext, also mit eigenen Cookies.
 * `neuePerson`: wie `person`, aber Turnys Begrüssung zum ersten Login steht noch offen (Ticket 41).
 */
export const test = basis.extend<
  { person: Person; neuePerson: Person; zweitePerson: () => Promise<Person> },
  { auth: Auth }
>({
  baseURL: async ({}, use) => {
    await use(umgebung("TURNED_BROWSER_URL"));
  },
  auth: [
    async ({}, use) => {
      const verbindungen = verbindungenAbleiten(umgebung("TURNED_BROWSER_DATENBANK"), umgebung("TURNED_BROWSER_GEHEIMNIS"));
      const anmeldung = authErstellen(verbindungen.auth, {
        secret: umgebung("TURNED_BROWSER_GEHEIMNIS"),
        baseURL: umgebung("TURNED_BROWSER_URL"),
        vertrauteUrspruenge: [],
      });
      await use(anmeldung.auth);
      await anmeldung.schliessen();
    },
    { scope: "worker" },
  ],
  person: async ({ auth, page }, use) => {
    const { benutzername, passwort } = await personAnmelden(auth, page.request);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: `Hallo ${benutzername}` })).toBeVisible();
    await use({ benutzername, passwort, page });
  },
  neuePerson: async ({ auth, page }, use) => {
    const { benutzername, passwort } = await personAnmelden(auth, page.request, { begruessungOffen: true });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: `Hallo ${benutzername}` })).toBeVisible();
    await use({ benutzername, passwort, page });
  },
  zweitePerson: async ({ auth, browser, baseURL }, use) => {
    const offen: Awaited<ReturnType<Browser["newContext"]>>[] = [];
    await use(async () => {
      const kontext = await browser.newContext({ baseURL, locale: "de-CH" });
      offen.push(kontext);
      const page = await kontext.newPage();
      const { benutzername, passwort } = await personAnmelden(auth, page.request);
      await page.goto("/");
      await expect(page.getByRole("heading", { name: `Hallo ${benutzername}` })).toBeVisible();
      return { benutzername, passwort, page };
    });
    await Promise.all(offen.map((k) => k.close()));
  },
});

/** Die Seitenleiste hinter ☰. */
export function leiste(page: Page): Locator {
  return page.getByRole("navigation", { name: de["kopf.menue"] });
}

/** Öffnet die Seitenleiste über ☰ im Kopf. */
export async function leisteOeffnen(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: de["kopf.menue"], exact: true }).click();
  const nav = leiste(page);
  await expect(nav).toBeVisible();
  return nav;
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
 * sie beim Wiederholen ein Set. An der Row-Level Security vorbei, wie `kartenEinfuegen`.
 */
export async function setAnlegen(name: string, karteIds: string[]): Promise<void> {
  const client = new pg.Client({ connectionString: umgebung("TURNED_BROWSER_DATENBANK") });
  await client.connect();
  try {
    await client.query(
      `WITH s AS (
         INSERT INTO session (person_id, name, vorwissen, fokus, tiefe, abfrage_abstand, materialtreue, regler)
         SELECT person_id, $1, 'erstes_lernen', 'verstehen', 'standard', 'schritt', 'normal', '{}'
         FROM karteikarte WHERE id = $2 RETURNING id
       )
       UPDATE karteikarte SET session_id = (SELECT id FROM s) WHERE id = ANY($3::uuid[])`,
      [name, karteIds[0], karteIds],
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
    const plan: PlanSchritt[] = [{ nr: 1, name: "Nachlast", status: "laeuft", voraussetzungen: [], lernziele: [] }];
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
  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  await dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] }).click();
  await page.getByRole("dialog", { name: de["ablenkung.titel"] }).getByRole("button", { name: de["ablenkung.trotzdem"] }).click();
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
