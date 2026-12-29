import { randomBytes, randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import pg from "pg";
import { z } from "zod";
import { appErstellen } from "../../src/server/app";
import { authErstellen } from "../../src/server/auth";
import { entscheiderFest } from "../../src/server/entscheider";
import { alsPerson, datenbankVerbinden } from "../../src/server/db/client";
import { attrappeKlick, mitschrift, mitschriftBlock, nachricht, planaenderung, planErledigt, planungThema } from "../../src/server/db/schema";
import { eq } from "drizzle-orm";
import { ablageImOrdner } from "../../src/server/dokumente/ablage";
import { einleserErstellen } from "../../src/server/dokumente/einleser";
import { pdfBauen } from "../../test/pdf";
import { cohereAttrappe } from "../../test/cohere-attrappe";
import { cohereErstellen } from "../../src/server/bedeutung";
import { warteschlangeSofort } from "../../src/server/dokumente/warteschlange";
import { gatewayErstellen, kostenlimitAusDatenbank, verbrauchInDatenbank } from "../../src/server/gateway";
import { katalogAus, kopieLesen } from "../../src/server/gateway/katalog";
import { ROLLE, type Verbindungen } from "../../src/server/db/rollen";
import { kontoAnlegen } from "../../src/server/konto";
import { eigenerSchluesselErstellen } from "../../src/server/eigener-schluessel";
import { dienstschluesselErstellen } from "../../src/server/dienstschluessel";
import { wiedergabe } from "../aufnahme";
import { cookieAus } from "../http";
import { testordnerAnlegen } from "../testablage";

/**
 * Prüft die Row-Level Security einer migrierten Datenbank und gibt die gefundenen Probleme zurück.
 * Leere Liste heisst bestanden.
 *
 * 1. Rollen: turned_app und turned_auth umgehen RLS nicht, und die Login-Benutzer des Servers
 *    sind weder Superuser noch haben sie BYPASSRLS oder können per SET ROLE in eine solche Rolle wechseln.
 * 2. Aufbau: Jede Tabelle mit `person_id` (und `person` selbst über `id`) hat RLS an und erzwungen.
 *    Darf turned_app sie lesen oder schreiben, gibt es eine Regel für turned_app. Andere Tabellen sind für
 *    turned_app zu, ausser denen in `OHNE_PERSONENBEZUG`.
 * 3. Verhalten: Zwei Testpersonen legen über den Webserver Daten an, auch ein Gespräch mit Turny aus einer Aufnahme,
 *    ein Thema mit einem Termin, ein Ordner, "Dein Hintergrund", ein hochgeladenes, eingelesenes PDF
 *    mit einer Markierung, ein Dokument einer Session ohne Thema, eines unter "Nicht zugeordnet", eine eigene Notiz, ein Todo,
 *    ein Bild darin, die Abschnitte mit Embeddings aus einer Attrappe von Cohere, ein Klick auf eine Attrappe, eine aktive Minute, ein Vorbild, eine Einladung für
 *    einen Freund, eine Challenge, ein eigener API-Schlüssel, ein eigener Jev-Schlüssel, ein bearbeiteter Plan der Lernziele und die Lernhandlung jeder Eingabe im Schritt.
 *    Als turned_app sieht, ändert und schreibt Person A keine Zeile von Person B, und ohne Person sieht sie nichts.
 * 2b. Funktionen mit SECURITY DEFINER (Ticket 39) gehen an der Row-Level Security vorbei. Jede hat einen festen search_path,
 *    und PUBLIC darf sie nicht ausführen, nur Rollen mit ausdrücklichem Recht.
 * 4. Administrator: `modellwahl` hat RLS an und erzwungen. Als turned_app schreibt und ändert dort nur eine Person mit
 *    der Rolle Administrator, ohne Person niemand. turned_app kann `person.administrator` weder setzen noch ändern.
 * 5. Meldungen (Ticket 72): `meldung` hat RLS an und erzwungen. Als turned_app schreibt jede Person eine Meldung, ohne
 *    Person niemand. Lesen darf nur der Administrator, ändern und löschen niemand.
 *
 * Die Prüfung schreibt Testdaten in die Datenbank. Nur gegen eine Test-Datenbank laufen lassen.
 */
export async function rlsPruefen(adminUrl: string, verbindungen: Verbindungen): Promise<string[]> {
  const probleme: string[] = [];
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    await rollenPruefen(admin, probleme);
    await loginBenutzerPruefen(verbindungen.app, "App", probleme);
    await loginBenutzerPruefen(verbindungen.auth, "Better Auth", probleme);
    const tabellen = await personTabellen(admin);
    await aufbauPruefen(admin, tabellen, probleme);
    await definerPruefen(admin, probleme);
    const [a, b] = await testdatenAnlegen(verbindungen);
    // Ticket 466: Schreiben darf hier nur ein Administrator, die zwei Personen sind keine. Darum legt der Verwalter die Zeilen an.
    await admin.query("INSERT INTO claude_code_zugang (person_id, modell_gut, modell_guenstig) VALUES ($1, 'opus', 'haiku'), ($2, 'opus', 'haiku')", [a, b]);
    // Ticket 584: Die Zeile entsteht sonst nur nach einer Anmeldung bei OpenAI.
    await admin.query(
      "INSERT INTO chatgpt_zugang (person_id, stand, client_id, geheimnis, modelle, ergebnisse) VALUES ($1, 'abgemeldet', 'a', '', '[]', '[]'), ($2, 'abgemeldet', 'b', '', '[]', '[]')",
      [a, b],
    );
    await admin.query(
      "INSERT INTO lokaler_zugang (person_id, adresse, modell_gut, modell_guenstig, ergebnisse) VALUES ($1, 'http://127.0.0.1:1/v1', 'a', 'a', '[]'), ($2, 'http://127.0.0.1:1/v1', 'b', 'b', '[]')",
      [a, b],
    );
    await verhaltenPruefen(admin, verbindungen.app, tabellen, a, b, probleme);
    await administratorPruefen(admin, verbindungen.app, a, probleme);
    await meldungPruefen(admin, verbindungen.app, a, probleme);
  } finally {
    await admin.end();
  }
  return probleme;
}

/** Führt eine Abfrage aus und prüft jede Zeile mit `schema`, statt der Datenbank blind zu glauben. */
async function zeilen<T extends z.ZodType>(
  client: pg.Client,
  schema: T,
  sql: string,
  werte: unknown[] = [],
): Promise<z.infer<T>[]> {
  const { rows } = await client.query(sql, werte);
  return z.array(schema).parse(rows);
}

/** Postgres liefert count(*) als bigint, pg macht daraus einen Text. */
const anzahl = z.coerce.number().int();

const BEZEICHNER = /^[a-z_][a-z0-9_]*$/;
function bezeichner(name: string): string {
  if (!BEZEICHNER.test(name)) throw new Error(`Unerwarteter Name: ${name}`);
  return `"${name}"`;
}

async function rollenPruefen(admin: pg.Client, probleme: string[]): Promise<void> {
  const rollen = await zeilen(
    admin,
    z.object({ rolname: z.string(), rolsuper: z.boolean(), rolbypassrls: z.boolean() }),
    "SELECT rolname, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = ANY($1)",
    [Object.values(ROLLE)],
  );
  for (const rolle of Object.values(ROLLE)) {
    const r = rollen.find((z) => z.rolname === rolle);
    if (!r) probleme.push(`Rolle ${rolle} fehlt`);
    else if (r.rolsuper || r.rolbypassrls) probleme.push(`Rolle ${rolle} umgeht Row-Level Security`);
  }
}

/**
 * Der Benutzer, als der sich der Server anmeldet, darf Row-Level Security nicht umgehen:
 * kein Superuser, kein BYPASSRLS, und kein Wechsel per SET ROLE in eine Rolle, die das darf.
 * Sonst hebt ein `RESET ROLE` oder `SET ROLE` in einer Abfrage den Schutz auf.
 */
async function loginBenutzerPruefen(url: string, wofuer: string, probleme: string[]): Promise<void> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const [r] = await zeilen(
      client,
      z.object({ name: z.string(), superuser: z.boolean(), bypassrls: z.boolean(), kann_wechseln: z.boolean() }),
      `SELECT r.rolname AS name, r.rolsuper AS superuser, r.rolbypassrls AS bypassrls,
              EXISTS (SELECT 1 FROM pg_roles s
                      WHERE s.oid <> r.oid AND (s.rolsuper OR s.rolbypassrls)
                        AND pg_has_role(r.oid, s.oid, 'MEMBER')) AS kann_wechseln
       FROM pg_roles r WHERE r.rolname = session_user`,
    );
    if (!r) {
      probleme.push(`Login-Benutzer für ${wofuer} nicht gefunden`);
      return;
    }
    if (r.superuser) probleme.push(`Login-Benutzer ${r.name} für ${wofuer} ist Superuser`);
    if (r.bypassrls) probleme.push(`Login-Benutzer ${r.name} für ${wofuer} hat BYPASSRLS`);
    if (r.kann_wechseln) {
      probleme.push(`Login-Benutzer ${r.name} für ${wofuer} kann per SET ROLE in eine Rolle mit Superuser oder BYPASSRLS wechseln`);
    }
  } finally {
    await client.end();
  }
}

const personTabelleSchema = z
  .object({
    name: z.string(),
    spalte: z.string(),
    rlsan: z.boolean(),
    rlserzwungen: z.boolean(),
    s: z.boolean(),
    i: z.boolean(),
    u: z.boolean(),
    d: z.boolean(),
  })
  .transform((r) => ({
    name: r.name,
    spalte: r.spalte,
    rlsAn: r.rlsan,
    rlsErzwungen: r.rlserzwungen,
    rechte: { select: r.s, insert: r.i, update: r.u, delete: r.d },
  }));
type PersonTabelle = z.infer<typeof personTabelleSchema>;

async function personTabellen(admin: pg.Client): Promise<PersonTabelle[]> {
  return zeilen(
    admin,
    personTabelleSchema,
    `SELECT c.relname AS name, a.attname AS spalte,
            c.relrowsecurity AS rlsan, c.relforcerowsecurity AS rlserzwungen,
            has_table_privilege($1, c.oid, 'SELECT') OR has_any_column_privilege($1, c.oid, 'SELECT') AS s,
            has_table_privilege($1, c.oid, 'INSERT') AS i,
            has_table_privilege($1, c.oid, 'UPDATE') OR has_any_column_privilege($1, c.oid, 'UPDATE') AS u,
            has_table_privilege($1, c.oid, 'DELETE') AS d
     FROM pg_class c
     JOIN pg_namespace n ON n.oid = c.relnamespace
     JOIN pg_attribute a ON a.attrelid = c.oid AND NOT a.attisdropped
     WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
       AND (a.attname = 'person_id' OR (c.relname = 'person' AND a.attname = 'id'))
     ORDER BY c.relname`,
    [ROLLE.app],
  );
}

/**
 * Tabellen, die turned_app ohne `person_id` lesen und schreiben darf, weil sie keine Daten über Personen enthalten.
 * Jeder Eintrag braucht einen Grund. `modellkatalog`: Preise und Fähigkeiten der Modelle von models.dev (Ticket 56).
 * `modellwahl`: die Wahl des Administrators (Ticket 50). `anbieterschluessel`: die Schlüssel von turned, verschlüsselt
 * (Ticket 70). Wer dort schreibt, prüft `administratorPruefen`.
 * `meldung`: Meldungen aus dem Feedback-Fenster, mit Absicht ohne Bezug zur Person (Ticket 72). Wer sie liest, prüft
 * `meldungPruefen`. `meldung_anhang`: die Datei zu einer Meldung (Ticket 357), ebenso ohne Bezug zur Person.
 */
const OHNE_PERSONENBEZUG = ["modellkatalog", "modellwahl", "anbieterschluessel", "meldung", "meldung_anhang"];

async function aufbauPruefen(admin: pg.Client, tabellen: PersonTabelle[], probleme: string[]): Promise<void> {
  for (const t of tabellen) {
    if (!t.rlsAn) probleme.push(`${t.name}: Row-Level Security ist nicht eingeschaltet`);
    if (!t.rlsErzwungen) probleme.push(`${t.name}: Row-Level Security ist nicht erzwungen (FORCE fehlt)`);
    const hatRechte = Object.values(t.rechte).some(Boolean);
    if (!hatRechte) continue;
    const regeln = await zeilen(
      admin,
      z.object({ regel: z.string() }),
      "SELECT policyname AS regel FROM pg_policies WHERE schemaname = 'public' AND tablename = $1 AND ($2 = ANY(roles) OR 'public' = ANY(roles))",
      [t.name, ROLLE.app],
    );
    if (regeln.length === 0) probleme.push(`${t.name}: ${ROLLE.app} hat Rechte, aber keine Regel der Row-Level Security`);
  }
  // Tabellen ohne Personenbezug dürfen für turned_app nicht offen sein, sonst fehlt dort die person_id.
  // Ausnahme sind Tabellen in OHNE_PERSONENBEZUG.
  const personNamen = new Set([...tabellen.map((t) => t.name), ...OHNE_PERSONENBEZUG]);
  const offen = await zeilen(
    admin,
    z.object({ name: z.string() }),
    `SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
       AND (has_table_privilege($1, c.oid, 'SELECT,INSERT,UPDATE,DELETE')
            OR has_any_column_privilege($1, c.oid, 'SELECT,INSERT,UPDATE'))`,
    [ROLLE.app],
  );
  for (const r of offen) {
    if (!personNamen.has(r.name)) probleme.push(`${r.name}: ${ROLLE.app} hat Rechte, die Tabelle hat aber keine person_id`);
  }
}

async function definerPruefen(admin: pg.Client, probleme: string[]): Promise<void> {
  const funktionen = await zeilen(
    admin,
    z.object({ name: z.string(), pfad: z.boolean(), oeffentlich: z.boolean() }),
    `SELECT p.oid::regprocedure::text AS name,
            coalesce(EXISTS (SELECT 1 FROM unnest(p.proconfig) c WHERE c LIKE 'search_path=%'), false) AS pfad,
            coalesce(EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'), p.proacl IS NULL) AS oeffentlich
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.prosecdef`,
  );
  for (const f of funktionen) {
    if (!f.pfad) probleme.push(`${f.name}: SECURITY DEFINER ohne festen search_path`);
    if (f.oeffentlich) probleme.push(`${f.name}: SECURITY DEFINER, und PUBLIC darf sie ausführen`);
  }
}

/** Legt zwei Personen an und lässt sie über den Webserver Daten erzeugen. */
async function testdatenAnlegen(verbindungen: Verbindungen): Promise<[string, string]> {
  const db = datenbankVerbinden(verbindungen.app);
  const ursprung = "http://localhost:3000";
  const anmeldung = authErstellen(verbindungen.auth, {
    secret: randomUUID() + randomUUID(),
    baseURL: ursprung,
    vertrauteUrspruenge: [],
  });
  const auth = anmeldung.auth;
  // Turny und das günstige Modell antworten aus Aufnahmen, nicht über die echte API. Pro Person erst die
  // Beschreibung der Seite mit eigenem Bild beim Upload, dann der Plan der Session, zuletzt drei Turns im ersten Schritt bis
  // zur Lernzielfrage. Sie fällt hier zweimal durch die Prüfung, weil ihre Fundstellen nicht zum Material passen. Danach
  // die Bitte um einen Hinweis, bewertet und mit Hinweis beantwortet, zuletzt überspringt die Person die Frage, und die nächste
  // Lernzielfrage fällt wieder zweimal durch. Danach eine Nebenfrage mit Turnys Rückfrage,
  // danach Karteikarten, zuletzt zweimal die Mitschrift (Ticket 28).
  const proPerson = [
    "bildseite-beschreibung.sse",
    "plan.sse",
    "schritt-vermutung.sse",
    "schritt-erklaerung.sse",
    "schritt-frage.sse",
    "schritt-frage.sse",
    "bewertung-leer.sse",
    "schritt-schleife-eingrenzen.sse",
    "schritt-frage.sse",
    "schritt-frage.sse",
    "nebenfrage-rueckfrage.sse",
    "karteikarten-schreiben.sse",
    "mitschrift-erklaerung.sse",
    "mitschrift-erklaerung.sse",
  ];
  const api = wiedergabe([...proPerson, ...proPerson]);
  const kostenlimit = kostenlimitAusDatenbank(db, { startwert: 1000, zeitzone: "Europe/Zurich" });
  const gateway = gatewayErstellen({
    anbieter: "anthropic",
    modell: "claude-opus-5-5",
    schluessel: "nur-fuer-pruefung",
    fetch: api.fetch,
    katalog: katalogAus(kopieLesen()),
    protokoll: verbrauchInDatenbank(db),
    kostenlimit,
  });
  // Hochgeladene Dateien in einen Ordner, der danach wieder verschwindet. Der Worker liest sofort ein, ohne pg-boss.
  const ablageOrdner = testordnerAnlegen("turned-rls-ablage-");
  const ablage = ablageImOrdner(ablageOrdner);
  // Embeddings von der Attrappe statt von Cohere (Ticket 30). Sie füllen abschnitt.
  const bedeutung = cohereErstellen({ schluessel: "nur-fuer-pruefung", fetch: cohereAttrappe().fetch });
  const warteschlange = warteschlangeSofort(einleserErstellen({ db, ablage, guenstig: gateway, bedeutung }));
  // Der Entscheider ruft kein Modell. Er ordnet jede Eingabe als Antwort ein, so füllen die Turns auch lernhandlung.
  const entscheider = entscheiderFest({
    weiterleitung: "antwort",
    eigenerVersuch: true,
    diagrammArt: null,
    lernhandlung: "proaktiv",
    art: "antwort_mit_begruendung",
    konfidenz: null,
  });
  // Bei unklarem Treffer der Quellenprüfung entscheidet die Regel des Codes, auch sie ohne Modell (Ticket 123).
  const app = appErstellen({
    db,
    auth,
    gateway,
    dokumente: { ablage, warteschlange },
    entscheider,
    fundstellen: null,
    bedeutung,
    wochenkosten: kostenlimit.woche,
    // Ticket 393: Jeder iCal-Link antwortet ohne Netz mit einem Kalender mit einem Termin heute. Der Server übernimmt nur
    // Termine aus einem Fenster um heute.
    kalenderAbruf: () =>
      Promise.resolve(
        `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:Extern\r\nDTSTART;VALUE=DATE:${new Date().toISOString().slice(0, 10).replaceAll("-", "")}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`,
      ),
    // Ticket 51: Der Prüfaufruf beim Speichern geht hier an keinen Anbieter, er lässt jeden Schlüssel zu.
    eigenerSchluessel: eigenerSchluesselErstellen({
      db,
      geheimnis: randomBytes(32).toString("hex"),
      katalog: katalogAus(kopieLesen()),
      pruefaufruf: () => Promise.resolve(),
    }),
    // Tickets 202 und 203: ebenso für die Schlüssel für Jev und Deepgram.
    dienstschluessel: dienstschluesselErstellen({
      db,
      geheimnis: randomBytes(32).toString("hex"),
      angeboten: { typesafe: true, deepgram: true, tavily: true, mistral: true, cohere: true },
      vorgabe: () => Promise.resolve(true),
      pruefaufruf: () => Promise.resolve(),
    }),
  });
  const ids: string[] = [];
  try {
    for (let i = 0; i < 2; i++) {
      const benutzername = `rls_${randomUUID().slice(0, 8)}`;
      const passwort = randomUUID();
      const { personId } = await kontoAnlegen(auth, { benutzername, startpasswort: passwort });
      const kopf = { origin: ursprung, "content-type": "application/json" };
      const login = await app.request(`${ursprung}/api/auth/sign-in/username`, {
        method: "POST",
        headers: kopf,
        body: JSON.stringify({ username: benutzername, password: passwort }),
      });
      const cookie = cookieAus(login);
      const erster = await app.request(`${ursprung}/api/erster-login`, {
        method: "POST",
        headers: { ...kopf, cookie },
        body: JSON.stringify({
          neuesPasswort: randomUUID(),
          sprache: "de",
          zustimmungen: { nutzungsbedingungen: true, datenschutz: true },
        }),
      });
      if (erster.status !== 204) throw new Error(`Testdaten: erster Login gab ${String(erster.status)}`);
      const neuesThema = await app.request(`${ursprung}/api/themen`, {
        method: "POST",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ name: "Thema", ordnerId: null }),
      });
      if (neuesThema.status !== 201) throw new Error(`Testdaten: Thema anlegen gab ${String(neuesThema.status)}`);
      const { id: themaId } = z.object({ id: z.uuid() }).parse(await neuesThema.json());
      const neuerTermin = await app.request(`${ursprung}/api/termine`, {
        method: "POST",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ themaId, name: "Termin", art: "pruefung", datum: "2027-01-01" }),
      });
      if (neuerTermin.status !== 201) throw new Error(`Testdaten: Termin anlegen gab ${String(neuerTermin.status)}`);
      // Ein PDF mit einer Seite mit eigenem Bild: Es füllt dokument, seite und bildbeschreibung.
      const formular = new FormData();
      const pdf = pdfBauen([{ zeilen: [`Folie von ${benutzername}`], bild: true }]);
      formular.set("datei", new File([new Uint8Array(pdf)], "folien.pdf"));
      formular.set("nichtVertraulich", "true");
      const upload = await app.request(`${ursprung}/api/themen/${themaId}/dokumente`, {
        method: "POST",
        headers: { origin: ursprung, cookie },
        body: formular,
      });
      if (upload.status !== 201) throw new Error(`Testdaten: Upload gab ${String(upload.status)}`);
      const { id: dokumentId } = z.object({ id: z.uuid() }).parse(await upload.json());
      const markiert = await app.request(`${ursprung}/api/dokumente/${dokumentId}/markierungen`, {
        method: "POST",
        headers: { ...kopf, cookie },
        body: JSON.stringify({
          seite: 1,
          rechtecke: [{ left: 10, top: 10, width: 50, height: 12 }],
          text: "Folie",
          notiz: "Notiz",
          farbe: "gruen",
        }),
      });
      if (markiert.status !== 201) throw new Error(`Testdaten: Markierung anlegen gab ${String(markiert.status)}`);
      const lernziele = await app.request(`${ursprung}/api/themen/${themaId}/lernziele`, {
        method: "POST",
        headers: { ...kopf, cookie },
        body: JSON.stringify({
          lernziele: [
            { wortlaut: "Grundlage", denkstufe: "remember", erkennbarAn: "", grundlagen: [] },
            { wortlaut: "Ziel", denkstufe: "apply", erkennbarAn: "", grundlagen: [0] },
          ],
        }),
      });
      if (lernziele.status !== 201) throw new Error(`Testdaten: Lernziele speichern gab ${String(lernziele.status)}`);
      const [grundlage, ziel] = z.array(z.object({ id: z.uuid() })).parse(await lernziele.json());
      // Ticket 168: ein bearbeiteter Plan der Lernziele füllt lernzielplan. Seit Ticket 218 bestimmt seine Reihenfolge
      // den Plan der Session, darum steht die Grundlage vorn wie in den Aufnahmen.
      const lernzielplan = await app.request(`${ursprung}/api/themen/${themaId}/lernzielplan`, {
        method: "PUT",
        headers: { ...kopf, cookie },
        body: JSON.stringify({
          schritte: { [grundlage?.id ?? ""]: 1, [ziel?.id ?? ""]: 2 },
          pfeile: [{ von: grundlage?.id, nach: ziel?.id }],
        }),
      });
      if (lernzielplan.status !== 200) throw new Error(`Testdaten: Lernzielplan speichern gab ${String(lernzielplan.status)}`);
      const neueSession = await app.request(`${ursprung}/api/sessions`, {
        method: "POST",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ themaId, lernzielIds: [ziel?.id], dokumentIds: [dokumentId] }),
      });
      if (neueSession.status !== 201) throw new Error(`Testdaten: Session starten gab ${String(neueSession.status)}`);
      const { id: sessionId } = z.object({ id: z.uuid() }).parse(await neueSession.json());
      const plan = await app.request(`${ursprung}/api/sessions/${sessionId}/plan`, { method: "POST", headers: { ...kopf, cookie } });
      if (plan.status !== 201) throw new Error(`Testdaten: Plan gab ${String(plan.status)}`);
      // Einschätzung, Vermutung und Wiedergabe im ersten Schritt: Sie füllen Material und Nachrichten der Session,
      // schritt.einschaetzung, versuch und bewertungspunkt.
      for (const eingabe of [
        { text: "Weiss nicht", sicherheit: null },
        { text: "Vermutung", sicherheit: 30 },
        { text: "Wiedergabe", sicherheit: 70 },
      ]) {
        const schrittTurn = await app.request(`${ursprung}/api/sessions/${sessionId}/turny`, {
          method: "POST",
          headers: { ...kopf, cookie },
          body: JSON.stringify(eingabe),
        });
        if (!(await schrittTurn.text()).includes("event: fertig")) {
          throw new Error(`Testdaten: Turn im Schritt gab ${String(schrittTurn.status)}`);
        }
      }
      // Die Bitte um einen Hinweis zur Lernzielfrage: Bewertung und Schleife füllen hinweis, ihre Bewertungspunkte haben
      // konzept gefüllt (Ticket 17, seit Ticket 230 ohne eigenen Weg für Hinweise).
      const hinweis = await app.request(`${ursprung}/api/sessions/${sessionId}/turny`, {
        method: "POST",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ text: "Gib mir einen Hinweis.", sicherheit: null }),
      });
      if (!(await hinweis.text()).includes("event: fertig")) throw new Error(`Testdaten: Hinweis gab ${String(hinweis.status)}`);
      // Die Person überspringt die Lernzielfrage mit Gründen: Das füllt ueberspringen (Ticket 23).
      const uebersprungen = await app.request(`${ursprung}/api/sessions/${sessionId}/ueberspringen`, {
        method: "POST",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ gruende: ["unklar"], anderer: "Zu lang" }),
      });
      if (!(await uebersprungen.text()).includes("event: fertig")) {
        throw new Error(`Testdaten: Überspringen gab ${String(uebersprungen.status)}`);
      }
      // Eine Nebenfrage über "Turny fragen": Turny fragt zurück, das füllt nebenfrage samt Update (Ticket 120).
      const neben = await app.request(`${ursprung}/api/sessions/${sessionId}/nebenfragen`, {
        method: "POST",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ text: "Was ist die Nachlast?" }),
      });
      if (!(await neben.text()).includes("event: fertig")) throw new Error(`Testdaten: Nebenfrage gab ${String(neben.status)}`);
      // Ticket 554: eine festgehaltene Planänderung. Ohne Änderung am Plan, damit die Aufträge danach gleich bleiben.
      await alsPerson(db, personId, async (tx) => {
        const [n] = await tx.select({ id: nachricht.id }).from(nachricht).where(eq(nachricht.sessionId, sessionId)).limit(1);
        const stand = { schritte: [], sessionPfeile: [], thema: null };
        await tx.insert(planaenderung).values({ personId, sessionId, nachrichtId: n?.id ?? "", vorher: stand, nachher: stand, einschaetzungen: {}, neueLernziele: [] });
      });
      // Die Person beantwortet die Energiefrage der Zwischenfrage: füllt befinden (Ticket 26).
      const befinden = await app.request(`${ursprung}/api/sessions/${sessionId}/befinden`, {
        method: "POST",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ energie: 3, zeit: 30 }),
      });
      if (befinden.status !== 204) throw new Error(`Testdaten: Befinden gab ${String(befinden.status)}`);
      // Turny schreibt eine Karteikarte zum Lernziel, die Person markiert sie: füllt karteikarte samt Update (Ticket 25).
      // Löschen darf turned_app seit Ticket 127; verhaltenPruefen versucht darum auch, Karten von Person B zu löschen.
      const karten = await app.request(`${ursprung}/api/themen/${themaId}/karten`, {
        method: "POST",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ lernzielIds: [ziel?.id] }),
      });
      if (karten.status !== 201) throw new Error(`Testdaten: Karteikarten gaben ${String(karten.status)}`);
      const [karte] = z.array(z.object({ id: z.uuid() })).parse(await karten.json());
      const markiertKarte = await app.request(`${ursprung}/api/karten/${karte?.id ?? ""}`, {
        method: "PATCH",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ unklar: true }),
      });
      if (markiertKarte.status !== 200) throw new Error(`Testdaten: Karte markieren gab ${String(markiertKarte.status)}`);
      // Ticket 28: Turnys Erklärung kommt in die Mitschrift, geht mit Zurück wieder heraus und kommt nochmals hinein. Danach
      // sperrt die Person die Mitschrift und ändert sie als Markdown: füllt mitschrift, ihre Notiz und aenderung
      // samt Updates, und mitschrift_automatisch an person.
      const gespraech = z
        .object({ nachrichten: z.array(z.object({ id: z.uuid(), rolle: z.string(), text: z.string() })) })
        .parse(await (await app.request(`${ursprung}/api/sessions/${sessionId}/gespraech`, { headers: { cookie } })).json());
      const erklaerung = gespraech.nachrichten.find((n) => n.rolle === "turny" && n.text.includes("Nachlast"));
      const eintragen = async () => {
        const eintrag = await app.request(`${ursprung}/api/sessions/${sessionId}/mitschrift/eintraege`, {
          method: "POST",
          headers: { ...kopf, cookie },
          body: JSON.stringify({ nachrichtId: erklaerung?.id }),
        });
        if (eintrag.status !== 200) throw new Error(`Testdaten: In die Mitschrift gab ${String(eintrag.status)}`);
      };
      await eintragen();
      const zurueck = await app.request(`${ursprung}/api/sessions/${sessionId}/mitschrift/zurueck`, { method: "POST", headers: { ...kopf, cookie } });
      if (zurueck.status !== 200) throw new Error(`Testdaten: Zurück in der Mitschrift gab ${String(zurueck.status)}`);
      await eintragen();
      const gesperrt = await app.request(`${ursprung}/api/sessions/${sessionId}/mitschrift`, {
        method: "PATCH",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ gesperrt: true, markdown: `## Konzepte\n\n### Nachlast\n- von ${benutzername}` }),
      });
      if (gesperrt.status !== 200) throw new Error(`Testdaten: Mitschrift ändern gab ${String(gesperrt.status)}`);
      const automatisch = await app.request(`${ursprung}/api/ich`, {
        method: "PATCH",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ mitschriftAutomatisch: true }),
      });
      if (automatisch.status !== 200) throw new Error(`Testdaten: Automatisch gab ${String(automatisch.status)}`);
      // Ein Text ohne Thema in einer Session ohne Thema (Ticket 68): Das Dokument gehört der Session.
      const ohneThema = new FormData();
      ohneThema.set("datei", new File([`Notizen von ${benutzername}`], "notizen.txt"));
      ohneThema.set("nichtVertraulich", "true");
      const uploadOhneThema = await app.request(`${ursprung}/api/dokumente`, {
        method: "POST",
        headers: { origin: ursprung, cookie },
        body: ohneThema,
      });
      if (uploadOhneThema.status !== 201) throw new Error(`Testdaten: Upload ohne Thema gab ${String(uploadOhneThema.status)}`);
      const { id: notizenId } = z.object({ id: z.uuid() }).parse(await uploadOhneThema.json());
      const sessionOhneThema = await app.request(`${ursprung}/api/sessions`, {
        method: "POST",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ themaId: null, schwerpunkt: "Notizen", dokumentIds: [notizenId] }),
      });
      if (sessionOhneThema.status !== 201) {
        throw new Error(`Testdaten: Session ohne Thema starten gab ${String(sessionOhneThema.status)}`);
      }
      // Die Session ohne Thema abschliessen, ohne Plan also ohne Abschlussfrage. Nacherzählung überspringen und die
      // Reibungsfrage beantworten füllt nacherzaehlung und reibung, ohne Turny (Ticket 27).
      const { id: ohneThemaId } = z.object({ id: z.uuid() }).parse(await sessionOhneThema.json());
      for (const [weg, body] of [
        ["abschliessen", undefined],
        ["nacherzaehlung", { ueberspringen: true }],
        ["reibung", { punkte: ["warten"], text: `Reibung von ${benutzername}` }],
      ] as const) {
        const antwort = await app.request(`${ursprung}/api/sessions/${ohneThemaId}/${weg}`, {
          method: "POST",
          headers: { ...kopf, cookie },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
        if (!antwort.ok) throw new Error(`Testdaten: ${weg} gab ${String(antwort.status)}`);
      }
      // Ticket 200: die Mitschrift der ersten Session in die Session ohne Thema holen, füllt session_mitschrift. Die ID der
      // Mitschrift zeigt die Session-API nicht.
      const [ersteMitschrift] = await alsPerson(db, personId, (tx) =>
        tx.select({ id: mitschrift.id }).from(mitschrift).where(eq(mitschrift.sessionId, sessionId)),
      );
      // Ticket 204: Die App schreibt `mitschrift_block` nicht mehr, die Tabelle hält nur die Mitschriften von vor dem
      // Umzug. Eine Zeile wie aus dieser Zeit, damit die Prüfung auch hier zwei Personen trennt.
      if (ersteMitschrift)
        await alsPerson(db, personId, (tx) =>
          tx.insert(mitschriftBlock).values({ personId, mitschriftId: ersteMitschrift.id, abschnitt: "konzepte", inhalt: `alt von ${benutzername}`, reihenfolge: 0 }),
        );
      const mitschriftGeholt = await app.request(`${ursprung}/api/sessions/${ohneThemaId}/kontext`, {
        method: "PUT",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ art: "andere_mitschrift", id: ersteMitschrift?.id, zustand: "an" }),
      });
      if (mitschriftGeholt.status !== 200) throw new Error(`Testdaten: Mitschrift in die Session gab ${String(mitschriftGeholt.status)}`);
      // Ein Text unter "Nicht zugeordnet", keiner Session gegeben (Ticket 81). Die App darf Dokumente löschen, nur eigene.
      const liegtNichtZugeordnet = new FormData();
      liegtNichtZugeordnet.set("datei", new File([`Liegt von ${benutzername}`], "liegt.txt"));
      liegtNichtZugeordnet.set("nichtVertraulich", "true");
      const uploadLiegt = await app.request(`${ursprung}/api/dokumente`, {
        method: "POST",
        headers: { origin: ursprung, cookie },
        body: liegtNichtZugeordnet,
      });
      if (uploadLiegt.status !== 201) throw new Error(`Testdaten: Upload unter Nicht zugeordnet gab ${String(uploadLiegt.status)}`);
      const neuerOrdner = await app.request(`${ursprung}/api/ordner`, {
        method: "POST",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ name: "Ordner" }),
      });
      if (neuerOrdner.status !== 201) throw new Error(`Testdaten: Ordner anlegen gab ${String(neuerOrdner.status)}`);
      // Eine eigene Notiz mit Titel und Text (Ticket 96). Der Server schreibt dabei auch ihr Markdown.
      const neueNotiz = await app.request(`${ursprung}/api/notizen`, { method: "POST", headers: { ...kopf, cookie }, body: "{}" });
      if (neueNotiz.status !== 201) throw new Error(`Testdaten: Notiz anlegen gab ${String(neueNotiz.status)}`);
      const { id: notizId } = z.object({ id: z.uuid() }).parse(await neueNotiz.json());
      const notizText = await app.request(`${ursprung}/api/notizen/${notizId}`, {
        method: "PATCH",
        headers: { ...kopf, cookie },
        body: JSON.stringify({
          titel: "Notiz",
          inhalt: [
            { id: "a", type: "paragraph", props: {}, content: [{ type: "text", text: "Text", styles: {} }], children: [] },
            // Ticket 100: ein Link auf die Notiz selbst füllt die Tabelle link.
            { id: "b", type: "paragraph", props: {}, content: [{ type: "notizLink", props: { notizId, ueberschriftId: "" } }], children: [] },
          ],
        }),
      });
      if (notizText.status !== 200) throw new Error(`Testdaten: Notiz speichern gab ${String(notizText.status)}`);
      // Die Notiz in der Session zu lesen geben (Ticket 174), füllt session_notiz.
      const notizInSession = await app.request(`${ursprung}/api/sessions/${sessionId}/kontext`, {
        method: "PUT",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ art: "notiz", id: notizId, zustand: "an" }),
      });
      if (notizInSession.status !== 200) throw new Error(`Testdaten: Notiz in die Session gab ${String(notizInSession.status)}`);
      // Ein Bild in der Notiz (Ticket 112): ein PNG mit einem Pixel.
      const bildFormular = new FormData();
      const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
      bildFormular.set("datei", new File([Buffer.from(png, "base64")], "bild.png", { type: "image/png" }));
      const bild = await app.request(`${ursprung}/api/notizen/${notizId}/bilder`, {
        method: "POST",
        headers: { origin: ursprung, cookie },
        body: bildFormular,
      });
      if (bild.status !== 201) throw new Error(`Testdaten: Bild hochladen gab ${String(bild.status)}`);
      // Eine Skizze (Ticket 24) mit demselben PNG.
      const skizzeFormular = new FormData();
      skizzeFormular.set("szene", JSON.stringify({ elements: [{ id: "r1", type: "rectangle" }], files: {} }));
      skizzeFormular.set("bild", new File([Buffer.from(png, "base64")], "skizze.png", { type: "image/png" }));
      const skizze = await app.request(`${ursprung}/api/skizzen`, {
        method: "POST",
        headers: { origin: ursprung, cookie },
        body: skizzeFormular,
      });
      if (skizze.status !== 201) throw new Error(`Testdaten: Skizze anlegen gab ${String(skizze.status)}`);
      // Ticket 152: ein eigenes Diagramm.
      const diagramm = await app.request(`${ursprung}/api/diagramme`, { method: "POST", headers: { ...kopf, cookie }, body: "{}" });
      if (diagramm.status !== 201) throw new Error(`Testdaten: Diagramm anlegen gab ${String(diagramm.status)}`);
      // Ticket 108: ein Todo mit Datum und Uhrzeit.
      const todo = await app.request(`${ursprung}/api/todos`, {
        method: "POST",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ titel: "Todo", faellig: "2099-12-31", uhrzeit: "09:00" }),
      });
      if (todo.status !== 201) throw new Error(`Testdaten: Todo anlegen gab ${String(todo.status)}`);
      // Ticket 582: ein Rückblick auf einen Tag.
      const tagebuch = await app.request(`${ursprung}/api/tagebuch/tag/2026-01-05`, {
        method: "PATCH",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ satz: "Rückblick" }),
      });
      if (tagebuch.status !== 204) throw new Error(`Testdaten: Tagebuch eintragen gab ${String(tagebuch.status)}`);
      // Ticket 583: der Plan mit seinen Zeiten und einem Thema.
      const planzeit = await app.request(`${ursprung}/api/planung/zeit`, {
        method: "PATCH",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ maxStunden: 3 }),
      });
      if (planzeit.status !== 204) throw new Error(`Testdaten: Planung der Zeit gab ${String(planzeit.status)}`);
      const planthema = await app.request(`${ursprung}/api/planung/themen`, {
        method: "POST",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ themaId }),
      });
      if (planthema.status !== 200) throw new Error(`Testdaten: Thema planen gab ${String(planthema.status)}`);
      // Ticket 669: ein abgehakter Lerntermin des Plans.
      await alsPerson(db, personId, async (tx) => {
        const [geplant] = await tx.select({ id: planungThema.id }).from(planungThema).where(eq(planungThema.personId, personId));
        if (!geplant) throw new Error("Testdaten: geplantes Thema fehlt");
        await tx.insert(planErledigt).values({ personId, planungThemaId: geplant.id, datum: "2026-01-05", minuten: 30 });
      });
      const platz = await app.request(`${ursprung}/api/leiste/reihenfolge`, {
        method: "PUT",
        headers: { cookie, origin: ursprung, "content-type": "application/json" },
        body: JSON.stringify({ ids: [randomUUID()] }),
      });
      if (platz.status !== 204) throw new Error(`Testdaten: Reihenfolge setzen gab ${String(platz.status)}`);
      const hintergrund = await app.request(`${ursprung}/api/ich`, {
        method: "PATCH",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ hintergrund: "Hintergrund" }),
      });
      if (hintergrund.status !== 200) throw new Error(`Testdaten: Hintergrund setzen gab ${String(hintergrund.status)}`);
      // Zurzeit gibt es keine Attrappe (Ticket 124). Der Klick auf die frühere Attrappe "Bedeutung" steht wie ein
      // bestehender Eintrag direkt in der Tabelle.
      await alsPerson(db, personId, (tx) => tx.insert(attrappeKlick).values({ personId, attrappe: "suche_bedeutung" }));
      const aktiv = await app.request(`${ursprung}/api/aktivitaet`, { method: "POST", headers: { origin: ursprung, cookie } });
      if (aktiv.status !== 204) throw new Error(`Testdaten: aktive Minute gab ${String(aktiv.status)}`);
      // Ticket 307: eine fertige Socke.
      const socke = await app.request(`${ursprung}/api/strickstueck`, { method: "POST", headers: { origin: ursprung, cookie } });
      if (socke.status !== 204) throw new Error(`Testdaten: Socke gab ${String(socke.status)}`);
      // Ticket 385: ein Dreh am Glücksrad, er gibt die Socke aus.
      const dreh = await app.request(`${ursprung}/api/gluecksrad`, {
        method: "POST",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ ansicht: "heute", felder: ["Feld A", "Feld B"] }),
      });
      if (dreh.status !== 200) throw new Error(`Testdaten: Dreh gab ${String(dreh.status)}`);
      // Ticket 393: ein externer Kalender mit einem übernommenen Termin.
      const kalender = await app.request(`${ursprung}/api/kalender-extern`, {
        method: "POST",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ link: `https://kalender.example/${benutzername}.ics` }),
      });
      if (kalender.status !== 201) throw new Error(`Testdaten: externer Kalender gab ${String(kalender.status)}`);
      // Ticket 484: eine eigene Vorlage für die Übersicht. Der Name ist je Person anders: Ein Login ohne RLS sähe ihn sonst als vergeben.
      const vorlage = await app.request(`${ursprung}/api/vorlagen`, {
        method: "POST",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ name: benutzername.slice(0, 30), werte: { fokus: null, tiefe: "standard", zeit: 30, eintraege: 10, folge: "faellig" } }),
      });
      if (vorlage.status !== 201) throw new Error(`Testdaten: Vorlage anlegen gab ${String(vorlage.status)}`);
      // Ticket 531: ein eigener Text zu Turnys Anweisungen. Bei Karteikarten, damit die Aufträge oben das Original behalten.
      const anweisung = await app.request(`${ursprung}/api/anweisungen/karteikarten`, {
        method: "PUT",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ text: "Schreib kurze Karten.", aktiv: true }),
      });
      if (anweisung.status !== 200) throw new Error(`Testdaten: Anweisung speichern gab ${String(anweisung.status)}`);
      // Ticket 38: ein Vorbild.
      const vorbild = await app.request(`${ursprung}/api/vorbilder`, {
        method: "POST",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ name: "Vorbild", echt: false, themaId: null }),
      });
      if (vorbild.status !== 201) throw new Error(`Testdaten: Vorbild anlegen gab ${String(vorbild.status)}`);
      // Ticket 39: eine offene Einladung für einen Freund und eine eigene Challenge mit Teilnahme.
      const einladung = await app.request(`${ursprung}/api/freunde/einladungen`, { method: "POST", headers: { ...kopf, cookie } });
      if (einladung.status !== 201) throw new Error(`Testdaten: Einladung gab ${String(einladung.status)}`);
      const challenge = await app.request(`${ursprung}/api/challenges`, {
        method: "POST",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ zielXp: 100, ende: "2099-12-31" }),
      });
      if (challenge.status !== 201) throw new Error(`Testdaten: Challenge gab ${String(challenge.status)}`);
      // Ticket 42: ein eigenes E-Learning mit Passwort, aus dem Thema mit einem Lernziel und dem Dokument.
      const eLearning = await app.request(`${ursprung}/api/e-learnings`, {
        method: "POST",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ titel: "E-Learning", themaId, lernziele: [grundlage?.id], dokumente: [dokumentId], rechte: true, passwort: "geheim" }),
      });
      if (eLearning.status !== 201) throw new Error(`Testdaten: E-Learning gab ${String(eLearning.status)}`);
      // Ticket 155: Das Öffnen legt eine Kopie mit ihrer Herkunft an. Ohne Dokument: Sein Einlesen verbrauchte im
      // Hintergrund die aufgezeichneten Antworten des Modells, die der Plan des nächsten Kontos braucht.
      const ohneDokument = await app.request(`${ursprung}/api/e-learnings`, {
        method: "POST",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ titel: "E-Learning ohne Dokument", themaId, lernziele: [grundlage?.id], passwort: "geheim" }),
      });
      if (ohneDokument.status !== 201) throw new Error(`Testdaten: E-Learning ohne Dokument gab ${String(ohneDokument.status)}`);
      const { token } = z.object({ token: z.string() }).parse(await ohneDokument.json());
      const geoeffnet = await app.request(`${ursprung}/api/e-learnings/oeffnen`, {
        method: "POST",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ token, passwort: "geheim" }),
      });
      if (geoeffnet.status !== 201) throw new Error(`Testdaten: E-Learning öffnen gab ${String(geoeffnet.status)}`);
      // Ticket 51: ein eigener API-Schlüssel.
      const schluessel = await app.request(`${ursprung}/api/modellzugang`, {
        method: "PUT",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ anbieter: "anthropic", gut: "claude-opus-5-5", guenstig: null, schluessel: `sk-${benutzername}` }),
      });
      if (schluessel.status !== 200) throw new Error(`Testdaten: Eigener Schlüssel gab ${String(schluessel.status)}`);
      // Ticket 202: ein eigener Jev-Schlüssel.
      const jev = await app.request(`${ursprung}/api/dienstschluessel/typesafe`, {
        method: "PUT",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ schluessel: `ts-${benutzername}` }),
      });
      if (jev.status !== 200) throw new Error(`Testdaten: Jev-Schlüssel gab ${String(jev.status)}`);
      // Ticket 203: ein eigener Deepgram-Schlüssel, eine zweite Zeile derselben Person in dienstschluessel.
      const deepgram = await app.request(`${ursprung}/api/dienstschluessel/deepgram`, {
        method: "PUT",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ schluessel: `dg-${benutzername}` }),
      });
      if (deepgram.status !== 200) throw new Error(`Testdaten: Deepgram-Schlüssel gab ${String(deepgram.status)}`);
      // Ticket 626: eine Schachpartie gegen den Bot.
      const schach = await app.request(`${ursprung}/api/schach`, {
        method: "POST",
        headers: { ...kopf, cookie },
        body: JSON.stringify({ staerke: "leicht", themaId: null, zuegeProKarte: 1, falscheBisWechsel: 4, uhrMinuten: null }),
      });
      if (!schach.ok) throw new Error(`Testdaten: Schachpartie gab ${String(schach.status)}`);
      ids.push(personId);
    }
  } finally {
    await Promise.all([db.schliessen(), anmeldung.schliessen()]);
    rmSync(ablageOrdner, { recursive: true, force: true });
  }
  const [a, b] = ids;
  if (!a || !b) throw new Error("Testdaten: zwei Personen erwartet");
  return [a, b];
}

/** Postgres meldet fehlende Rechte, auch durch eine Regel der Row-Level Security, mit Code 42501. */
function istRechtefehler(fehler: unknown): boolean {
  return z.object({ code: z.literal("42501") }).safeParse(fehler).success;
}

async function verhaltenPruefen(
  admin: pg.Client,
  appUrl: string,
  tabellen: PersonTabelle[],
  a: string,
  b: string,
  probleme: string[],
): Promise<void> {
  const app = new pg.Client({ connectionString: appUrl });
  await app.connect();
  try {
    for (const t of tabellen) {
      const tab = bezeichner(t.name);
      const sp = bezeichner(t.spalte);
      const [zaehlung] = await zeilen(
        admin,
        z.object({ a: anzahl, b: anzahl }),
        `SELECT count(*) FILTER (WHERE ${sp} = $1) AS a, count(*) FILTER (WHERE ${sp} = $2) AS b FROM ${tab}`,
        [a, b],
      );
      const eigene = zaehlung?.a ?? 0;
      if (eigene === 0 || (zaehlung?.b ?? 0) === 0) {
        probleme.push(`${t.name}: keine Testdaten für beide Personen. Ergänze testdatenAnlegen in scripts/rls/pruefung.ts`);
      }

      await app.query("BEGIN");
      try {
        if (t.rechte.select) {
          const [ohne] = await zeilen(app, z.object({ n: anzahl }), `SELECT count(*) AS n FROM ${tab}`);
          if (ohne?.n !== 0) probleme.push(`${t.name}: ohne Person sind Zeilen sichtbar`);
        }
        await app.query("SELECT set_config('turned.person_id', $1, true)", [a]);
        if (t.rechte.select) {
          const [r] = await zeilen(
            app,
            z.object({ fremd: anzahl, eigen: anzahl }),
            `SELECT count(*) FILTER (WHERE ${sp} <> $1) AS fremd, count(*) FILTER (WHERE ${sp} = $1) AS eigen FROM ${tab}`,
            [a],
          );
          if (!r || r.fremd !== 0) probleme.push(`${t.name}: Person A sieht Zeilen einer anderen Person`);
          if (r && r.eigen !== eigene) probleme.push(`${t.name}: Person A sieht nicht alle eigenen Zeilen`);
        }
        if (t.rechte.update) {
          const spalte = await ersteAenderbareSpalte(admin, t.name);
          if (spalte) {
            const s = bezeichner(spalte);
            const res = await app.query(`UPDATE ${tab} SET ${s} = ${s} WHERE ${sp} = $1`, [b]);
            if (res.rowCount) probleme.push(`${t.name}: Person A ändert Zeilen von Person B`);
          } else {
            probleme.push(
              `${t.name}: ${ROLLE.app} darf ändern, aber keine Spalte ist zugleich lesbar und änderbar. Die Prüfung kann das Ändern nicht testen`,
            );
          }
        }
        if (t.rechte.delete) {
          const res = await app.query(`DELETE FROM ${tab} WHERE ${sp} = $1`, [b]);
          if (res.rowCount) probleme.push(`${t.name}: Person A löscht Zeilen von Person B`);
          // Ohne WHERE liest DELETE keine Spalte, darum gilt dann nur die Regel für DELETE, nicht die für SELECT. Eine zu
          // offene Regel für DELETE fällt nur so auf (Ticket 127). Scheitert der Befehl, etwa an einem Fremdschlüssel,
          // ist nichts gelöscht.
          await app.query("SAVEPOINT alle_loeschen");
          try {
            const alle = await app.query(`DELETE FROM ${tab}`);
            if ((alle.rowCount ?? 0) > eigene) probleme.push(`${t.name}: Person A löscht ohne Bedingung Zeilen von Person B`);
          } catch {
            // nichts gelöscht
          } finally {
            await app.query("ROLLBACK TO SAVEPOINT alle_loeschen");
          }
        }
      } finally {
        await app.query("ROLLBACK");
      }

      if (t.rechte.insert) {
        await app.query("BEGIN");
        try {
          await app.query("SELECT set_config('turned.person_id', $1, true)", [a]);
          await app.query(`INSERT INTO ${tab} (${sp}) VALUES ($1)`, [b]);
          probleme.push(`${t.name}: Person A schreibt Zeilen im Namen von Person B`);
        } catch (fehler) {
          if (!istRechtefehler(fehler)) {
            probleme.push(`${t.name}: Schreiben für Person B scheiterte nicht an der Row-Level Security (${String(fehler)})`);
          }
        } finally {
          await app.query("ROLLBACK");
        }
      }
    }
  } finally {
    await app.end();
  }
}

/** Eine Spalte, die turned_app lesen und ändern darf. Mit ihr prüft `SET x = x`, ob fremde Zeilen änderbar sind. */
async function ersteAenderbareSpalte(admin: pg.Client, tabelle: string): Promise<string | null> {
  const [r] = await zeilen(
    admin,
    z.object({ spalte: z.string() }),
    `SELECT a.attname AS spalte FROM pg_attribute a
     WHERE a.attrelid = $1::regclass AND a.attnum > 0 AND NOT a.attisdropped
       AND has_column_privilege($2, a.attrelid, a.attnum, 'UPDATE')
       AND has_column_privilege($2, a.attrelid, a.attnum, 'SELECT')
     ORDER BY a.attnum LIMIT 1`,
    [tabelle, ROLLE.app],
  );
  return r?.spalte ?? null;
}

/**
 * Nur der Administrator schreibt in `modellwahl` (Ticket 50, Migration 0038), auch wenn der Webserver einen Fehler hat.
 * Person A hat keine Rolle. Die Prüfung gibt ihr die Rolle kurz als Superuser und nimmt sie danach wieder.
 */
async function administratorPruefen(admin: pg.Client, appUrl: string, a: string, probleme: string[]): Promise<void> {
  const [t] = await zeilen(
    admin,
    z.object({ rlsan: z.boolean(), rlserzwungen: z.boolean(), spalte_aenderbar: z.boolean(), spalte_setzbar: z.boolean() }),
    `SELECT c.relrowsecurity AS rlsan, c.relforcerowsecurity AS rlserzwungen,
            has_column_privilege($1, 'person', 'administrator', 'UPDATE') AS spalte_aenderbar,
            has_column_privilege($1, 'person', 'administrator', 'INSERT') AS spalte_setzbar
     FROM pg_class c WHERE c.oid = 'modellwahl'::regclass`,
    [ROLLE.app],
  );
  if (!t?.rlsan) probleme.push("modellwahl: Row-Level Security ist nicht eingeschaltet");
  if (!t?.rlserzwungen) probleme.push("modellwahl: Row-Level Security ist nicht erzwungen (FORCE fehlt)");
  if (t?.spalte_aenderbar) probleme.push(`person.administrator: ${ROLLE.app} darf die Spalte ändern`);
  if (t?.spalte_setzbar) probleme.push(`person.administrator: ${ROLLE.app} darf die Spalte beim Anlegen setzen`);

  // Ticket 540: Sperre und Zeitpunkt des Zurücksetzens schreibt nur die Verwaltung über Better Auth.
  const konto = await zeilen(
    admin,
    z.object({ spalte: z.string(), aenderbar: z.boolean() }),
    `SELECT s AS spalte, has_column_privilege($1, 'person', s, 'UPDATE') OR has_column_privilege($1, 'person', s, 'INSERT') AS aenderbar
     FROM unnest(ARRAY['gesperrt', 'passwort_zurueckgesetzt_am']) AS s`,
    [ROLLE.app],
  );
  for (const { spalte, aenderbar } of konto) if (aenderbar) probleme.push(`person.${spalte}: ${ROLLE.app} darf die Spalte schreiben`);

  const einfuegen = `INSERT INTO modellwahl (art, anbieter, modell) VALUES ('gut', 'anthropic', 'rls-pruefung')
                     ON CONFLICT (art) DO UPDATE SET modell = excluded.modell`;
  const app = new pg.Client({ connectionString: appUrl });
  await app.connect();
  // Eine gespeicherte Wahl, die Person A ändern wollen könnte.
  await admin.query("INSERT INTO modellwahl (art, anbieter, modell) VALUES ('guenstig', 'anthropic', 'vorher') ON CONFLICT DO NOTHING");
  try {
    /** Führt `sql` als turned_app aus, mit `person` oder ohne Person, und verwirft alles danach. */
    async function alsApp(person: string | null, sql: string): Promise<{ zeilen: number } | { fehler: unknown }> {
      await app.query("BEGIN");
      try {
        if (person) await app.query("SELECT set_config('turned.person_id', $1, true)", [person]);
        const res = await app.query(sql);
        return { zeilen: res.rowCount ?? 0 };
      } catch (fehler) {
        return { fehler };
      } finally {
        await app.query("ROLLBACK");
      }
    }
    function abgewiesen(r: { zeilen: number } | { fehler: unknown }, was: string, tabelle = "modellwahl"): void {
      if (!("fehler" in r)) probleme.push(`${tabelle}: ${was}`);
      else if (!istRechtefehler(r.fehler)) probleme.push(`${tabelle}: ${was} scheiterte nicht an der Row-Level Security (${String(r.fehler)})`);
    }

    abgewiesen(await alsApp(a, einfuegen), "Person ohne Rolle Administrator schreibt eine Wahl");
    abgewiesen(await alsApp(null, einfuegen), "ohne Person schreibt turned_app eine Wahl");
    const aendern = await alsApp(a, "UPDATE modellwahl SET modell = 'rls-pruefung'");
    if ("fehler" in aendern) probleme.push(`modellwahl: Ändern scheiterte unerwartet (${String(aendern.fehler)})`);
    else if (aendern.zeilen > 0) probleme.push("modellwahl: Person ohne Rolle Administrator ändert eine gespeicherte Wahl");
    const lesen = await alsApp(null, "SELECT 1 FROM modellwahl");
    if (!("zeilen" in lesen) || lesen.zeilen === 0) probleme.push("modellwahl: ohne Person liest turned_app die Wahl nicht");

    // Ticket 70: dieselbe Regel für die Schlüssel von turned, dazu löschen.
    await admin.query("INSERT INTO anbieterschluessel (anbieter, schluessel) VALUES ('mistral', 'rls-pruefung') ON CONFLICT DO NOTHING");
    const schluesselEinfuegen = "INSERT INTO anbieterschluessel (anbieter, schluessel) VALUES ('google', 'rls-pruefung')";
    abgewiesen(await alsApp(a, schluesselEinfuegen), "Person ohne Rolle Administrator schreibt einen Schlüssel", "anbieterschluessel");
    abgewiesen(await alsApp(null, schluesselEinfuegen), "ohne Person schreibt turned_app einen Schlüssel", "anbieterschluessel");
    for (const [was, sql] of [
      ["ändert", "UPDATE anbieterschluessel SET schluessel = 'x'"],
      ["löscht", "DELETE FROM anbieterschluessel"],
    ] as const) {
      const r = await alsApp(a, sql);
      if ("fehler" in r) probleme.push(`anbieterschluessel: ${was} scheiterte unerwartet (${String(r.fehler)})`);
      else if (r.zeilen > 0) probleme.push(`anbieterschluessel: Person ohne Rolle Administrator ${was} einen Schlüssel`);
    }

    const claudeCode = await alsApp(a, "INSERT INTO claude_code_zugang (person_id, modell_gut, modell_guenstig) VALUES (aktuelle_person(), 'opus', 'haiku')");
    if (!("fehler" in claudeCode) || !istRechtefehler(claudeCode.fehler)) {
      probleme.push("claude_code_zugang: Person ohne Rolle Administrator schaltet Claude Code ein");
    }

    await admin.query("UPDATE person SET administrator = true WHERE id = $1", [a]);
    try {
      const alsAdministrator = await alsApp(a, einfuegen);
      if ("fehler" in alsAdministrator) {
        probleme.push(`modellwahl: Der Administrator kann keine Wahl speichern (${String(alsAdministrator.fehler)})`);
      }
    } finally {
      await admin.query("UPDATE person SET administrator = false WHERE id = $1", [a]);
    }
  } finally {
    await admin.query("DELETE FROM modellwahl WHERE modell = 'vorher'");
    await admin.query("DELETE FROM anbieterschluessel WHERE schluessel = 'rls-pruefung'");
    await app.end();
  }
}

/**
 * Ticket 72: Jede Person schreibt eine Meldung, nur der Administrator liest sie, niemand ändert sie, löschen darf nur der Administrator (Ticket 367), auch
 * wenn der Webserver einen Fehler hat. Person A hat keine Rolle. Die Prüfung gibt ihr die Rolle kurz als Superuser.
 */
async function meldungPruefen(admin: pg.Client, appUrl: string, a: string, probleme: string[]): Promise<void> {
  // Ticket 357: Für den Anhang einer Meldung gilt dasselbe.
  for (const tabelle of ["meldung", "meldung_anhang"]) {
    const [t] = await zeilen(
      admin,
      z.object({ rlsan: z.boolean(), rlserzwungen: z.boolean(), aendern: z.boolean(), loeschen: z.boolean() }),
      `SELECT c.relrowsecurity AS rlsan, c.relforcerowsecurity AS rlserzwungen,
              has_table_privilege($1, c.oid, 'UPDATE') AS aendern, has_table_privilege($1, c.oid, 'DELETE') AS loeschen
       FROM pg_class c WHERE c.oid = $2::regclass`,
      [ROLLE.app, tabelle],
    );
    if (!t?.rlsan) probleme.push(`${tabelle}: Row-Level Security ist nicht eingeschaltet`);
    if (!t?.rlserzwungen) probleme.push(`${tabelle}: Row-Level Security ist nicht erzwungen (FORCE fehlt)`);
    if (t?.aendern) probleme.push(`${tabelle}: ${ROLLE.app} darf Meldungen ändern`);
    // Ticket 367: Nur `meldung` hat DELETE, und nur der Administrator löscht über die Policy. Anhänge gehen per Fremdschlüssel mit.
    if (t?.loeschen && tabelle === "meldung_anhang") probleme.push(`${tabelle}: ${ROLLE.app} darf Anhänge löschen`);
  }

  await admin.query("INSERT INTO meldung (ort, freitext, haekchen_fassung) VALUES ('feedback', 'rls-pruefung', 'rls')");
  await admin.query("INSERT INTO meldung_anhang (meldung_id, art, groesse, daten) SELECT id, 'text/plain', 1, '\\x41' FROM meldung WHERE haekchen_fassung = 'rls'");
  const app = new pg.Client({ connectionString: appUrl });
  await app.connect();
  try {
    async function alsApp(person: string | null, sql: string): Promise<{ zeilen: number } | { fehler: unknown }> {
      await app.query("BEGIN");
      try {
        if (person) await app.query("SELECT set_config('turned.person_id', $1, true)", [person]);
        const res = await app.query(sql);
        return { zeilen: res.rowCount ?? 0 };
      } catch (fehler) {
        return { fehler };
      } finally {
        await app.query("ROLLBACK");
      }
    }
    const einfuegen = "INSERT INTO meldung (ort, freitext, haekchen_fassung) VALUES ('feedback', 'neu', 'rls')";
    const lesen = "SELECT 1 FROM meldung";

    const schreibt = await alsApp(a, einfuegen);
    if ("fehler" in schreibt) probleme.push(`meldung: Eine Person kann keine Meldung schreiben (${String(schreibt.fehler)})`);
    const ohne = await alsApp(null, einfuegen);
    if (!("fehler" in ohne)) probleme.push("meldung: ohne Person schreibt turned_app eine Meldung");
    else if (!istRechtefehler(ohne.fehler)) probleme.push(`meldung: Schreiben ohne Person scheiterte nicht an der Row-Level Security (${String(ohne.fehler)})`);
    const liest = await alsApp(a, lesen);
    if (!("zeilen" in liest) || liest.zeilen > 0) probleme.push("meldung: Person ohne Rolle Administrator liest Meldungen");
    const anhangLiest = await alsApp(a, "SELECT 1 FROM meldung_anhang");
    if (!("zeilen" in anhangLiest) || anhangLiest.zeilen > 0) probleme.push("meldung_anhang: Person ohne Rolle Administrator liest Anhänge");

    const loeschtPerson = await alsApp(a, "DELETE FROM meldung");
    if (!("zeilen" in loeschtPerson) || loeschtPerson.zeilen > 0) probleme.push("meldung: Person ohne Rolle Administrator löscht Meldungen");

    await admin.query("UPDATE person SET administrator = true WHERE id = $1", [a]);
    try {
      const loeschtAdministrator = await alsApp(a, "DELETE FROM meldung");
      if (!("zeilen" in loeschtAdministrator) || loeschtAdministrator.zeilen === 0) probleme.push("meldung: Der Administrator löscht keine Meldung");
      const alsAdministrator = await alsApp(a, lesen);
      if (!("zeilen" in alsAdministrator) || alsAdministrator.zeilen === 0) probleme.push("meldung: Der Administrator liest keine Meldung");
    } finally {
      await admin.query("UPDATE person SET administrator = false WHERE id = $1", [a]);
    }
  } finally {
    await admin.query("DELETE FROM meldung WHERE haekchen_fassung = 'rls'");
    await app.end();
  }
}
