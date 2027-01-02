import { wiederholenRouten } from "./wiederholen";
import { fehlerform, unerwarteterFehler } from "./fehlergrund";
import { fehlerRouten } from "./fehler";
import { zwischenfrageRouten } from "./zwischenfrage";
import { Hono } from "hono";
import { defineMiddleware } from "hono/handler";
import { asc, eq, isNull } from "drizzle-orm";
import type pg from "pg";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { einwilligung, lernziel, person, thema } from "./db/schema";
import type { Gateway, Wochenkosten } from "./gateway";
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
import type { Wlanweg } from "./wlan-weg";
import { mitSicherheitskopf } from "./sicherheitskopf";
import { themaAusZeile } from "./thema";
import {
  turnedZuruecksetzenSchema,
  ichAendernSchema,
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
import { kontoLoeschen, turnedZuruecksetzen } from "./konto";
import type { Betreiber, BetreiberAntwort } from "../shared/betreiber";
import { exportRouten } from "./datenexport";
import { linkRouten } from "./notiz-links";
import { dokumentRouten } from "./dokumente/routen";
import { probePdfRouten } from "./probe-pdfs";
import { bildsucheErstellen } from "./bildsuche";
import { evidenzErstellen, evidenzRouten } from "./evidenz";
import { webfundRouten } from "./webfunde";
import { seiteLesen, webAbrufen, type Fremdleser, type Seitenlesen, type Webabruf } from "./webseite";
import { karteikartenRouten } from "./karteikarten";
import { leisteRouten } from "./leiste";
import { lesezeichenRouten } from "./lesezeichen";
import { mitschreiberErstellen, mitschriftRouten } from "./mitschrift";
import { lernzielRouten } from "./lernziele";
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
import type { Bedeutung } from "./bedeutung";
import { entscheiderMitLehrmodell, type Entscheider } from "./entscheider";
import type { FundstellenEntscheider } from "./quellenpruefung";
import type { Warteschlange } from "./dokumente/warteschlange";
import type { ClaudeCodeZugang } from "./claude-code-zugang";
import { meldungenRouten } from "./meldungen";
import { entwicklungMelden } from "./entwicklung-melden";
import type { EigenerSchluessel } from "./eigener-schluessel";
import { chatgptRueckkehrRoute, modellzugangRouten } from "./modellzugang";
import type { ChatGptZugang } from "./chatgpt-zugang";
import type { LokalerZugang } from "./lokaler-zugang";
import { mikrofonRouten, umschreiberNachWahl } from "./mikrofon";
import type { LokaleUmschrift } from "./umschrift-lokal";
import { dienstschluesselRouten, type Dienstschluessel } from "./dienstschluessel";
import { umschriftRouten } from "./umschrift";
import { anweisungenRouten } from "./anweisungen-routen";
import { vorlagenLesen, vorlagenRouten } from "./vorlagen";
import { merkmalGilt } from "./zugang";
import { websucheRouten, type WebsucheDienst } from "./websuche";
import { deepgramErstellen, type Umschreiber } from "./deepgram";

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
    theme: p.theme,
    turnyBegeistert: p.turnyBegeistert,
    turnyErmutigend: p.turnyErmutigend,
    turnyEigenerText: p.turnyEigenerText,
    uebersichtAusgeblendet: uebersichtAusgeblendetLesen(p.uebersichtAusgeblendet),
    haeufigeQuellen: p.haeufigeQuellen,
    mistralOcr: p.mistralOcr,
    tagEndetUm: p.tagEndetUm.slice(0, 5),
    zeitfaktor: p.zeitfaktor,
    ressourcen: p.ressourcen,
    feiern: p.feiern,
    vorlagen: await vorlagenLesen(tx),
    begruessungGesehen: p.begruessungGesehen,
    kostenlimitDollar: p.kostenlimitDollar,
    umzugHinweis: p.umzug === "hinweis",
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
  personen,
  merkmal,
  konto,
  vertrauteUrspruenge,
  gateway,
  guenstig = gateway,
  dokumente,
  entscheider = entscheiderMitLehrmodell(gateway),
  eigenerSchluessel,
  claudeCode,
  chatgpt,
  lokal,
  dienstschluessel,
  umschreiber = deepgramErstellen({ schluessel: () => Promise.resolve(null) }),
  lokaleUmschrift = null,
  websuche,
  webabruf = webAbrufen,
  bildwahl = {},
  jina = () => Promise.resolve(null),
  fundstellen = entscheiderMitLehrmodell(gateway),
  bedeutung = null,
  vorschreiber = vorschreiberErstellen({ db, gateway, entscheider, fundstellen, bedeutung }),
  handyweg = () => Promise.resolve({ adresse: null, ueberCloudflare: false }),
  wlanweg = () => Promise.resolve(null),
  betreiber = null,
  zeitzone = "Europe/Zurich",
  wochenkosten,
  jetzt = () => new Date(),
  handyfotos = handyfotosErstellen(jetzt),
  kalenderAbruf = (link: string) => kalenderAbrufen(link),
  anEntwicklung = entwicklungMelden,
}: {
  db: Datenbank;
  /** Verbindungen als turned_auth, nur zum Löschen der Person (konto.ts). */
  personen: pg.Pool;
  /** Ticket 696: Nur Anfragen mit diesem Merkmal bekommen eine Antwort, siehe zugang.ts. */
  merkmal: string;
  /** Ticket 696: die Person der Anfrage, im Server immer die aus `kontoOeffnen`. null: keine, dann 401. */
  konto: (kopf: Headers) => Promise<string | null>;
  /** Adressen, unter denen die Oberfläche läuft. Eine Anfrage von einer anderen Webseite weist der Server ab. */
  vertrauteUrspruenge: string[];
  gateway: Gateway;
  guenstig?: Gateway;
  dokumente: DokumentDienste;
  /** Ordnet jede Eingabe im Gespräch einer Session ein. Ohne Angabe das Lehrmodell (Ticket 19). */
  entscheider?: Entscheider;
  /** Ticket 51: der eigene API-Schlüssel der Person. Ohne ihn gibt es /api/modellzugang nicht. */
  eigenerSchluessel?: EigenerSchluessel;
  /** Ticket 466: Claude Code als Modellzugang. Ohne gibt es ihn nicht. */
  claudeCode?: ClaudeCodeZugang;
  /** Ticket 584: "Sign in with ChatGPT" als Modellzugang. Ohne gibt es ihn nicht. */
  chatgpt?: ChatGptZugang;
  /** Ticket 634: ein Modellserver unter eigener Adresse. Ohne gibt es ihn nicht. */
  lokal?: LokalerZugang;
  /** Tickets 202 und 203: die eigenen Schlüssel der Person für Deepgram, Tavily, Mistral OCR und Cohere. Ohne sie gibt es /api/dienstschluessel nicht. */
  dienstschluessel?: Dienstschluessel;
  /** Ticket 203: Umschrift des Mikrofons über Deepgram. Ohne Angabe meldet das Mikrofon "Kein Schlüssel eingerichtet". */
  umschreiber?: Umschreiber;
  /** Ticket 662: Umschrift mit einem Modell auf diesem Rechner. null: Turned läuft nicht lokal. */
  lokaleUmschrift?: LokaleUmschrift | null;
  /** Ticket 291: Websuche über einen eigenen Suchdienst. Ohne Angabe gibt es /api/websuche nicht. */
  websuche?: WebsucheDienst;
  /** Ticket 708: ruft eine Seite aus dem Web ab. Tests setzen eine Attrappe ein. */
  webabruf?: Webabruf;
  /** Ticket 769: der Abruf für die Bildsuche. Tests setzen eine Attrappe ein. */
  bildwahl?: Pick<Parameters<typeof bildsucheErstellen>[0], "abrufen">;
  /** Ticket 724: Jina Reader mit dem Schlüssel der Person. null: Sie hat keinen, dann geht keine Adresse an Jina. */
  jina?: (personId: string) => Promise<Fremdleser | null>;
  /**
   * Entscheidet bei unklarem Treffer der Quellenprüfung (Ticket 21). Ohne Angabe das Lehrmodell (Ticket 123). null: Dort
   * entscheidet die Regel des Codes, ohne Modell.
   */
  fundstellen?: FundstellenEntscheider | null;
  /** Ticket 86: schreibt Abfragen als Zwischenfrage voraus. null: niemand, die Zwischenfrage bietet dann keine an. */
  vorschreiber?: Vorschreiber | null;
  /** Embeddings und Reranker von Cohere für die Suche nach Bedeutung (Ticket 30). Ohne sucht die Suche nur nach Wortlaut. */
  bedeutung?: Bedeutung | null;
  /** Ticket 508: die offenen QR-Codes, geteilt mit der App hinter dem Tunnel. */
  handyfotos?: Handyfotos;
  /** Ticket 505: wie das Handy den Server erreicht, für den QR-Code von "Foto vom Handy". */
  handyweg?: Handyweg;
  /** Ticket 761: Weg über das WLAN, bis der Tunnel bereit ist. Nur in der Desktop-App. */
  wlanweg?: Wlanweg;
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
  // Ticket 724: Den Schlüssel für Jina liest der Server erst, wenn Turned eine Seite weder selbst noch im Fenster lesen kann.
  const lesen: Seitenlesen = (personId, adresse) =>
    seiteLesen(adresse, webabruf, undefined, async (url) => {
      const leser = await jina(personId);
      return leser ? leser(url) : null;
    });
  const urspruenge = new Set(vertrauteUrspruenge);
  app.use("*", mitSicherheitskopf);
  // Ticket 333: Jeder Fehler kommt in einer Form zur Oberfläche, mit Herkunft, Wortlaut und ID.
  app.use("/api/*", fehlerform);
  app.onError(unerwarteterFehler);

  // Ticket 505: Fotos vom Handy. Der Weg steht vor der Prüfung des Zugangs, denn das Handy ist nicht das Fenster der App. Es
  // zählt nur das Token im Kopf der Anfrage.
  app.route("/", handyfotoRouten(handyfotos));

  // Ticket 584: der Rücksprung von OpenAI. Er kommt aus dem Browser der Person, also ohne Merkmal. Es zählt nur der
  // einmalige `state` in der Adresse.
  if (chatgpt) app.route("/", chatgptRueckkehrRoute(chatgpt));

  app.use("/api/*", mitGroessengrenze);

  // Ticket 696: Alle übrigen Wege unter /api gehören dem Fenster der App. Eine fremde Webseite verrät sich durch den Kopf
  // Origin, ein anderes Programm durch das fehlende Merkmal. Browser schicken Origin bei jeder schreibenden Anfrage mit,
  // darum gilt sie ohne ihn als fremd. Beim Lesen auf der eigenen Seite schicken sie keinen.
  const nurDasFenster = defineMiddleware<Angemeldet>(async (c, next) => {
    const herkunft = c.req.header("origin");
    const liest = c.req.method === "GET" || c.req.method === "HEAD";
    if (herkunft === undefined ? !liest : !urspruenge.has(herkunft)) return c.json<Fehler>({ code: "fremde_herkunft" }, 403);
    const personId = merkmalGilt(merkmal, c.req.raw.headers) ? await konto(c.req.raw.headers) : null;
    if (personId === null) return c.json<Fehler>({ code: "kein_zugang" }, 401);
    c.set("personId", personId);
    await next();
  });

  // Ticket 505: die Seite, die der QR-Code öffnet. Das Token steht hinter dem # der Adresse und kommt so nie zum Server.
  app.get("/foto", async (c, next) => {
    await next();
    c.header("referrer-policy", "no-referrer");
  });

  const geschuetzt = new Hono<Angemeldet>().use(nurDasFenster);

  // Ticket 650: Karten, Lernziele und Plan laufen weiter, wenn das Fenster zugeht. Vor den Routen, sonst greift es nicht.
  const lange = vorgaenge();
  for (const weg of LANGE_WEGE) geschuetzt.use(weg, lange.imHintergrund);
  geschuetzt.route("/", lange.routen);

  geschuetzt.get("/betreiber", (c) => c.json<BetreiberAntwort>({ betreiber }));

  geschuetzt.get("/ich", async (c) => {
    const ich = await alsPerson(db, c.var.personId, (tx) => ichLesen(tx, c.var.personId));
    if (!ich) return c.json<Fehler>({ code: "kein_zugang" }, 401);
    return c.json<Ich>(ich);
  });

  // Einstellungen der Person ändern, etwa "Dein Hintergrund", das Lernzeitziel (Ticket 38) und das Fenster "Einstellungen" (Ticket 40).
  geschuetzt.patch("/ich", async (c) => {
    const { personId } = c.var;
    const eingabe = await eingabeLesen(c, ichAendernSchema);
    const ich = await alsPerson(db, personId, async (tx) => {
      const { lernzeitziel, umzugHinweis, ...rest } = eingabe;
      await tx
        .update(person)
        .set({
          ...rest,
          ...(umzugHinweis === false ? { umzug: null } : {}),
          ...(lernzeitziel ? { lernzeitzielArt: lernzeitziel.art, lernzeitzielMinuten: lernzeitziel.minuten } : {}),
          updatedAt: new Date(),
        })
        .where(eq(person.id, personId));
      return ichLesen(tx, personId);
    });
    if (!ich) return c.json<Fehler>({ code: "kein_zugang" }, 401);
    return c.json<Ich>(ich);
  });

  // "Alles löschen" in den Einstellungen (Ticket 40). Die Warnung mit Abbrechen zeigt die Oberfläche vorher.
  geschuetzt.delete("/konto", async (c) => {
    const { personId } = c.var;
    const chatgptWiderrufen = await chatgpt?.widerrufVorbereiten(personId);
    await kontoLoeschen(personen, dokumente, personId);
    // Die Person wartet nicht darauf, dass OpenAI den Widerruf bestätigt.
    void chatgptWiderrufen?.();
    handyfotos.alleSchliessen(personId);
    return c.body(null, 204);
  });

  // "Turned zurücksetzen" in den Einstellungen (Ticket 623), mit demselben Ablauf.
  geschuetzt.post("/konto/zuruecksetzen", async (c) => {
    const { personId } = c.var;
    const eingabe = await eingabeLesen(c, turnedZuruecksetzenSchema);
    const chatgptWiderrufen = eingabe.einstellungen ? await chatgpt?.widerrufVorbereiten(personId) : undefined;
    await turnedZuruecksetzen({ ...dokumente, db }, personId, eingabe);
    void chatgptWiderrufen?.();
    handyfotos.alleSchliessen(personId);
    return c.body(null, 204);
  });

  // Beim ersten Start und bei einer neuen Textfassung. Die Sprache, in der die Person zustimmt, gilt danach für Turned.
  geschuetzt.post("/zustimmungen", async (c) => {
    const { personId } = c.var;
    const { arten, sprache } = await eingabeLesen(c, zustimmungNachholenSchema);

    const ergebnis = await alsPerson(db, personId, async (tx): Promise<"erledigt" | Fehler["code"]> => {
      await personSperren(tx, personId);
      const offen = await offeneLesen(tx);
      if (offen.length === 0) return "bereits_erledigt";
      if (!offen.every((art) => arten.includes(art))) return "ungueltige_eingabe";
      await zustimmungenSpeichern(tx, personId, offen, sprache);
      await tx.update(person).set({ sprache, updatedAt: new Date() }).where(eq(person.id, personId));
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
  geschuetzt.route("/", webfundRouten({ db, ...dokumente, lesen }));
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
  geschuetzt.route("/", handykanalRouten({ db, fotos: handyfotos, weg: handyweg, wlan: wlanweg }));
  geschuetzt.route("/", inhalteRouten(db, tagesuhr));
  geschuetzt.route("/", diagrammeRouten(db));
  geschuetzt.route("/", schaltplanRouten());
  geschuetzt.route("/", papierkorbRouten({ db, ablage: dokumente.ablage }));
  geschuetzt.route("/", sessionRouten({ db }));
  geschuetzt.route("/", planRouten({ db, gateway }));
  // Ticket 28: Die Mitschrift schreibt das günstige Modell, auf "In die Mitschrift" und nach einer Bewertung.
  const mitschreiber = mitschreiberErstellen({ db, guenstig });
  geschuetzt.route("/", schrittRouten({ db, gateway, bildsuche: bildsucheErstellen({ gateway, websuche: websuche ?? null, ...bildwahl }), entscheider, fundstellen, mitschreiber, vorschreiber, bedeutung }));
  geschuetzt.route("/", mitschriftRouten({ db, mitschreiber }));
  geschuetzt.route("/", abschlussRouten({ db, gateway }));
  geschuetzt.route("/", umschriftRouten({ umschreiber: umschreiberNachWahl({ db, deepgram: umschreiber, gateway, lokal: lokaleUmschrift }) }));
  geschuetzt.route("/", mikrofonRouten({ db, gateway, lokal: lokaleUmschrift }));
  if (websuche) {
    geschuetzt.route("/", websucheRouten({ websuche }));
    geschuetzt.route("/", evidenzRouten({ evidenz: evidenzErstellen({ gateway, websuche, lesen }), db }));
  }
  geschuetzt.route("/", sucheRouten(db, bedeutung));
  geschuetzt.route("/", lernsucheRouten({ db, gateway: guenstig, bedeutung }));
  geschuetzt.route("/", zwischenfrageRouten({ db, vorschreiber }));
  geschuetzt.route("/", meldungenRouten({ anEntwicklung }));
  if (eigenerSchluessel) geschuetzt.route("/", modellzugangRouten(eigenerSchluessel, claudeCode, chatgpt, lokal));
  if (dienstschluessel) geschuetzt.route("/", dienstschluesselRouten(dienstschluessel));

  app.route("/api", geschuetzt);
  return app;
}
