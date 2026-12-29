import { wiederholenRouten } from "./wiederholen";
import { fehlerform, unerwarteterFehler } from "./fehlergrund";
import { fehlerRouten } from "./fehler";
import { zwischenfrageRouten } from "./zwischenfrage";
import { Hono } from "hono";
import { defineMiddleware } from "hono/handler";
import { and, asc, eq, isNull } from "drizzle-orm";
import type { Auth } from "./auth";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { einwilligung, lernziel, person, thema, zugang } from "./db/schema";
import { FormFehler, KeineBilder, type Gateway, type Wochenkosten } from "./gateway";
import { BeispielseiteFehlt, beispieldokumenteLesen, bildkriteriumVorschlagen } from "./dokumente/bildkriterium";
import { planungRouten } from "./planung";
import { termineRouten } from "./termine";
import { kalenderExternRouten } from "./kalender-extern";
import { kalenderAbrufen } from "./kalender-abruf";
import { tagebuchRouten } from "./tagebuch";
import { todosRouten } from "./todos";
import { aktivitaetRouten } from "./aktivitaet";
import { profilRouten } from "./profil";
import { schachRouten } from "./schach";
import { attrappenRouten } from "./attrappen";
import { vorbilderRouten } from "./vorbilder";
import { freundeRouten } from "./freunde";
import { challengeRouten } from "./challenge";
import { eLearningRouten } from "./e-learning";
import { markierungRouten } from "./markierungen";
import { papierkorbRouten, themaInPapierkorbLegen, themaUmfang } from "./papierkorb";
import { notizRouten } from "./notizen";
import { ordnerLesen, ordnerRouten, themenOrdnerLesen } from "./ordner";
import { diagrammeRouten } from "./diagramme";
import { schaltplanRouten } from "./schaltplan";
import { inhalteRouten } from "./inhalte";
import { mitGroessengrenze } from "./groessengrenze";
import { skizzenRouten } from "./skizzen";
import { handyfotoRouten, handyfotosErstellen, handykanalRouten, type Handyfotos, type Handyweg } from "./handyfoto";
import { mitSicherheitskopf } from "./sicherheitskopf";
import { themaAusZeile } from "./thema";
import {
  ersterLoginSchema,
  kontoLoeschenSchema,
  turnedZuruecksetzenSchema,
  ichAendernSchema,
  bildkriteriumAnfrageSchema,
  type BildkriteriumVorschlag,
  type Beispieldokument,
  uebersichtAusgeblendetLesen,
  themaAnlegenSchema,
  type Themenkarte,
  themaAendernSchema,
  themaLoeschenWahlSchema,
  type ThemaUmfang,
  type Thema,
  type ThemenUebersicht,
  zustimmungNachholenSchema,
  type Fehler,
  type Ich,
  type Zustimmung,
  type LoginZustimmung,
  type MeldungEntwicklung,
} from "../shared/schemas";
import { offeneZustimmungen } from "../shared/zustimmungen";
import { zustimmungenSpeichern } from "./einwilligung";
import { idAusPfad, istFremdschluesselFehler, type Angemeldet, eingabeLesen, idPflicht } from "./http";
import type { Ablage } from "./dokumente/ablage";
import { kontenRouten } from "./konten";
import { kontoLoeschen, turnedZuruecksetzen } from "./konto";
import type { Betreiber, BetreiberAntwort } from "../shared/betreiber";
import { exportRouten } from "./datenexport";
import { linkRouten } from "./notiz-links";
import { dokumentRouten } from "./dokumente/routen";
import { probePdfRouten } from "./probe-pdfs";
import { webfundRouten } from "./webfunde";
import { karteikartenRouten } from "./karteikarten";
import { leisteRouten } from "./leiste";
import { lesezeichenRouten } from "./lesezeichen";
import { gebremstAnmelden, loginbremseErstellen } from "./loginbremse";
import { mitschreiberErstellen, mitschriftRouten } from "./mitschrift";
import { lernzielRouten } from "./lernziele";
import { modellFehler } from "./modellfehler";
import { exaktVorschlagRouten } from "./exakt-vorschlag";
import { lernzielplanRouten } from "./lernzielplan";
import { pfadRouten } from "./pfad-von-hand";
import { planRouten } from "./plan";
import { LANGE_WEGE, vorgaenge } from "./vorgaenge";
import { sessionRouten } from "./sessions";
import { abschlussRouten } from "./abschluss";
import { schrittRouten, vorschreiberErstellen, type Vorschreiber } from "./schritt";
import { sucheRouten } from "./suche";
import { lernsucheRouten } from "./lernsuche";
import type { Jev } from "./jev";
import type { Kostenlimit } from "./gateway/kostenlimit";
import type { Bedeutung } from "./bedeutung";
import { entscheiderMitLehrmodell, type Entscheider } from "./entscheider";
import type { FundstellenEntscheider } from "./quellenpruefung";
import type { Warteschlange } from "./dokumente/warteschlange";
import type { ClaudeCodeZugang } from "./claude-code-zugang";
import { administratorRouten, istAdministrator } from "./administrator";
import { diensteVonTurnedErstellen, type DiensteVonTurned } from "./dienste-von-turned";
import type { EinbettenNachholen } from "./einbetten-nachholen";
import { meldungenRouten } from "./meldungen";
import { entwicklungMelden } from "./entwicklung-melden";
import type { Modellwahl } from "./modellwahl";
import type { EigenerSchluessel } from "./eigener-schluessel";
import { chatgptRueckkehrRoute, modellzugangRouten } from "./modellzugang";
import type { ChatGptZugang } from "./chatgpt-zugang";
import type { LokalerZugang } from "./lokaler-zugang";
import { mikrofonRouten, umschreiberNachWahl } from "./mikrofon";
import type { LokaleUmschrift } from "./umschrift-lokal";
import { dienstschluesselRouten, type Dienstschluessel } from "./dienstschluessel";
import { entscheidermodelleRouten } from "./entscheidermodelle";
import { umschriftRouten } from "./umschrift";
import { anweisungenRouten } from "./anweisungen-routen";
import { vorlagenLesen, vorlagenRouten } from "./vorlagen";
import { websucheRouten, type WebsucheDienst } from "./websuche";
import { deepgramErstellen, type Umschreiber } from "./deepgram";

/** Einzige Wege von Better Auth, die der Browser erreicht. Alles andere, etwa Registrierung, gibt 404. */
const ERLAUBTE_AUTH_WEGE = new Set([
  "POST /api/auth/sign-in/username",
  "POST /api/auth/sign-out",
  "GET /api/auth/get-session",
]);

/** Was eine Person erreicht, solange ihr Startpasswort gilt. Abmelden läuft über Better Auth. */
const WEGE_MIT_STARTPASSWORT = new Set(["GET /api/ich", "POST /api/erster-login"]);

/** Offene Zustimmungen der Person, deren Zeilen `tx` sieht. */
async function offeneLesen(tx: AppDb): Promise<LoginZustimmung[]> {
  const gegeben = await tx
    .select({ textfassung: einwilligung.textfassung })
    .from(einwilligung)
    .where(isNull(einwilligung.widerrufenAm));
  return offeneZustimmungen(gegeben.map((g) => g.textfassung));
}

/** Die Person, wie GET /api/ich sie zeigt. Null, wenn `tx` sie nicht sieht. */
async function ichLesen(tx: AppDb, personId: string): Promise<Ich | null> {
  const [p] = await tx.select().from(person).where(eq(person.id, personId));
  if (!p) return null;
  return {
    benutzername: p.username,
    sprache: p.sprache,
    mussPasswortWechseln: p.mussPasswortWechseln,
    offeneZustimmungen: await offeneLesen(tx),
    hintergrund: p.hintergrund,
    ablenkungsHinweis: p.ablenkungsHinweis,
    pomodoroPause: p.pomodoroPause,
    pausenton: p.pausenton,
    countdown: p.countdown,
    countdownSekunden: p.countdownSekunden,
    mitschriftAutomatisch: p.mitschriftAutomatisch,
    zwischenfrage: p.zwischenfrage,
    zwischenfrageSekunden: p.zwischenfrageSekunden,
    zusammenfassenAb: p.zusammenfassenAb,
    karteikartenAlleThemen: p.karteikartenAlleThemen,
    zahlenImZusammenhang: p.zahlenImZusammenhang,
    xpAnzeigen: p.xpAnzeigen,
    streakAnzeigen: p.streakAnzeigen,
    kontextGetrennt: p.kontextGetrennt,
    nachfrageBeiStille: p.nachfrageBeiStille,
    stricken: p.stricken,
    turnyBegeistert: p.turnyBegeistert,
    turnyErmutigend: p.turnyErmutigend,
    turnyEigenerText: p.turnyEigenerText,
    uebersichtAusgeblendet: uebersichtAusgeblendetLesen(p.uebersichtAusgeblendet),
    leitlinienWebsites: p.leitlinienWebsites,
    bildkriterium: p.bildkriterium,
    mistralOcr: p.mistralOcr,
    tagEndetUm: p.tagEndetUm.slice(0, 5),
    zeitfaktor: p.zeitfaktor,
    ressourcen: p.ressourcen,
    feiern: p.feiern,
    vorlagen: await vorlagenLesen(tx),
    begruessungGesehen: p.begruessungGesehen,
    administrator: p.administrator,
    verwaltungAnzeigen: p.verwaltungAnzeigen,
    ...(p.mussPasswortWechseln && p.passwortZurueckgesetztAm ? { passwortZurueckgesetztAm: p.passwortZurueckgesetztAm.toISOString() } : {}),
  };
}

/** Sperrt die Zeile der Person bis zum Ende der Transaktion. Eine gleichzeitige Anfrage derselben Person wartet hier. */
async function personSperren(tx: AppDb, personId: string) {
  const [p] = await tx.select().from(person).where(eq(person.id, personId)).for("update");
  return p ?? null;
}

/** Führt `arbeit` aus. Nennt sie einen Ordner, den es für die Person nicht gibt, kommt `ORDNER_FEHLT` statt des Fehlers. */
const ORDNER_FEHLT = Symbol("ordner_fehlt");
async function mitOrdnerPruefung<T>(arbeit: () => Promise<T>): Promise<T | typeof ORDNER_FEHLT> {
  try {
    return await arbeit();
  } catch (fehler) {
    if (istFremdschluesselFehler(fehler)) return ORDNER_FEHLT;
    throw fehler;
  }
}

/** Was Upload und Einlesen brauchen: die Ablage der Dateien und die Warteschlange zum Worker. */
export interface DokumentDienste {
  ablage: Ablage;
  warteschlange: Warteschlange;
}

/**
 * `gateway` spricht mit dem Lehrmodell, `guenstig` mit dem günstigen Modell für Kurzbeschreibungen
 * (01-architektur.md, "Modellrollen"). Ohne `guenstig` schreibt das Lehrmodell auch sie.
 */
export function appErstellen({
  db,
  auth,
  gateway,
  guenstig = gateway,
  dokumente,
  entscheider = entscheiderMitLehrmodell(gateway),
  modellwahl,
  eigenerSchluessel,
  claudeCode,
  chatgpt,
  lokal,
  dienstschluessel,
  diensteVonTurned,
  umschreiber = deepgramErstellen({ schluessel: null }),
  lokaleUmschrift = null,
  websuche,
  fundstellen = entscheiderMitLehrmodell(gateway),
  bedeutung = null,
  einbettenNachholen = null,
  jev = null,
  kostenlimit = null,
  vorschreiber = vorschreiberErstellen({ db, gateway, entscheider, fundstellen, bedeutung }),
  handyweg = () => Promise.resolve({ adresse: null, ueberCloudflare: false }),
  vertrauterVermittler,
  betreiber = null,
  zeitzone = "Europe/Zurich",
  wochenkosten,
  jetzt = () => new Date(),
  handyfotos = handyfotosErstellen(jetzt),
  kalenderAbruf = (link: string) => kalenderAbrufen(link),
  anEntwicklung = entwicklungMelden,
}: {
  db: Datenbank;
  auth: Auth;
  gateway: Gateway;
  guenstig?: Gateway;
  dokumente: DokumentDienste;
  /** Ordnet jede Eingabe im Gespräch einer Session ein. Ohne Angabe das Lehrmodell (Ticket 19). */
  entscheider?: Entscheider;
  /** Die Wahl des Administrators (Ticket 50). Ohne sie gibt es die Seite "Modelle" nicht. */
  modellwahl?: Modellwahl;
  /** Ticket 51: der eigene API-Schlüssel der Person. Ohne ihn gibt es /api/modellzugang nicht. */
  eigenerSchluessel?: EigenerSchluessel;
  /** Ticket 466: Claude Code als Modellzugang für Administratoren. Ohne gibt es ihn nicht. */
  claudeCode?: ClaudeCodeZugang;
  /** Ticket 584: "Sign in with ChatGPT" als Modellzugang. Ohne gibt es ihn nicht. */
  chatgpt?: ChatGptZugang;
  /** Ticket 634: ein Modellserver unter eigener Adresse. Ohne gibt es ihn nicht. */
  lokal?: LokalerZugang;
  /** Tickets 202 und 203: die eigenen Schlüssel der Person für Jev und Deepgram. Ohne sie gibt es /api/dienstschluessel nicht. */
  dienstschluessel?: Dienstschluessel;
  /** Ticket 261: die Schlüssel von turned für Cohere, Jev und Deepgram auf der Seite "Modelle". Ohne Angabe nur aus keiner Umgebung. */
  diensteVonTurned?: DiensteVonTurned;
  /** Ticket 203: Umschrift des Mikrofons über Deepgram. Ohne Angabe meldet das Mikrofon "Kein Schlüssel eingerichtet". */
  umschreiber?: Umschreiber;
  /** Ticket 662: Umschrift mit einem Modell auf diesem Rechner. null: Turned läuft nicht lokal. */
  lokaleUmschrift?: LokaleUmschrift | null;
  /** Ticket 291: Websuche über einen eigenen Suchdienst. Ohne Angabe gibt es /api/websuche nicht. */
  websuche?: WebsucheDienst;
  /**
   * Entscheidet bei unklarem Treffer der Quellenprüfung (Ticket 21). Ohne Angabe das Lehrmodell (Ticket 123). null: Dort
   * entscheidet die Regel des Codes, ohne Modell.
   */
  fundstellen?: FundstellenEntscheider | null;
  /** Ticket 86: schreibt Abfragen als Zwischenfrage voraus. null: niemand, die Zwischenfrage bietet dann keine an. */
  vorschreiber?: Vorschreiber | null;
  /** Embeddings und Reranker von Cohere für die Suche nach Bedeutung (Ticket 30). Ohne sucht die Suche nur nach Wortlaut. */
  bedeutung?: Bedeutung | null;
  /** Ticket 279: Dokumente ohne Embeddings auf Zustimmung des Administrators an Cohere schicken. Ohne bietet die Seite nichts an. */
  einbettenNachholen?: EinbettenNachholen | null;
  /** Ticket 258: Jev für die Lernsuche der Übersicht. Ohne ihn ordnet die Stichwortsuche. */
  jev?: Jev | null;
  /** Ticket 258: Ist das Kostenlimit erreicht, fragt die Lernsuche Jev nicht. */
  kostenlimit?: Kostenlimit | null;
  /** Ticket 508: die offenen QR-Codes, geteilt mit der App hinter dem Tunnel. */
  handyfotos?: Handyfotos;
  /** Ticket 505: wie das Handy den Server erreicht, für den QR-Code von "Foto vom Handy". */
  handyweg?: Handyweg;
  /** Ticket 541: Name oder Adresse des Vermittlers, dessen `x-forwarded-for` die Login-Bremse glaubt. Ohne Angabe keinem. */
  vertrauterVermittler?: string;
  /** Ticket 542: wer die Instanz betreibt, für das Impressum. */
  betreiber?: Betreiber | null;
  /** Ticket 38: Zeitzone der Tage im Profil, dieselbe wie die Woche des Kostenlimits (KOSTENLIMIT_ZEITZONE). */
  zeitzone?: string;
  /** Ticket 38: Limit und Verbrauch der laufenden Woche für den Rest im Profil, aus `kostenlimitAusDatenbank`. */
  wochenkosten: Wochenkosten;
  /** Ticket 359: die Uhr, nach der Tage für Tages-Todos enden. Tests stellen sie. */
  jetzt?: () => Date;
  /** Ticket 393: liest einen iCal-Link, nur von öffentlichen Adressen. Tests setzen eine Attrappe ein. */
  kalenderAbruf?: (link: string) => Promise<string>;
  /** Ticket 663: schickt eine Meldung an die Entwicklung von Turned. Tests setzen eine Attrappe ein. */
  anEntwicklung?: (m: MeldungEntwicklung) => Promise<boolean>;
}) {
  const app = new Hono();
  const tagesuhr = { zeitzone, jetzt };
  const loginbremse = loginbremseErstellen(jetzt);
  app.use("*", mitSicherheitskopf);
  // Ticket 333: Jeder Fehler kommt in einer Form zur Oberfläche, mit Herkunft, Wortlaut und ID.
  app.use("/api/*", fehlerform);
  app.onError(unerwarteterFehler);

  // Prüft die Sitzung. Ohne Anmeldung 401, sonst steht die Person in `c.var.personId`.
  const angemeldet = defineMiddleware<Angemeldet>(async (c, next) => {
    const sitzung = await auth.api.getSession({ headers: c.req.raw.headers });
    // Ticket 540: Sperren löscht die Sitzungen. Eine, die im selben Moment entstand, gilt so auch nicht.
    if (!sitzung || sitzung.user.gesperrt) return c.json<Fehler>({ code: "nicht_angemeldet" }, 401);
    // Ticket 525: Mit dem Startpasswort geht nur der erste Login. Er verlangt ein eigenes Passwort und die Zustimmungen.
    if (sitzung.user.mussPasswortWechseln !== false && !WEGE_MIT_STARTPASSWORT.has(`${c.req.method} ${c.req.path}`)) {
      return c.json<Fehler>({ code: "startpasswort" }, 403);
    }
    c.set("personId", sitzung.user.id);
    await next();
  });

  // Ticket 505: Fotos vom Handy, ohne Anmeldung. Der Weg steht vor der Prüfung der Herkunft: Er nutzt kein Cookie, eine
  // fremde Seite kann also nichts im Namen der Person schicken. Es zählt nur das Token im Kopf der Anfrage.
  app.route("/", handyfotoRouten(handyfotos));

  // Ticket 584: der Rücksprung von OpenAI, ohne Anmeldung. Er kommt auf 127.0.0.1 an, dort gilt das Cookie von localhost
  // nicht. Es zählt nur der einmalige `state` in der Adresse.
  if (chatgpt) app.route("/", chatgptRueckkehrRoute(chatgpt));

  app.use("/api/*", mitGroessengrenze);

  // Schreibende Anfragen an die eigenen Wege nur von vertrauter Herkunft, wie Better Auth es für seine Wege prüft.
  // Fehlt der Kopf Origin, gilt die Anfrage als fremd: Browser schicken ihn bei POST immer mit.
  app.use("/api/*", async (c, next) => {
    if (c.req.method === "GET" || c.req.method === "HEAD" || c.req.path.startsWith("/api/auth/")) return next();
    const herkunft = c.req.header("origin");
    const ctx = await auth.$context;
    if (!herkunft || !ctx.isTrustedOrigin(herkunft)) return c.json<Fehler>({ code: "fremde_herkunft" }, 403);
    return next();
  });

  // Die Seite "Modelle" nur für den Administrator (Ticket 50). Für ihn geht die Anfrage weiter zur gebauten Oberfläche,
  // die src/server/index.ts nach diesen Wegen einhängt. Angemeldete Personen ohne die Rolle bekommen 403. Ohne Anmeldung
  // geht die Anfrage ebenfalls weiter, wie auf jeder Seite: Die Oberfläche zeigt dann die Anmeldung.
  app.get("/admin", async (c, next) => {
    const sitzung = await auth.api.getSession({ headers: c.req.raw.headers });
    if (sitzung && !(await istAdministrator(db, sitzung.user.id))) return c.text("403: nur für den Administrator", 403);
    await next();
  });

  // Ticket 505: die Seite, die der QR-Code öffnet. Das Token steht hinter dem # der Adresse und kommt so nie zum Server.
  app.get("/foto", async (c, next) => {
    await next();
    c.header("referrer-policy", "no-referrer");
  });

  app.on(["GET", "POST"], "/api/auth/*", async (c) => {
    if (!ERLAUBTE_AUTH_WEGE.has(`${c.req.method} ${c.req.path}`)) {
      return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    }
    if (c.req.path === "/api/auth/sign-in/username") return gebremstAnmelden(c, auth, loginbremse, vertrauterVermittler);
    if (c.req.path === "/api/auth/sign-out") {
      const sitzung = await auth.api.getSession({ headers: c.req.raw.headers });
      if (sitzung) handyfotos.alleSchliessen(sitzung.user.id);
    }
    return auth.handler(c.req.raw);
  });

  // Alle Wege unter /api ausser /api/auth verlangen eine Anmeldung.
  const geschuetzt = new Hono<Angemeldet>().use(angemeldet);

  // Ticket 650: Karten, Lernziele und Plan laufen weiter, wenn das Fenster zugeht. Vor den Routen, sonst greift es nicht.
  const lange = vorgaenge();
  for (const weg of LANGE_WEGE) geschuetzt.use(weg, lange.imHintergrund);
  geschuetzt.route("/", lange.routen);

  geschuetzt.get("/betreiber", (c) => c.json<BetreiberAntwort>({ betreiber }));

  geschuetzt.get("/ich", async (c) => {
    const ich = await alsPerson(db, c.var.personId, (tx) => ichLesen(tx, c.var.personId));
    if (!ich) return c.json<Fehler>({ code: "nicht_angemeldet" }, 401);
    return c.json<Ich>(ich);
  });

  // Einstellungen der Person ändern, etwa "Dein Hintergrund", das Lernzeitziel (Ticket 38) und das Fenster "Einstellungen" (Ticket 40).
  geschuetzt.patch("/ich", async (c) => {
    const { personId } = c.var;
    const eingabe = await eingabeLesen(c, ichAendernSchema);
    const ich = await alsPerson(db, personId, async (tx) => {
      const { lernzeitziel, ...rest } = eingabe;
      await tx
        .update(person)
        .set({
          ...rest,
          ...(lernzeitziel ? { lernzeitzielArt: lernzeitziel.art, lernzeitzielMinuten: lernzeitziel.minuten } : {}),
          updatedAt: new Date(),
        })
        .where(eq(person.id, personId));
      return ichLesen(tx, personId);
    });
    if (!ich) return c.json<Fehler>({ code: "nicht_angemeldet" }, 401);
    return c.json<Ich>(ich);
  });

  // Ticket 345: die PDFs, aus denen die Person Beispielseiten für den Satz zu den Bildern wählt.
  geschuetzt.get("/bildkriterium/dokumente", async (c) => c.json<Beispieldokument[]>(await beispieldokumenteLesen(db, c.var.personId)));

  // Ticket 345: Vorschlag für den Satz zu den Bildern aus bis zu 3 Beispielseiten, vom günstigen Modell. Speichert nichts.
  geschuetzt.post("/bildkriterium/vorschlag", async (c) => {
    const eingabe = await eingabeLesen(c, bildkriteriumAnfrageSchema);
    try {
      const satz = await bildkriteriumVorschlagen({ db, ablage: dokumente.ablage, gateway: guenstig }, c.var.personId, eingabe.seiten);
      return c.json<BildkriteriumVorschlag>({ satz });
    } catch (fehler) {
      if (fehler instanceof BeispielseiteFehlt) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
      if (fehler instanceof KeineBilder) return c.json<Fehler>({ code: "modell_ohne_bilder" }, 422);
      if (fehler instanceof FormFehler) console.warn("Vorschlag zu den Bildern ohne feste Form:", fehler.message);
      const { code, status, grund } = modellFehler(fehler, "Kein Vorschlag zu den Bildern");
      return c.json<Fehler>({ code, grund }, status);
    }
  });

  // "Konto löschen" in den Einstellungen (Ticket 40), nur mit dem Passwort der Person (Ticket 165).
  geschuetzt.delete("/konto", async (c) => {
    const eingabe = await eingabeLesen(c, kontoLoeschenSchema);
    const chatgptWiderrufen = await chatgpt?.widerrufVorbereiten(c.var.personId);
    const ergebnis = await kontoLoeschen(auth, dokumente, c.var.personId, eingabe.passwort);
    if (ergebnis === "falsches_passwort") return c.json<Fehler>({ code: ergebnis }, 403);
    // Das Konto ist weg. Die Person wartet nicht darauf, dass OpenAI den Widerruf bestätigt.
    void chatgptWiderrufen?.();
    handyfotos.alleSchliessen(c.var.personId);
    return c.body(null, 204);
  });

  // "Turned zurücksetzen" in den Einstellungen (Ticket 623), mit demselben Ablauf. Das Konto bleibt angemeldet.
  geschuetzt.post("/konto/zuruecksetzen", async (c) => {
    const { personId } = c.var;
    const eingabe = await eingabeLesen(c, turnedZuruecksetzenSchema);
    const chatgptWiderrufen = eingabe.einstellungen ? await chatgpt?.widerrufVorbereiten(personId) : undefined;
    const ergebnis = await turnedZuruecksetzen(auth, { ...dokumente, db }, personId, eingabe);
    if (ergebnis === "falsches_passwort") return c.json<Fehler>({ code: ergebnis }, 403);
    void chatgptWiderrufen?.();
    handyfotos.alleSchliessen(personId);
    return c.body(null, 204);
  });

  geschuetzt.post("/erster-login", async (c) => {
    const { personId } = c.var;
    const { neuesPasswort, sprache } = await eingabeLesen(c, ersterLoginSchema);

    const ctx = await auth.$context;

    // Passwort, Zustimmungen und Abschluss in einer Transaktion, unter Row-Level Security.
    // Scheitert ein Teil, bleibt das Startpasswort gültig und der erste Login offen.
    const ergebnis = await alsPerson(db, personId, async (tx): Promise<"erledigt" | Fehler["code"]> => {
      const p = await personSperren(tx, personId);
      if (!p?.mussPasswortWechseln) return "bereits_erledigt";

      // Das Startpasswort zählt nicht als eigenes. Den Hash liest nur Better Auth.
      const bisher = await ctx.internalAdapter.findCredentialAccount(personId);
      if (bisher?.password && (await ctx.password.verify({ hash: bisher.password, password: neuesPasswort }))) {
        return "gleiches_passwort";
      }
      const geaendert = await tx
        .update(zugang)
        .set({ password: await ctx.password.hash(neuesPasswort), updatedAt: new Date() })
        .where(and(eq(zugang.personId, personId), eq(zugang.providerId, "credential")))
        .returning({ id: zugang.id });
      if (geaendert.length !== 1) throw new Error("Erster Login: Zugang mit Passwort fehlt");

      await zustimmungenSpeichern(tx, personId, await offeneLesen(tx), sprache);
      await tx
        .update(person)
        .set({ mussPasswortWechseln: false, sprache, updatedAt: new Date() })
        .where(eq(person.id, personId));
      return "erledigt";
    });
    if (ergebnis === "bereits_erledigt") return c.json<Fehler>({ code: ergebnis }, 409);
    if (ergebnis !== "erledigt") return c.json<Fehler>({ code: ergebnis }, 400);
    return c.body(null, 204);
  });

  // Neue Textfassung: Zustimmung nachholen. Das Passwort bleibt, dafür ist /api/erster-login da.
  geschuetzt.post("/zustimmungen", async (c) => {
    const { personId } = c.var;
    const { arten, sprache } = await eingabeLesen(c, zustimmungNachholenSchema);

    const ergebnis = await alsPerson(db, personId, async (tx): Promise<"erledigt" | Fehler["code"]> => {
      await personSperren(tx, personId);
      const offen = await offeneLesen(tx);
      if (offen.length === 0) return "bereits_erledigt";
      if (!offen.every((art) => arten.includes(art))) return "ungueltige_eingabe";
      await zustimmungenSpeichern(tx, personId, offen, sprache);
      return "erledigt";
    });
    if (ergebnis === "bereits_erledigt") return c.json<Fehler>({ code: ergebnis }, 409);
    if (ergebnis !== "erledigt") return c.json<Fehler>({ code: ergebnis }, 400);
    return c.body(null, 204);
  });

  geschuetzt.get("/zustimmungen", async (c) => {
    const { personId } = c.var;
    const liste = await alsPerson(db, personId, (tx) =>
      tx
        .select({
          art: einwilligung.art,
          textfassung: einwilligung.textfassung,
          wortlaut: einwilligung.wortlaut,
          zeitpunkt: einwilligung.zeitpunkt,
          widerrufenAm: einwilligung.widerrufenAm,
        })
        .from(einwilligung)
        .orderBy(einwilligung.zeitpunkt),
    );
    return c.json<Zustimmung[]>(
      liste.map((z) => ({ ...z, zeitpunkt: z.zeitpunkt.toISOString(), widerrufenAm: z.widerrufenAm?.toISOString() ?? null })),
    );
  });

  // Schritte 1 und 2 von "Neues Thema": Name, Zweck und Rahmen.
  geschuetzt.post("/themen", async (c) => {
    const { personId } = c.var;
    const { name, ordnerId, zweck, rahmen } = await eingabeLesen(c, themaAnlegenSchema);
    const neu = await mitOrdnerPruefung(() =>
      alsPerson(db, personId, async (tx) => {
        const [zeile] = await tx
          .insert(thema)
          .values({ personId, ordnerId, name, zweck, ...rahmen })
          .returning();
        if (!zeile) throw new Error("Thema nicht gespeichert");
        return themaAusZeile(zeile);
      }),
    );
    if (neu === ORDNER_FEHLT) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Thema>(neu, 201);
  });

  // Alle Themen der Person für die Seitenleiste. Row-Level Security lässt nur ihre eigenen durch.
  geschuetzt.get("/themen", async (c) => {
    const uebersicht = await alsPerson(db, c.var.personId, async (tx): Promise<ThemenUebersicht> => {
      const alleOrdner = await ordnerLesen(tx);
      const themen = await tx
        .select({ id: thema.id, name: thema.name, ordnerId: thema.ordnerId })
        .from(thema)
        .orderBy(asc(thema.angelegtAm), asc(thema.id));
      return { ordner: alleOrdner, themenOrdner: await themenOrdnerLesen(tx), themen };
    });
    return c.json<ThemenUebersicht>(uebersicht);
  });

  // Ticket 241: die Themenkarten der Übersicht. Row-Level Security lässt nur eigene Themen und Lernziele durch.
  geschuetzt.get("/themenkarten", async (c) => {
    const karten = await alsPerson(db, c.var.personId, async (tx): Promise<Themenkarte[]> => {
      const themen = await tx
        .select({ id: thema.id, name: thema.name, lernzeitFaktor: thema.lernzeitFaktor, eLearning: thema.eLearning })
        .from(thema)
        .orderBy(asc(thema.angelegtAm), asc(thema.id));
      const ziele = await tx.select({ themaId: lernziel.themaId, stand: lernziel.stand }).from(lernziel);
      return themen.map(({ eLearning, ...t }) => {
        const staende: Themenkarte["staende"] = {};
        for (const z of ziele) if (z.themaId === t.id) staende[z.stand] = (staende[z.stand] ?? 0) + 1;
        return { ...t, staende, ...(eLearning ? { kopie: true } : {}) };
      });
    });
    return c.json<Themenkarte[]>(karten);
  });

  // Verschiebt ein Thema in einen Ordner oder, mit `ordnerId` null, aus dem Ordner, und ändert Felder des Rahmens.
  // Ticket 236: auch Name und Zweck.
  geschuetzt.patch("/themen/:id", async (c) => {
    const id = idPflicht(c);
    const eingabe = await eingabeLesen(c, themaAendernSchema);
    // Drizzle lässt Felder mit undefined beim Ändern weg. So ändert sich nur, was die Anfrage nennt.
    const { name, zweck, ordnerId, rahmenAn, lernzeitFaktor, fachzeichen, rahmen } = eingabe;
    const aenderung = { name, zweck, ordnerId, rahmenAn, lernzeitFaktor, fachzeichen, ...rahmen };
    const geaendert = await mitOrdnerPruefung(() =>
      alsPerson(db, c.var.personId, async (tx) => {
        const [zeile] =
          Object.values(aenderung).every((wert) => wert === undefined)
            ? await tx.select().from(thema).where(eq(thema.id, id))
            : await tx.update(thema).set(aenderung).where(eq(thema.id, id)).returning();
        return zeile ? themaAusZeile(zeile) : null;
      }),
    );
    if (!geaendert || geaendert === ORDNER_FEHLT) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Thema>(geaendert);
  });

  // Ticket 190: legt das Thema mit dem Gewählten in den Papierkorb. Die Warnung mit Abbrechen zeigt die Oberfläche vorher.
  geschuetzt.delete("/themen/:id", async (c) => {
    const id = idAusPfad(c);
    const wahl = themaLoeschenWahlSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!wahl.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const gelegt = id !== null && (await alsPerson(db, c.var.personId, (tx) => themaInPapierkorbLegen(tx, id, wahl.data)));
    return gelegt ? c.body(null, 204) : c.json<Fehler>({ code: "nicht_gefunden" }, 404);
  });

  geschuetzt.get("/themen/:id/umfang", async (c) => {
    const id = idAusPfad(c);
    const umfang = id === null ? null : await alsPerson(db, c.var.personId, (tx) => themaUmfang(tx, id));
    return umfang ? c.json<ThemaUmfang>(umfang) : c.json<Fehler>({ code: "nicht_gefunden" }, 404);
  });

  geschuetzt.get("/themen/:id", async (c) => {
    const id = idPflicht(c);
    const gefunden = await alsPerson(db, c.var.personId, async (tx) => {
      const [zeile] = await tx.select().from(thema).where(eq(thema.id, id));
      return zeile ? themaAusZeile(zeile) : null;
    });
    if (!gefunden) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Thema>(gefunden);
  });

  geschuetzt.route("/", termineRouten(db, tagesuhr));
  geschuetzt.route("/", planungRouten({ db, guenstig, ...tagesuhr }));
  geschuetzt.route("/", kalenderExternRouten({ db, abrufen: kalenderAbruf, zeitzone, jetzt }));
  geschuetzt.route("/", tagebuchRouten({ db, zeitzone, jetzt }));
  geschuetzt.route("/", todosRouten(db, tagesuhr, guenstig));
  geschuetzt.route("/", dokumentRouten({ db, ...dokumente }));
  geschuetzt.route("/", probePdfRouten({ db, ablage: dokumente.ablage, bedeutung }));
  geschuetzt.route("/", webfundRouten({ db, ...dokumente }));
  geschuetzt.route("/", lernzielRouten({ db, gateway, guenstig, bedeutung }));
  geschuetzt.route("/", exaktVorschlagRouten({ db, guenstig }));
  geschuetzt.route("/", lernzielplanRouten(db));
  geschuetzt.route("/", pfadRouten(db));
  geschuetzt.route("/", karteikartenRouten({ db, gateway }));
  geschuetzt.route("/", lesezeichenRouten(db));
  geschuetzt.route("/", wiederholenRouten(db));
  geschuetzt.route("/", schachRouten(db));
  geschuetzt.route("/", vorlagenRouten(db));
  geschuetzt.route("/", anweisungenRouten(db));
  geschuetzt.route("/", fehlerRouten(db));
  geschuetzt.route("/", attrappenRouten(db));
  geschuetzt.route("/", vorbilderRouten(db));
  geschuetzt.route("/", freundeRouten({ db, zeitzone }));
  geschuetzt.route("/", challengeRouten({ db, zeitzone }));
  geschuetzt.route("/", eLearningRouten({ db, ablage: dokumente.ablage, warteschlange: dokumente.warteschlange }));
  geschuetzt.route("/", aktivitaetRouten(db));
  geschuetzt.route("/", profilRouten({ db, zeitzone, wochenkosten }));
  geschuetzt.route("/", markierungRouten(db));
  geschuetzt.route("/", notizRouten({ db, ablage: dokumente.ablage }));
  geschuetzt.route("/", linkRouten(db));
  geschuetzt.route("/", ordnerRouten({ db, ablage: dokumente.ablage }));
  geschuetzt.route("/", leisteRouten(db));
  geschuetzt.route("/", exportRouten({ db, ablage: dokumente.ablage, eigenerSchluessel, dienstschluessel }));
  geschuetzt.route("/", skizzenRouten(db));
  geschuetzt.route("/", handykanalRouten({ db, fotos: handyfotos, weg: handyweg }));
  geschuetzt.route("/", inhalteRouten(db, tagesuhr));
  geschuetzt.route("/", diagrammeRouten(db));
  geschuetzt.route("/", schaltplanRouten());
  geschuetzt.route("/", papierkorbRouten({ db, ablage: dokumente.ablage }));
  geschuetzt.route("/", sessionRouten({ db }));
  geschuetzt.route("/", planRouten({ db, gateway }));
  // Ticket 28: Die Mitschrift schreibt das günstige Modell, auf "In die Mitschrift" und nach einer Bewertung.
  const mitschreiber = mitschreiberErstellen({ db, guenstig });
  geschuetzt.route("/", schrittRouten({ db, gateway, entscheider, fundstellen, mitschreiber, vorschreiber, bedeutung }));
  geschuetzt.route("/", mitschriftRouten({ db, mitschreiber }));
  geschuetzt.route("/", abschlussRouten({ db, gateway }));
  geschuetzt.route("/", umschriftRouten({ umschreiber: umschreiberNachWahl({ db, deepgram: umschreiber, gateway, lokal: lokaleUmschrift }) }));
  geschuetzt.route("/", mikrofonRouten({ db, gateway, lokal: lokaleUmschrift }));
  if (websuche) geschuetzt.route("/", websucheRouten({ websuche, db }));
  geschuetzt.route("/", sucheRouten(db, bedeutung));
  geschuetzt.route("/", lernsucheRouten(db, jev, kostenlimit));
  geschuetzt.route("/", zwischenfrageRouten({ db, vorschreiber }));
  geschuetzt.route("/", meldungenRouten({ db, anEntwicklung }));
  if (modellwahl) {
    const ohneDienste: DiensteVonTurned = diensteVonTurned ?? diensteVonTurnedErstellen({ db, umgebung: {}, pruefen: () => Promise.reject(new Error("nicht eingerichtet")) });
    const ohneNachholen: EinbettenNachholen = { stand: () => Promise.resolve({ offen: 0, laeuft: false, eingebettet: 0 }), starten: () => undefined };
    geschuetzt.route("/", administratorRouten({ db, modellwahl, dienste: ohneDienste, einbetten: einbettenNachholen ?? ohneNachholen }));
    // Nach `administratorRouten`: Deren Prüfung der Rolle gilt für alle Wege unter /admin.
    geschuetzt.route(
      "/",
      kontenRouten({
        auth,
        abgemeldet: (personId) => { handyfotos.alleSchliessen(personId); },
        // Sonst scheiterte Turny bei dieser Person, bis sie einen anderen Zugang wählt (ADR 0012).
        rolleEntzogen: async (personId) => { await claudeCode?.loeschen(personId); },
        jetzt,
      }),
    );
  }
  if (eigenerSchluessel) geschuetzt.route("/", modellzugangRouten(eigenerSchluessel, modellwahl, claudeCode, chatgpt, lokal));
  if (dienstschluessel) geschuetzt.route("/", dienstschluesselRouten(dienstschluessel));
  if (dienstschluessel) geschuetzt.route("/", entscheidermodelleRouten());

  app.route("/api", geschuetzt);
  return app;
}
