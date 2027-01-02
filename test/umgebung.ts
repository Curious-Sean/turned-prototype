import type { LokaleUmschrift } from "../src/server/umschrift-lokal";
import type { Handyfotos, Handyweg } from "../src/server/handyfoto";
import type { Wlanweg } from "../src/server/wlan-weg";
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import pg from "pg";
import { z } from "zod";
import { inject } from "vitest";
import { wiedergabe, type Aufnahme, type Wiedergabe } from "../scripts/aufnahme";
import { asc, eq } from "drizzle-orm";
import { alsPerson, datenbankVerbinden, type Datenbank } from "../src/server/db/client";
import { ueberspringen } from "../src/server/db/schema";
import { schluesselPruefen } from "../src/server/schluesselpruefung";
import { verbindungenAbleiten, type Verbindungen } from "../src/server/db/rollen";
import { poolOeffnen } from "../src/server/db/pool";
import { MERKMAL_KOPF } from "../src/server/zugang";
import { appErstellen } from "../src/server/app";
import type { Bildabruf } from "../src/server/bildsuche";
import { KalenderAbrufFehler } from "../src/server/kalender-abruf";
import { ablageImOrdner, type Ablage } from "../src/server/dokumente/ablage";
import { einleserErstellen, textseitenNachholen } from "../src/server/dokumente/einleser";
import { warteschlangeSofort, type EinleseAuftrag } from "../src/server/dokumente/warteschlange";
import {
  gatewayMitWahl,
  kostenlimitAusDatenbank,
  verbrauchInDatenbank,
  type Gateway,
  type Modellkatalog,
  type Preis,
} from "../src/server/gateway";
import type { Anbieter, MeldungEntwicklung } from "../src/shared/schemas";
import { kontoAnlegen } from "../src/server/konto";
import { entscheiderFest, entscheiderMitLehrmodell, type Entscheider, type Einordnung } from "../src/server/entscheider";
import type { FundstellenEntscheider } from "../src/server/quellenpruefung";
import { katalogAus, kopieLesen } from "../src/server/gateway/katalog";
import { mistralEingeschaltet, mistralLeserErstellen } from "../src/server/dokumente/mistral-ocr";
import { chatgptZugangErstellen, lokalerRuecksprung } from "../src/server/chatgpt-zugang";
import { lokalerZugangErstellen } from "../src/server/lokaler-zugang";
import type { ClaudeCodeDesktop } from "../src/server/claude-code-desktop";
import { claudeCodeZugangErstellen } from "../src/server/claude-code-zugang";
import type { GefundeneCli } from "../src/server/gateway/claude-code-cli";
import { eigenerSchluesselErstellen, pruefaufrufUeberApi, zugangNachModus, type EigenerSchluessel } from "../src/server/eigener-schluessel";
import { vorschreiberErstellen, type Vorschreiber } from "../src/server/schritt";
import { dienstschluesselErstellen, type Dienstschluessel } from "../src/server/dienstschluessel";
import { deepgramErstellen } from "../src/server/deepgram";
import type { Webabruf } from "../src/server/webseite";
import { jinaLeser } from "../src/server/jina";
import { websucheErstellen } from "../src/server/websuche";
import { gespraechSchema, lernzielListeSchema, sessionSchema, themaSchema, turnyEreignisSchema, type Dienst, type TurnyEreignis } from "../src/shared/schemas";
import { sseLesen } from "../src/shared/sse";
import { testordnerAnlegen } from "../scripts/testablage";
import { cohereErstellen, type Bedeutung } from "../src/server/bedeutung";
import type { CohereAttrappe } from "./cohere-attrappe";

export const URSPRUNG = "http://localhost:3000";

/** Das Merkmal, an dem der Server in Tests das Fenster der App erkennt (Ticket 696). */
export const MERKMAL = "test-merkmal-mindestens-32-zeichen-lang";

export interface Umgebung {
  db: Datenbank;
  /** Verbindungen als turned_auth, für `kontoAnlegen`. */
  personen: pg.Pool;
  gateway: Gateway;
  app: ReturnType<typeof appErstellen>;
  /** Ticket 51: eigene Schlüssel der Personen. Der Prüfaufruf beim Speichern spielt wie Turny die nächste Aufnahme ab. */
  eigenerSchluessel: EigenerSchluessel;
  /**
   * Ticket 203: eigene Schlüssel der Personen für die Dienste. Der Prüfaufruf geht an die Attrappe des Dienstes in der Wahl.
   */
  dienstschluessel: Dienstschluessel;
  /** Die API des Anbieters in dieser Umgebung: spielt Aufnahmen ab und hält jede Anfrage fest. */
  api: Wiedergabe;
  /** Was das Gateway ins Server-Log schreibt, in der Reihenfolge des Schreibens. */
  meldungen: string[];
  /** Ablage der hochgeladenen Dateien, in einem eigenen Ordner pro Umgebung. */
  ablage: Ablage;
  /** Jeder Auftrag an den Worker, in der Reihenfolge des Einreihens. Der Worker liest sofort ein, ohne pg-boss. */
  auftraege: EinleseAuftrag[];
  /**
   * Jeder Aufruf, die Aufträge einer Person zu entfernen (Ticket 166), mit der Zahl der Aufträge, die bis dahin
   * eingereiht waren. Die sofortige Warteschlange hält keine fest, es gibt nichts zu entfernen.
   */
  entfernt: { personId: string; nachAuftraegen: number }[];
  /** Ticket 86: schreibt Abfragen als Zwischenfrage voraus. null ohne `vorschreiben` in der Wahl. */
  vorschreiber: Vorschreiber | null;
  /** Wochenlimit, das `personAnmelden` jeder Person gibt, siehe `LimitWahl`. */
  wochenlimit: number | undefined;
  /**
   * Schickt eine Anfrage an den Webserver, wie es das Fenster der App täte. `FormData` geht als multipart/form-data.
   * `cookie` wählt die Person: Im Server gibt es nur eine, Tests zur Trennung der Daten brauchen mehrere. `merkmal` null
   * lässt das Merkmal der App weg.
   */
  anfrage: (
    pfad: string,
    optionen?: { methode?: string; body?: unknown; cookie?: string; ursprung?: string | null; merkmal?: string | null; signal?: AbortSignal },
  ) => Promise<Response>;
  /** Adresse der Datenbank dieser Umgebung für den Superuser, wie `DATABASE_URL` im Server. */
  verwaltungUrl: string;
  /** Embeddings und Reranker dieser Umgebung, null ohne Cohere-Attrappe. */
  bedeutung: Bedeutung | null;
  /** Führt SQL als Superuser in der Datenbank dieser Umgebung aus. Nur zum Vorbereiten von Fehlerfällen. */
  alsVerwaltung: (sql: string) => Promise<void>;
  /**
   * Schliesst Webserver und Verbindungen und startet beide neu auf derselben Datenbank,
   * wie nach einem Neustart des Servers, mit den Schritten beim Start. Die neue Umgebung spielt `aufnahmen` ab.
   */
  neustarten: (aufnahmen?: (string | Aufnahme)[]) => Promise<Umgebung>;
  /** Schliesst Webserver und Verbindungen und löscht die Datenbank. /tmp ist klein, jede Kopie belegt rund 8 MB. */
  schliessen: () => Promise<void>;
}

/** Führt SQL als Superuser aus. */
export async function sqlAusfuehren(url: string, sql: string): Promise<void> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    await c.query(sql);
  } finally {
    await c.end();
  }
}

/** Löscht eine Datenbank aus `datenbankAusVorlage`. */
export async function datenbankLoeschen(adminUrl: string): Promise<void> {
  const name = new URL(adminUrl).pathname.slice(1);
  await sqlAusfuehren(inject("postgresUrl"), `DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
}

/** Eine frische Datenbank, kopiert aus der migrierten Vorlage, mit den Adressen für Superuser und die beiden Rollen. */
export async function datenbankAusVorlage(): Promise<{ adminUrl: string; verbindungen: Verbindungen }> {
  const basisUrl = inject("postgresUrl");
  const name = `t_${randomUUID().replaceAll("-", "")}`;
  await sqlAusfuehren(basisUrl, `CREATE DATABASE ${name} TEMPLATE turned_vorlage`);
  const adminUrl = basisUrl.replace(/\/postgres$/, `/${name}`);
  return { adminUrl, verbindungen: verbindungenAbleiten(adminUrl, inject("geheimnis")) };
}

/** Welcher Anbieter in der Umgebung antwortet. Standard ist Anthropic mit claude-opus-5-5. */
export interface ModellWahl {
  anbieter: Anbieter;
  modell: string;
}

/** Der Auszug aus models.dev im Testordner (Ticket 56). */
export const TESTKATALOG = katalogAus(kopieLesen(new URL("katalog/models-dev.json", import.meta.url)));

const ANTHROPIC: ModellWahl = { anbieter: "anthropic", modell: "claude-opus-5-5" };

/**
 * Preis in jeder Umgebung, gleich welcher Anbieter antwortet: der von Claude Opus 5.5 laut
 * platform.claude.com/docs/en/about-claude/pricing, abgerufen am 09.12.2026. Fest im Test, damit ein
 * neuer Modellkatalog die Rechnungen der Tests nicht verschiebt.
 */
export const TESTPREIS: Preis = { eingabe: 4, ausgabe: 20, cacheGelesen: 0.2, cacheGeschrieben: 5, stufen: [] };

/** Kostenlimit und Uhr der Umgebung. */
export interface LimitWahl {
  /** Hülle um die Ablage, etwa um einen Ablauf beim Speichern zu erzwingen. Ohne Angabe die Ablage im Testordner. */
  ablage?: (ablage: Ablage) => Ablage;
  /** Wochenlimit in Dollar für jede Person aus `personAnmelden`. Ohne Angabe keines. Mit 0 ist es sofort erreicht. */
  wochenlimit?: number;
  /** Die Uhr des Gateways. Ohne Angabe die echte Zeit. */
  jetzt?: () => Date;
  /** Ticket 508: die offenen QR-Codes und der Weg des Handys zum Server. */
  handyfotos?: Handyfotos;
  handyweg?: Handyweg;
  wlanweg?: Wlanweg;
  /** Ticket 393: Attrappe für den Abruf eines iCal-Links. Ohne Angabe ist kein Link erreichbar. */
  kalenderAbruf?: (link: string) => Promise<string>;
  /** Ticket 663: Attrappe für Meldungen an die Entwicklung. Ohne Angabe ist turned.ch nicht erreichbar. */
  anEntwicklung?: (m: MeldungEntwicklung) => Promise<boolean>;
  /**
   * Woher das Gateway Preise und Fähigkeiten nimmt. Ohne Angabe nennt es für jedes Modell `TESTPREIS`
   * und weder strukturierte Ausgabe noch Werkzeuge, Ton wie im Testkatalog, als Grenzen die von Claude Opus 5.5 laut Katalog.
   */
  katalog?: Partial<Pick<Modellkatalog, "preis" | "strukturiert" | "werkzeuge" | "grenzen" | "ton" | "bilder">>;
  /**
   * Der Entscheider der Umgebung. Ohne Angabe ordnet er jede Eingabe als begründete Antwort ein und ruft kein Modell,
   * so brauchen Tests ohne Bezug zum Entscheider keine Aufnahme für ihn. "lehrmodell": das Lehrmodell über das Gateway,
   * wie im Server. Seine Antwort kommt dann aus der nächsten Aufnahme.
   */
  entscheider?: Einordnung | "lehrmodell" | ((gateway: Gateway, db: Datenbank) => Entscheider);
  /**
   * Wer bei unklarem Treffer der Quellenprüfung entscheidet (Ticket 123). Ohne Angabe die Regel des Codes, ohne Modell.
   * "ohne_angabe": `appErstellen` bekommt keine Angabe und schliesst wie im Server das Lehrmodell an. Seine Antwort
   * kommt dann aus der nächsten Aufnahme.
   */
  fundstellen?: FundstellenEntscheider | null | "ohne_angabe";
  /**
   * Ticket 86: Turny schreibt nach jedem Turn die nächste fällige Abfrage als Zwischenfrage voraus, im Hintergrund, wie im
   * Server. Seine Antwort kommt dann aus der nächsten Aufnahme. Ohne Angabe schreibt niemand voraus, so brauchen Tests
   * ohne Bezug dazu keine Aufnahme dafür.
   */
  vorschreiben?: boolean;
  /**
   * Attrappe der API von Cohere für Embeddings und Reranker (Ticket 30). Ohne Angabe ist Cohere nicht eingerichtet,
   * wie ohne Schlüssel: Die Suche sucht nur nach Wortlaut.
   */
  cohere?: CohereAttrappe;
  /** Ticket 51: wie ohne SCHLUESSEL_GEHEIMNIS in `.env`. Ohne Angabe ist das Geheimnis gesetzt. */
  ohneSchluesselGeheimnis?: boolean;
  /** Ticket 466: nachgestellte Claude Code CLI. Ohne Angabe ist keine installiert. */
  claudeCode?: () => Promise<GefundeneCli>;
  /** Ticket 618: wie in der Desktop-App. */
  claudeCodeDesktop?: ClaudeCodeDesktop | null;
  /** Ticket 693: falsch heisst, Turned läuft nicht lokal. */
  claudeCodeNutzbar?: boolean;
  /** Ticket 584: nachgestellter Server von OpenAI, dazu BASE_URL und die Uhr. Ohne Angabe scheitert jeder Aufruf dorthin. */
  chatgpt?: { fetch: typeof globalThis.fetch; baseUrl?: string; jetzt?: () => number };
  /** Ticket 634: nachgestellter Modellserver. `nutzbar` falsch: Turned läuft nicht lokal. */
  lokal?: { fetch: typeof globalThis.fetch; nutzbar?: boolean };
  /** Ticket 662: Umschrift auf diesem Computer. Ohne Angabe läuft Turned nicht lokal. */
  lokaleUmschrift?: LokaleUmschrift;
  /**
   * Ticket 203: Attrappe der API von Deepgram für die Umschrift des Mikrofons, mit dem Schlüssel "dg-test"
   * oder dem gespeicherten der Person, und für den Prüfaufruf eines Deepgram-Schlüssels. Ohne Angabe scheitert jeder Aufruf.
   */
  deepgram?: typeof globalThis.fetch;
  /**
   * Ticket 291: Attrappe der API von Tavily für die Websuche, mit dem Schlüssel "tvly-test" oder dem
   * gespeicherten der Person, und für den Prüfaufruf eines Schlüssels. Ohne Angabe scheitert jeder Aufruf.
   */
  tavily?: typeof globalThis.fetch;
  /**
   * Ticket 724: Attrappe von Jina Reader, mit dem Schlüssel "jina-test" oder dem gespeicherten der Person, und für den
   * Prüfaufruf eines Schlüssels. Ohne Angabe scheitert jeder Aufruf.
   */
  jina?: typeof globalThis.fetch;
  /** Ticket 708: nachgestelltes Web für den Abruf ganzer Seiten. Ohne Angabe lehnt jede Seite den Abruf ab. */
  webabruf?: Webabruf;
  /** Ticket 769: nachgestellte Dienste der Bildsuche. Ohne Angabe ist keiner erreichbar. */
  bildabruf?: Bildabruf;
  /**
   * Ticket 344: Attrappe der API von Mistral OCR, mit dem Schlüssel der Person, und für den Prüfaufruf eines
   * Schlüssels. Ohne Angabe scheitert jeder Aufruf.
   */
  mistral?: typeof globalThis.fetch;
  /** Ticket 696: Es gelten nur Schlüssel, die die Person gespeichert hat. Ohne Angabe hat jede schon welche. */
  ohneSchluessel?: boolean;
}

/** BETTER_AUTH_SECRET jeder Umgebung. Es verschlüsselt die Verbindungen mit ChatGPT und einer eigenen Adresse. */
export const AUTH_GEHEIMNIS = "test-geheimnis-mindestens-32-zeichen-lang";

/** SCHLUESSEL_GEHEIMNIS jeder Umgebung (Ticket 51). */
export const SCHLUESSEL_GEHEIMNIS = "test-geheimnis-fuer-eigene-schluessel-32-zeichen";

/** Einordnung des Entscheiders in Tests ohne eigene Angabe. */
export const ANTWORT_MIT_BEGRUENDUNG: Einordnung = {
  weiterleitung: "antwort",
  eigenerVersuch: true,
  diagrammArt: null,
  lernhandlung: "proaktiv",
  art: "antwort_mit_begruendung",
  konfidenz: null,
};

function entscheiderWaehlen(wahl: LimitWahl["entscheider"], gateway: Gateway, db: Datenbank): Entscheider {
  if (wahl === "lehrmodell") return entscheiderMitLehrmodell(gateway);
  if (typeof wahl === "function") return wahl(gateway, db);
  return entscheiderFest(wahl ?? ANTWORT_MIT_BEGRUENDUNG);
}

/**
 * Eine frische Datenbank und ein Webserver darauf.
 * Statt der echten API des Anbieters antworten die Aufnahmen aus `test/aufnahmen/`, in dieser Reihenfolge.
 */
export async function umgebungErstellen(
  aufnahmen: (string | Aufnahme)[] = [],
  wahl: ModellWahl = ANTHROPIC,
  limit: LimitWahl = {},
): Promise<Umgebung> {
  const { adminUrl, verbindungen } = await datenbankAusVorlage();
  const ablageOrdner = testordnerAnlegen("turned-test-ablage-");
  return umgebungAuf(adminUrl, verbindungen, ablageOrdner, aufnahmen, wahl, limit);
}

function umgebungAuf(
  adminUrl: string,
  verbindungen: Verbindungen,
  ablageOrdner: string,
  aufnahmen: (string | Aufnahme)[],
  wahl: ModellWahl,
  limit: LimitWahl,
): Umgebung {
  const db = datenbankVerbinden(verbindungen.app);
  const personen = poolOeffnen(verbindungen.auth);
  const api = wiedergabe(aufnahmen);
  const meldungen: string[] = [];
  const kostenlimit = kostenlimitAusDatenbank(db, { zeitzone: "Europe/Zurich" });
  const eigenerSchluessel = eigenerSchluesselErstellen({
    db,
    geheimnis: limit.ohneSchluesselGeheimnis ? undefined : SCHLUESSEL_GEHEIMNIS,
    katalog: TESTKATALOG,
    pruefaufruf: pruefaufrufUeberApi(api.fetch),
  });
  const deepgramFetch = limit.deepgram ?? (() => Promise.reject(new Error("Keine Attrappe für Deepgram in dieser Umgebung")));
  const tavilyFetch = limit.tavily ?? (() => Promise.reject(new Error("Keine Attrappe für Tavily in dieser Umgebung")));
  const mistralFetch = limit.mistral ?? (() => Promise.reject(new Error("Keine Attrappe für Mistral in dieser Umgebung")));
  const cohereFetch = limit.cohere?.fetch ?? (() => Promise.reject(new Error("Keine Attrappe für Cohere in dieser Umgebung")));
  const jinaFetch = limit.jina ?? (() => Promise.reject(new Error("Keine Attrappe für Jina in dieser Umgebung")));
  const netz: Record<Dienst, typeof fetch> = { deepgram: deepgramFetch, tavily: tavilyFetch, mistral: mistralFetch, cohere: cohereFetch, jina: jinaFetch };
  const pruefen = (dienst: Dienst, schluessel: string) => schluesselPruefen(dienst, schluessel, netz[dienst]);
  const dienstschluessel = dienstschluesselErstellen({
    db,
    geheimnis: limit.ohneSchluesselGeheimnis ? undefined : SCHLUESSEL_GEHEIMNIS,
    pruefaufruf: pruefen,
  });
  // Die meisten Tests handeln nicht von Schlüsseln: Hat die Person keinen gespeichert, gilt einer aus dem Test.
  const ersatz: Partial<Record<Dienst, string>> = limit.ohneSchluessel ? {} : { deepgram: "dg-test", ...(limit.cohere ? { cohere: "co-test" } : {}), ...(limit.tavily ? { tavily: "tvly-test" } : {}), ...(limit.jina ? { jina: "jina-test" } : {}) };
  const dienstSchluesselVon = async (personId: string, dienst: Dienst) => (await dienstschluessel.schluessel(personId, dienst)) ?? ersatz[dienst] ?? null;
  const modellSchluesselVon: Pick<EigenerSchluessel, "zugang"> = {
    zugang: async (personId, art) => (await eigenerSchluessel.zugang(personId, art)) ?? (limit.ohneSchluessel ? null : { ...wahl, schluessel: "nur-fuer-tests" }),
  };
  // Ticket 466: ohne `claudeCode` gibt es keine CLI, auch wenn auf diesem Rechner eine installiert ist.
  const claudeCode = claudeCodeZugangErstellen({
    db,
    nutzbar: limit.claudeCodeNutzbar ?? true,
    desktop: limit.claudeCodeDesktop ?? null,
    suchen: limit.claudeCode ?? limit.claudeCodeDesktop?.suchen ?? (() => Promise.resolve({ stand: { stand: "fehlt", version: null, mindestens: "2.1.259", desktop: null }, programm: null })),
  });
  const chatgpt = chatgptZugangErstellen({
    db,
    geheimnis: AUTH_GEHEIMNIS,
    ruecksprung: lokalerRuecksprung(limit.chatgpt?.baseUrl ?? URSPRUNG, []),
    fetch: limit.chatgpt?.fetch ?? (() => Promise.reject(new Error("Tests rufen OpenAI nicht auf"))),
    ...(limit.chatgpt?.jetzt ? { jetzt: limit.chatgpt.jetzt } : {}),
    pausen: [1, 1],
  });
  const lokal = lokalerZugangErstellen({
    db,
    geheimnis: AUTH_GEHEIMNIS,
    nutzbar: limit.lokal?.nutzbar ?? true,
    fetch: limit.lokal?.fetch ?? (() => Promise.reject(new Error("Tests rufen keinen Modellserver auf"))),
  });
  const gateway = gatewayMitWahl({
    zugang: zugangNachModus(modellSchluesselVon, "gut", { claudeCode, chatgpt, lokal }),
    fetch: api.fetch,
    katalog: {
      preis: () => TESTPREIS,
      strukturiert: () => false,
      werkzeuge: () => false,
      grenzen: () => ({ ausgabe: 128_000, kontext: 1_000_000 }),
      ton: TESTKATALOG.ton,
      bilder: TESTKATALOG.bilder,
      ...limit.katalog,
    },
    protokoll: verbrauchInDatenbank(db),
    kostenlimit,
    ...(limit.jetzt ? { jetzt: limit.jetzt } : {}),
    melden: (text) => {
      meldungen.push(text);
    },
  });
  const umschreiber = deepgramErstellen({
    schluessel: (personId) => dienstSchluesselVon(personId, "deepgram"),
    fetch: deepgramFetch,
    protokoll: verbrauchInDatenbank(db),
    kostenlimit,
    ...(limit.jetzt ? { jetzt: limit.jetzt } : {}),
  });
  const websuche = websucheErstellen({
    guenstig: gateway,
    schluessel: dienstSchluesselVon,
    fetch: tavilyFetch,
    protokoll: verbrauchInDatenbank(db),
    kostenlimit,
    ...(limit.jetzt ? { jetzt: limit.jetzt } : {}),
  });
  const ablage = (limit.ablage ?? ((a: Ablage) => a))(ablageImOrdner(ablageOrdner));
  const auftraege: EinleseAuftrag[] = [];
  const bedeutung = limit.cohere
    ? cohereErstellen({
        schluessel: (personId) => dienstSchluesselVon(personId, "cohere"),
        fetch: limit.cohere.fetch,
        protokoll: verbrauchInDatenbank(db),
        kostenlimit,
        ...(limit.jetzt ? { jetzt: limit.jetzt } : {}),
      })
    : null;
  const einleser = einleserErstellen({
    db,
    ablage,
    guenstig: gateway,
    bedeutung,
    mistral: mistralLeserErstellen({
      eingeschaltet: mistralEingeschaltet(db),
      eigenerSchluessel: (personId) => dienstschluessel.schluessel(personId, "mistral"),
      fetch: mistralFetch,
      protokoll: verbrauchInDatenbank(db),
      ...(limit.jetzt ? { jetzt: limit.jetzt } : {}),
    }),
  });
  const entfernt: { personId: string; nachAuftraegen: number }[] = [];
  const warteschlange = {
    ...warteschlangeSofort({
      text: (auftrag) => {
        auftraege.push(auftrag);
        return einleser.text(auftrag);
      },
      bilder: einleser.bilder,
    }),
    personEntfernen: (personId: string) => {
      entfernt.push({ personId, nachAuftraegen: auftraege.length });
      return Promise.resolve();
    },
  };
  const vorschreiber = limit.vorschreiben ? vorschreiberErstellen({ db, gateway, entscheider: entscheiderWaehlen(limit.entscheider, gateway, db), bedeutung }) : null;
  const app = appErstellen({
    vorschreiber,
    db,
    personen: personen.pool,
    merkmal: MERKMAL,
    konto: (kopf) => Promise.resolve(idAus(kopf.get("cookie") ?? "") || null),
    vertrauteUrspruenge: [URSPRUNG],
    gateway,
    dokumente: { ablage, warteschlange },
    eigenerSchluessel,
    claudeCode,
    chatgpt,
    lokal,
    dienstschluessel,
    umschreiber,
    lokaleUmschrift: limit.lokaleUmschrift ?? null,
    websuche,
    bildwahl: { abrufen: limit.bildabruf ?? (() => Promise.reject(new KalenderAbrufFehler("nicht_erreichbar"))) },
    webabruf: limit.webabruf ?? (() => Promise.reject(new KalenderAbrufFehler("nicht_erreichbar"))),
    jina: async (personId) => {
      const schluessel = await dienstSchluesselVon(personId, "jina");
      return schluessel === null ? null : jinaLeser(schluessel, jinaFetch);
    },
    entscheider: entscheiderWaehlen(limit.entscheider, gateway, db),
    bedeutung,
    wochenkosten: kostenlimit.woche,
    ...(limit.fundstellen === "ohne_angabe" ? {} : { fundstellen: limit.fundstellen ?? null }),
    ...(limit.handyfotos ? { handyfotos: limit.handyfotos } : {}),
    ...(limit.handyweg ? { handyweg: limit.handyweg } : {}),
    ...(limit.wlanweg ? { wlanweg: limit.wlanweg } : {}),
    ...(limit.jetzt ? { jetzt: limit.jetzt } : {}),
    kalenderAbruf: limit.kalenderAbruf ?? (() => Promise.reject(new KalenderAbrufFehler("nicht_erreichbar"))),
    anEntwicklung: limit.anEntwicklung ?? (() => Promise.resolve(false)),
  });
  const verbindungenSchliessen = async () => {
    await Promise.all([db.schliessen(), personen.schliessen()]);
  };
  return {
    db,
    personen: personen.pool,
    wochenlimit: limit.wochenlimit,
    gateway,
    app,
    eigenerSchluessel,
    dienstschluessel,
    api,
    meldungen,
    ablage,
    auftraege,
    entfernt,
    vorschreiber,
    anfrage: (pfad, optionen = {}) => {
      const headers = new Headers();
      const ursprung = optionen.ursprung === undefined ? URSPRUNG : optionen.ursprung;
      if (ursprung !== null) headers.set("origin", ursprung);
      const formular = optionen.body instanceof FormData;
      if (optionen.body !== undefined && !formular) headers.set("content-type", "application/json");
      if (optionen.cookie) headers.set("cookie", optionen.cookie);
      if (optionen.merkmal !== null) headers.set(MERKMAL_KOPF, optionen.merkmal ?? MERKMAL);
      const init: RequestInit = { method: optionen.methode ?? (optionen.body === undefined ? "GET" : "POST"), headers, ...(optionen.signal ? { signal: optionen.signal } : {}) };
      if (optionen.body instanceof FormData) init.body = optionen.body;
      else if (optionen.body !== undefined) init.body = JSON.stringify(optionen.body);
      return Promise.resolve(app.request(`${URSPRUNG}${pfad}`, init));
    },
    verwaltungUrl: adminUrl,
    bedeutung,
    alsVerwaltung: (sql) => sqlAusfuehren(adminUrl, sql),
    neustarten: async (neueAufnahmen = []) => {
      await verbindungenSchliessen();
      const neu = umgebungAuf(adminUrl, verbindungen, ablageOrdner, neueAufnahmen, wahl, limit);
      // Wie src/server/index.ts beim Start.
      await textseitenNachholen({ db: neu.db, ablage: neu.ablage, verwaltungUrl: adminUrl });
      return neu;
    },
    schliessen: async () => {
      await verbindungenSchliessen();
      await datenbankLoeschen(adminUrl);
      rmSync(ablageOrdner, { recursive: true, force: true });
    },
  };
}

/** Die Person hinter dem Cookie aus `personAnmelden`. */
export function idAus(cookie: string): string {
  return cookie.replace(/^person=/, "");
}

/** Legt eine Person an und erledigt den ersten Start. Gibt das Cookie zurück, mit dem `anfrage` sie wählt. */
export async function personAnmelden(u: Umgebung, benutzername: string): Promise<string> {
  const { personId: id } = await kontoAnlegen(u.personen, benutzername);
  const cookie = `person=${id}`;
  const erster = await u.anfrage("/api/zustimmungen", { cookie, body: { sprache: "de", arten: ["nutzungsbedingungen", "datenschutz"] } });
  if (erster.status !== 204) throw new Error(`Der erste Start gab ${String(erster.status)}`);
  // Ticket 658: Neue Konten schreiben automatisch in die Mitschrift. Das kostet nach jeder Bewertung einen Modellaufruf, für
  // den die Aufnahmen der meisten Tests keine Antwort haben. Tests zur Mitschrift schalten es selbst ein.
  await u.anfrage("/api/ich", { cookie, methode: "PATCH", body: { mitschriftAutomatisch: false } });
  if (u.wochenlimit !== undefined) await u.alsVerwaltung(`UPDATE person SET kostenlimit_dollar = ${String(u.wochenlimit)} WHERE id = '${id}'`);
  return cookie;
}

/** Liest die Ereignisse eines SSE-Streams von Turny, geprüft mit dem gemeinsamen Schema. */
export async function* turnyEreignisse(antwort: Response): AsyncGenerator<TurnyEreignis> {
  if (!antwort.body) throw new Error("Antwort ohne Body");
  for await (const e of sseLesen(antwort.body)) yield turnyEreignisSchema.parse(JSON.parse(e.data));
}

/** Die Session für `turnyFragen` je Cookie. Sie übersteht `neustarten`, das Cookie gilt dort weiter. */
const freieSessions = new Map<string, string>();

/**
 * Die Session, in der die Person mit Turny frei lernt, Plan aus (Ticket 180). Der Schritt kommt direkt in die Datenbank:
 * So braucht das Anlegen keinen Modellaufruf, und Aufnahmen und Kosten im Test gehören allein zu den Fragen.
 */
export async function freieSession(u: Umgebung, cookie: string): Promise<string> {
  const da = freieSessions.get(cookie);
  if (da) return da;
  const themaId = await themaAnlegen(u, cookie, "Freies Lernen");
  const lernziele = lernzielListeSchema.parse(
    await (
      await u.anfrage(`/api/themen/${themaId}/lernziele`, {
        cookie,
        body: { lernziele: [{ wortlaut: "den Kreislauf beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] }] },
      })
    ).json(),
  );
  const gestartet = await u.anfrage("/api/sessions", { cookie, body: { themaId, dokumentIds: [], lernzielIds: lernziele.map((l) => l.id) } });
  const { id } = sessionSchema.parse(await gestartet.json());
  await u.alsVerwaltung(
    `INSERT INTO schritt (person_id, session_id, nr, name, status) SELECT person_id, id, 1, 'Kreislauf', 'laeuft' FROM session WHERE id = '${id}';
     UPDATE session SET plan_an = false WHERE id = '${id}'`,
  );
  freieSessions.set(cookie, id);
  return id;
}

/** Die Person schreibt Turny in ihrer freien Session, siehe `freieSession`. */
export async function turnyFragen(u: Umgebung, cookie: string, text: string): Promise<Response> {
  return u.anfrage(`/api/sessions/${await freieSession(u, cookie)}/turny`, { cookie, body: { text, sicherheit: null } });
}

/** Rolle und Text jeder Nachricht der freien Session, älteste zuerst. */
export async function freierVerlauf(u: Umgebung, cookie: string): Promise<{ rolle: string; text: string }[]> {
  const antwort = await u.anfrage(`/api/sessions/${await freieSession(u, cookie)}/gespraech`, { cookie });
  return gespraechSchema.parse(await antwort.json()).nachrichten.map(({ rolle, text }) => ({ rolle, text }));
}

/** Die übersprungenen Fragen einer Session, älteste zuerst. */
export function ueberspringenLesen(u: Umgebung, personId: string, sessionId: string) {
  return alsPerson(u.db, personId, (tx) =>
    tx
      .select({ art: ueberspringen.art, gruende: ueberspringen.gruende, anderer: ueberspringen.anderer, versuchId: ueberspringen.versuchId })
      .from(ueberspringen)
      .where(eq(ueberspringen.sessionId, sessionId))
      .orderBy(asc(ueberspringen.zeitpunkt), asc(ueberspringen.id)),
  );
}

/** Alle Ereignisse eines SSE-Streams, bis er endet. */
export async function alleEreignisse(antwort: Response): Promise<TurnyEreignis[]> {
  const liste: TurnyEreignis[] = [];
  for await (const e of turnyEreignisse(antwort)) liste.push(e);
  return liste;
}

/** Eine Datei für den Upload: Name mit Endung und Inhalt. */
export interface TestDatei {
  name: string;
  daten: Uint8Array | string;
}

/**
 * Lädt eine Datei in ein Thema hoch, wie der Dialog "Dokument hinzufügen". Ohne Angabe mit Häkchen "nicht vertraulich".
 * Mit `themaId` null ohne Thema, wie "Hochladen" in "Neue Session" bei Thema "Keine" (Ticket 68).
 * `felder`: weitere Felder des Formulars, etwa die Angabe "Transkript" mit Zeitstempelformat.
 */
export function hochladen(
  u: Umgebung,
  cookie: string,
  themaId: string | null,
  datei: TestDatei,
  nichtVertraulich = true,
  felder: Record<string, string> = {},
): Promise<Response> {
  const formular = new FormData();
  const inhalt = typeof datei.daten === "string" ? datei.daten : new Uint8Array(datei.daten);
  formular.set("datei", new File([inhalt], datei.name));
  if (nichtVertraulich) formular.set("nichtVertraulich", "true");
  for (const [name, wert] of Object.entries(felder)) formular.set(name, wert);
  return u.anfrage(themaId === null ? "/api/dokumente" : `/api/themen/${themaId}/dokumente`, { cookie, body: formular });
}

/** Legt ein Thema an und gibt seine ID zurück. */
/** Eine Skizze als multipart/form-data für POST /api/skizzen: Szene als JSON, Bild als PNG, Titel (Ticket 24). */
export function skizzeFormular(
  szene: unknown,
  bild: Uint8Array<ArrayBuffer>,
  titel = "",
  ablage: { unterSkizzen?: boolean } = {},
): FormData {
  const formular = new FormData();
  formular.set("titel", titel);
  if (ablage.unterSkizzen) formular.set("unterSkizzen", "true");
  formular.set("szene", JSON.stringify(szene));
  formular.set("bild", new File([bild], "skizze.png", { type: "image/png" }));
  return formular;
}

/** Legt eine Skizze mit einem Rechteck und `bild` an und gibt ihre ID zurück. */
export async function skizzeAnlegen(u: Umgebung, cookie: string, bild: Uint8Array<ArrayBuffer>): Promise<string> {
  const szene = { elements: [{ id: "r1", type: "rectangle", x: 0, y: 0, width: 100, height: 50 }], files: {} };
  const antwort = await u.anfrage("/api/skizzen", { cookie, body: skizzeFormular(szene, bild) });
  if (antwort.status !== 201) throw new Error(`Skizze anlegen gab ${String(antwort.status)}`);
  return z.object({ id: z.uuid() }).parse(await antwort.json()).id;
}

export async function themaAnlegen(u: Umgebung, cookie: string, name = "Kardiologie"): Promise<string> {
  const antwort = await u.anfrage("/api/themen", { cookie, body: { name } });
  if (antwort.status !== 201) throw new Error(`Thema anlegen gab ${String(antwort.status)}`);
  return themaSchema.parse(await antwort.json()).id;
}
