import { createHash, hkdfSync, randomBytes } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { createLocalJWKSet, jwtVerify, type JSONWebKeySet } from "jose";
import { z } from "zod";
import type { ChatGpt, ChatGptErgebnis, ChatGptHinweis, ChatGptModell, ChatGptModelle, ModellzugangStand } from "../shared/schemas";
import { alsPerson, type Datenbank } from "./db/client";
import { chatgptZugang as tabelle, person } from "./db/schema";
import { SchluesselAbgelehnt, type EigenerZugang } from "./eigener-schluessel";
import { AnbieterFehler, fehlerMelden, grundAus, schluesselSchwaerzen as musterSchwaerzen } from "./fehlergrund";
import { chatgptPruefen, type ChatGptAnschluss } from "./gateway/chatgpt";
import type { Faehigkeiten } from "./gateway/selbsttest";
import type { Modellart } from "./gateway/katalog";
import { entschluesseln, schluesselAbleiten, schluesselSchwaerzen, Unlesbar, verschluesseln } from "./verschluesselung";

// "Sign in with ChatGPT" als Modellzugang, Ticket 584, ADR 0014: Turny läuft über das ChatGPT-Abo der Person. Ablauf,
// Adressen und Felder nach developers.openai.com/siwc/token-sharing-open-source (abgerufen am 27.12.2026).
//
// Der Umgang mit den Token folgt LearnHarness (electron/chatgpt.cjs, Commit b7b325f,
// https://github.com/amosblomqvist/learnharness, AGPL-3.0): Prüfung der Berechtigungen, Erneuern vor dem Ablauf,
// Zeitgrenzen, keine Weiterleitungen und die Kopfzeilen des Rücksprungs.

const AUSSTELLER = "https://auth.openai.com";
const ANMELDESEITE = `${AUSSTELLER}/api/accounts/authorize`;
const TOKENSTELLE = `${AUSSTELLER}/api/accounts/oauth/token`;
const SCHLUESSELLISTE = `${AUSSTELLER}/.well-known/jwks.json`;
const VERZEICHNIS = `${AUSSTELLER}/.well-known/openid-configuration`;
const API = "https://api.openai.com/v1";

/** Platzhalter von OpenAI für die erste Anmeldung. OpenAI vergibt dabei eine eigene `client_id`. */
const ERSTE_ANMELDUNG = "dynamic_agent_client";
const ABO_NUTZEN = "chatgpt.tokens.use.direct";
const BERECHTIGUNGEN = `openid profile email offline_access resource.invoke ${ABO_NUTZEN}`;

/** Der Pfad des Rücksprungs. OpenAI merkt ihn sich pro `client_id`: Ändern macht bestehende Anmeldungen ungültig. */
export const RUECKKEHR_PFAD = "/api/chatgpt/rueckkehr";

const VERSUCH_MS = 10 * 60_000;
const ERNEUERN_VORHER_MS = 60_000;
const WARTEZEIT_MS = 15_000;

/** Nach diesen Fehlern ist das Erneuerungstoken wertlos, die Person muss sich neu anmelden. */
const ENDGUELTIG = new Set([
  "invalid_grant",
  "invalid_refresh_token",
  "token_expired",
  "refresh_token_expired",
  "refresh_token_invalidated",
  "refresh_token_reused",
]);

export const ABGELAUFEN = "Die Anmeldung mit ChatGPT ist abgelaufen. Melde dich in den Einstellungen neu an.";

type Abruf = (adresse: string | URL | Request, init?: RequestInit) => Promise<Response>;
type Stand = Extract<ModellzugangStand, { modus: "chatgpt" }>;

const geheimnisSchema = z.object({
  /** Kennung des ChatGPT-Kontos bei OpenAI. Bleibt nach dem Abmelden, damit niemand unbemerkt das Konto wechselt. */
  sub: z.string(),
  email: z.string().nullable(),
  token: z.object({ zugriff: z.string(), erneuerung: z.string(), ablauf: z.number() }).nullable(),
});
type Geheimnis = z.infer<typeof geheimnisSchema>;
type Token = NonNullable<Geheimnis["token"]>;

const tokenantwortSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expires_in: z.number().positive(),
  id_token: z.string().optional(),
  scope: z.string().optional(),
});

const modellisteSchema = z.object({
  models: z.array(z.object({ slug: z.string().min(1), display_name: z.string().nullish(), visibility: z.string().nullish() })),
});

interface Versuch {
  personId: string;
  pruefwort: string;
  nonce: string;
  clientId: string;
  /** Die Kennung, die zurückkommen muss. null: Die Person meldet ein neues Konto an. */
  sub: string | null;
  bis: number;
}

/** Was der Browser nach dem Rücksprung zeigt. */
export type Rueckkehr = { ergebnis: "angemeldet"; konto: string } | { ergebnis: ChatGptHinweis["art"] | "ungueltig" };

export interface ChatGptZugang {
  /** Der Zugang für die Einstellungen. Beides null, wenn Turned nicht lokal läuft und niemand angemeldet ist. */
  lesen: (personId: string) => Promise<{ chatgpt: ChatGpt | null; stand: Stand | null }>;
  /** Beginnt eine Anmeldung und gibt die Seite von OpenAI zurück. null: Turned läuft nicht lokal. */
  anmelden: (personId: string, neu: boolean) => Promise<string | null>;
  /** Der Rücksprung von OpenAI. Die Person ergibt sich allein aus dem einmaligen `state`. */
  rueckkehr: (angaben: URLSearchParams) => Promise<Rueckkehr>;
  /** Bricht laufende Aufrufe ab, widerruft bei OpenAI und löscht die Token. */
  abmelden: (personId: string) => Promise<void>;
  /** Speichert die Modelle und prüft sie im Hintergrund. Wirft `SchluesselAbgelehnt` bei einem fremden Modell. */
  modelleSpeichern: (personId: string, wahl: ChatGptModelle) => Promise<void>;
  /** Lädt die Modellliste neu und startet den Selbsttest im Hintergrund. */
  pruefen: (personId: string) => Promise<void>;
  /** Ob die Person über ChatGPT läuft. Dann entscheidet das Lehrmodell im Abo statt Jev auf Kosten von turned. */
  aktiv: (personId: string) => Promise<boolean>;
  /** Liest das Token vor "Konto löschen" und "Turned zurücksetzen". Die Rückgabe widerruft es, sobald die Zeile weg ist. */
  widerrufVorbereiten: (personId: string) => Promise<() => Promise<void>>;
  /**
   * Der Zugang für einen Aufruf, oder `null`, wenn die Person nicht mit ChatGPT angemeldet ist. Ist die Anmeldung
   * abgelaufen, wirft es: Turny wechselt nicht still auf einen bezahlten Zugang.
   */
  zugang: (personId: string, art: Modellart) => Promise<EigenerZugang | null>;
}

/** Ein Fehler der Tokenstelle mit dem Code von OpenAI. `message` enthält kein Token. */
class TokenFehler extends Error {
  constructor(
    readonly code: string,
    meldung: string,
    readonly status?: number,
  ) {
    super(meldung);
  }
}

/** Ohne Freigabe für das Abo ist die Anmeldung gültig, aber für Turny ohne Nutzen. */
class OhneFreigabe extends Error {}

/**
 * Ob Turned lokal läuft: BASE_URL und jeder vertraute Ursprung zeigen über http auf localhost oder 127.0.0.1. Nur die
 * Konfiguration zählt, keine Kopfzeile einer Anfrage. Gibt den Rücksprung zurück, sonst null.
 */
export function lokalerRuecksprung(baseUrl: string, vertrauteUrspruenge: string[]): string | null {
  const lokal = [baseUrl, ...vertrauteUrspruenge].every((adresse) => {
    const url = URL.parse(adresse);
    return url?.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
  });
  if (!lokal) return null;
  const { port } = new URL(baseUrl);
  return `http://127.0.0.1${port ? `:${port}` : ""}${RUECKKEHR_PFAD}`;
}

/** Die Kennung dieses Servers für OpenAI: fest, zufällig aussehend, ohne Angaben über den Rechner. */
function serverkennung(geheimnis: string): string {
  const b = Buffer.from(hkdfSync("sha256", geheimnis, "", "turned chatgpt serverkennung v1", 16));
  b.writeUInt8((b.readUInt8(6) & 0x0f) | 0x40, 6);
  b.writeUInt8((b.readUInt8(8) & 0x3f) | 0x80, 8);
  const h = b.toString("hex");
  return `urn:uuid:${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const zufall = () => randomBytes(32).toString("base64url");

export function chatgptZugangErstellen({
  db,
  geheimnis,
  ruecksprung,
  fetch: abruf = fetch,
  jetzt = () => Date.now(),
  pausen = [500, 2000],
}: {
  db: Datenbank;
  /** BETTER_AUTH_SECRET: Jede Instanz hat eines, auch der Container. SCHLUESSEL_GEHEIMNIS fehlt dort. */
  geheimnis: string;
  /** Aus `lokalerRuecksprung`. null: Turned läuft nicht lokal, der Zugang fehlt. */
  ruecksprung: string | null;
  /** Ersetzt die Server von OpenAI. Tests stellen sie nach. */
  fetch?: Abruf;
  jetzt?: () => number;
  /** Wartezeiten in Millisekunden vor jedem weiteren Versuch, das Token zu widerrufen. */
  pausen?: number[];
}): ChatGptZugang {
  const schluessel = schluesselAbleiten(geheimnis, "turned chatgpt zugang v1");
  const kennung = serverkennung(geheimnis);
  const versuche = new Map<string, Versuch>();
  const hinweise = new Map<string, ChatGptHinweis>();
  /** Personen, deren Anmeldung gerade gegen Token getauscht wird. Bis dahin gilt sie als offen, sonst fragt die Seite nicht weiter nach (Ticket 610). */
  const imTausch = new Set<string>();
  /**
   * Die `client_id`, die OpenAI bei der ersten Anmeldung vergab, bevor der Tausch mit `invalid_grant` scheiterte. OpenAI
   * verlangt, den nächsten Versuch damit zu beginnen. Sie gilt für einen Versuch, danach registriert Turned sich neu:
   * Eine wertlose Kennung hielte die Person sonst für immer fest (Ticket 644).
   */
  const vergebeneKennung = new Map<string, string>();
  /** Personen, deren Selbsttest läuft, mit der Nummer des jüngsten Laufs. */
  const tests = new Map<string, number>();
  let testnummer = 0;
  /** Bricht beim Abmelden die laufenden Aufrufe der Person ab. */
  const abbrueche = new Map<string, AbortController>();
  const schlangen = new Map<string, Promise<unknown>>();

  /** Führt Änderungen am Token einer Person nacheinander aus: OpenAI wechselt das Erneuerungstoken bei jedem Gebrauch. */
  function nacheinander<T>(personId: string, tun: () => Promise<T>): Promise<T> {
    const vorher = schlangen.get(personId) ?? Promise.resolve();
    const lauf = vorher.then(tun, tun);
    const ende = lauf.catch(() => undefined).then(() => {
      if (schlangen.get(personId) === ende) schlangen.delete(personId);
    });
    schlangen.set(personId, ende);
    return lauf;
  }

  async function zeile(personId: string) {
    const [z] = await alsPerson(db, personId, (tx) => tx.select().from(tabelle).where(eq(tabelle.personId, personId)));
    if (!z) return null;
    let klar: Geheimnis | null = null;
    try {
      klar = geheimnisSchema.parse(JSON.parse(entschluesseln(schluessel, personId, z.geheimnis)));
    } catch (fehler) {
      // BETTER_AUTH_SECRET hat gewechselt: Die Anmeldung ist nicht mehr lesbar und gilt als abgelaufen.
      if (!(fehler instanceof Unlesbar)) throw fehler;
    }
    const stand = z.stand === "angemeldet" && !klar?.token ? ("abgelaufen" as const) : z.stand;
    return { ...z, stand, klar };
  }

  const verschlossen = (personId: string, g: Geheimnis) => verschluesseln(schluessel, personId, JSON.stringify(g));

  async function aendern(personId: string, clientId: string, werte: Partial<typeof tabelle.$inferInsert>): Promise<void> {
    await alsPerson(db, personId, (tx) =>
      tx
        .update(tabelle)
        .set({ ...werte, geaendertAm: sql`now()` })
        .where(and(eq(tabelle.personId, personId), eq(tabelle.clientId, clientId))),
    );
  }

  function abbruch(personId: string): AbortController {
    let a = abbrueche.get(personId);
    if (!a) abbrueche.set(personId, (a = new AbortController()));
    return a;
  }

  /** Ein Aufruf der Tokenstelle. Wirft `TokenFehler`, der Wortlaut ohne die gesendeten Geheimnisse. */
  async function tokenHolen(felder: Record<string, string>): Promise<z.infer<typeof tokenantwortSchema>> {
    const antwort = await abruf(TOKENSTELLE, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams(felder).toString(),
      redirect: "error",
      signal: AbortSignal.timeout(WARTEZEIT_MS),
    });
    const inhalt: unknown = await antwort.json().catch(() => null);
    if (!antwort.ok) {
      const form = z.object({ error: z.union([z.string(), z.object({ code: z.string().nullish(), message: z.string().nullish() })]), error_description: z.string().nullish() });
      const { data } = form.safeParse(inhalt);
      const code = (typeof data?.error === "string" ? data.error : data?.error.code) ?? "unbekannt";
      const text = data?.error_description ?? (typeof data?.error === "object" ? data.error.message : null) ?? "";
      const geheim = [felder.code, felder.code_verifier, felder.refresh_token].filter((g) => g !== undefined);
      const wortlaut = geheim.reduce(schluesselSchwaerzen, `HTTP ${String(antwort.status)}: ${code} ${text}`.trim());
      throw new TokenFehler(code, musterSchwaerzen(wortlaut), antwort.status);
    }
    const token = tokenantwortSchema.safeParse(inhalt);
    // Ein API-Schlüssel an dieser Stelle liefe auf eine Rechnung statt auf das Abo.
    if (!token.success || token.data.access_token.startsWith("sk-")) throw new TokenFehler("unbekannt", "Die Antwort von OpenAI enthält kein gültiges Token.");
    return token.data;
  }

  const alsToken = (t: z.infer<typeof tokenantwortSchema>): Token => ({
    zugriff: t.access_token,
    erneuerung: t.refresh_token,
    ablauf: jetzt() + t.expires_in * 1000,
  });

  /** Das gültige Token der Person. `abgelehnt`: Dieses hat OpenAI eben mit 401 zurückgewiesen, es braucht ein neues. */
  function gueltigesToken(personId: string, abgelehnt?: string): Promise<string> {
    return nacheinander(personId, async () => {
      const z = await zeile(personId);
      const token = z?.stand === "angemeldet" ? z.klar?.token : null;
      if (!z?.klar || !token) throw new AnbieterFehler("openai", "ChatGPT", undefined, ABGELAUFEN);
      if (token.zugriff !== abgelehnt && token.ablauf - jetzt() > ERNEUERN_VORHER_MS) return token.zugriff;
      try {
        const antwort = await tokenHolen({ grant_type: "refresh_token", client_id: z.clientId, refresh_token: token.erneuerung, resource: API });
        // Erst speichern, dann nutzen: Das alte Erneuerungstoken ist ab jetzt wertlos.
        const neu = alsToken(antwort);
        await aendern(personId, z.clientId, { geheimnis: verschlossen(personId, { ...z.klar, token: neu }) });
        return neu.zugriff;
      } catch (fehler) {
        if (fehler instanceof TokenFehler && ENDGUELTIG.has(fehler.code)) {
          await aendern(personId, z.clientId, { stand: "abgelaufen", geheimnis: verschlossen(personId, { ...z.klar, token: null }) });
          throw new AnbieterFehler("openai", "ChatGPT", undefined, `${ABGELAUFEN} (${fehler.message})`);
        }
        if (fehler instanceof TokenFehler) throw new AnbieterFehler("openai", "ChatGPT", fehler.status, `Die Anmeldung liess sich nicht erneuern. ${fehler.message}`);
        throw new AnbieterFehler("openai", "ChatGPT", undefined, "Die Anmeldung liess sich nicht erneuern, OpenAI ist nicht erreichbar.", { cause: fehler });
      }
    });
  }

  /** `fetch` mit dem Token der Person, nur für die API von OpenAI. Nach 401 erneuert es das Token einmal. */
  const mitToken =
    (personId: string): ChatGptAnschluss["fetch"] =>
    async (eingabe, init = {}) => {
      const adresse = eingabe instanceof Request ? eingabe.url : String(eingabe);
      if (!adresse.startsWith(`${API}/`)) throw new Error("Das Token von ChatGPT geht nur an die API von OpenAI");
      const ende = abbruch(personId).signal;
      const senden = (token: string) => {
        const kopf = new Headers(init.headers);
        kopf.set("authorization", `Bearer ${token}`);
        return abruf(adresse, { ...init, headers: kopf, redirect: "error", signal: init.signal ? AbortSignal.any([init.signal, ende]) : ende });
      };
      const token = await gueltigesToken(personId);
      const antwort = await senden(token);
      if (antwort.status !== 401) return antwort;
      await antwort.body?.cancel();
      return senden(await gueltigesToken(personId, token));
    };

  /** Widerruft das Erneuerungstoken bei OpenAI. false: OpenAI hat es nicht bestätigt. */
  async function widerrufen(clientId: string, erneuerung: string): Promise<boolean> {
    for (const pause of [0, ...pausen]) {
      if (pause > 0) await new Promise((fertig) => setTimeout(fertig, pause));
      try {
        const verzeichnis = await abruf(VERZEICHNIS, { redirect: "error", signal: AbortSignal.timeout(WARTEZEIT_MS) });
        const { revocation_endpoint: stelle } = z.object({ revocation_endpoint: z.url() }).parse(await verzeichnis.json());
        if (new URL(stelle).origin !== AUSSTELLER) return false;
        const antwort = await abruf(stelle, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ token: erneuerung, token_type_hint: "refresh_token", client_id: clientId }).toString(),
          redirect: "error",
          signal: AbortSignal.timeout(WARTEZEIT_MS),
        });
        await antwort.body?.cancel();
        if (antwort.ok) return true;
        if (antwort.status < 500 && antwort.status !== 429) return false;
      } catch {
        // Netz oder Störung: der nächste Versuch.
      }
    }
    return false;
  }

  /** Prüft das ID-Token nach OpenID Connect und gibt Kennung und E-Mail-Adresse zurück. */
  async function kontoAus(idToken: string, clientId: string, nonce: string): Promise<{ sub: string; email: string | null }> {
    const antwort = await abruf(SCHLUESSELLISTE, { redirect: "error", signal: AbortSignal.timeout(WARTEZEIT_MS) });
    const liste = createLocalJWKSet((await antwort.json()) as JSONWebKeySet);
    const { payload } = await jwtVerify(idToken, liste, {
      issuer: AUSSTELLER,
      audience: clientId,
      algorithms: ["RS256"],
      requiredClaims: ["sub", "exp", "iat"],
      clockTolerance: 5,
      currentDate: new Date(jetzt()),
    });
    if (payload.nonce !== nonce) throw new Error("Die Antwort von OpenAI gehört zu einer anderen Anmeldung (nonce).");
    return { sub: z.string().min(1).parse(payload.sub), email: typeof payload.email === "string" ? payload.email : null };
  }

  /** Lädt die Modelle des Kontos und behält die Wahl der Person, soweit es sie noch gibt. */
  async function modelleLaden(personId: string): Promise<void> {
    try {
      const antwort = await mitToken(personId)(`${API}/models`, { signal: AbortSignal.timeout(WARTEZEIT_MS) });
      if (!antwort.ok) {
        const text = (await antwort.text()).slice(0, 500);
        throw new Error(`HTTP ${String(antwort.status)}: ${text}`);
      }
      const { models } = modellisteSchema.parse(await antwort.json());
      const modelle: ChatGptModell[] = models.filter((m) => m.visibility === "list").map((m) => ({ id: m.slug, name: m.display_name ?? m.slug }));
      const erstes = modelle[0]?.id;
      if (erstes === undefined) throw new Error("OpenAI nennt für dieses Konto kein Modell.");
      const z = await zeile(personId);
      if (z?.stand !== "angemeldet") return;
      const behalten = (id: string | null) => (modelle.some((m) => m.id === id) ? id : erstes);
      await aendern(personId, z.clientId, { modelle, modellGut: behalten(z.modellGut), modellGuenstig: behalten(z.modellGuenstig) });
      if (hinweise.get(personId)?.art === "modelle_fehlen") hinweise.delete(personId);
    } catch (fehler) {
      hinweise.set(personId, { art: "modelle_fehlen", wortlaut: grundAus(fehler).wortlaut });
    }
  }

  /** Der Selbsttest im Hintergrund. Ein neuer Lauf ersetzt den alten, nur der jüngste speichert. */
  function testen(personId: string, zuerst: () => Promise<void> = () => Promise.resolve()): void {
    const nummer = ++testnummer;
    tests.set(personId, nummer);
    void (async () => {
      try {
        await zuerst();
        const z = await zeile(personId);
        if (z?.stand !== "angemeldet") return;
        const ergebnisse: ChatGptErgebnis[] = [];
        for (const modell of new Set([z.modellGut, z.modellGuenstig])) {
          if (modell !== null && tests.get(personId) === nummer) ergebnisse.push(...(await chatgptPruefen({ fetch: mitToken(personId) }, modell)));
        }
        if (tests.get(personId) === nummer && ergebnisse.length > 0) await aendern(personId, z.clientId, { ergebnisse, geprueftAm: new Date(jetzt()) });
      } catch (fehler) {
        fehlerMelden("Selbsttest von ChatGPT gescheitert", fehler);
      } finally {
        if (tests.get(personId) === nummer) tests.delete(personId);
      }
    })();
  }

  function versucheAufraeumen(personId?: string): void {
    for (const [state, v] of versuche) if (v.bis <= jetzt() || v.personId === personId) versuche.delete(state);
  }

  const faehigkeiten = (ergebnisse: ChatGptErgebnis[], modell: string): Faehigkeiten =>
    Object.fromEntries(ergebnisse.filter((e) => e.modell === modell).map((e) => [e.punkt, e.geht]));

  /** Tauscht den Code gegen Token, prüft alles und speichert erst dann. */
  async function abschliessen(versuch: Versuch, code: string, clientId: string): Promise<Rueckkehr> {
    const { personId } = versuch;
    if (ruecksprung === null) return { ergebnis: "ungueltig" };
    const antwort = await tokenHolen({
      grant_type: "authorization_code",
      client_id: clientId,
      code,
      code_verifier: versuch.pruefwort,
      redirect_uri: ruecksprung,
      resource: API,
    });
    try {
      if (antwort.id_token === undefined) throw new Error("Die Antwort von OpenAI enthält kein ID-Token.");
      const konto = await kontoAus(antwort.id_token, clientId, versuch.nonce);
      if (versuch.sub !== null && versuch.sub !== konto.sub) {
        await widerrufen(clientId, antwort.refresh_token);
        return { ergebnis: "anderes_konto" };
      }
      const erlaubt = (antwort.scope ?? "").split(" ").includes(ABO_NUTZEN);
      const vorher = await zeile(personId);
      // Ohne Freigabe bleibt eine noch gültige Anmeldung unberührt.
      if (!erlaubt && vorher?.stand === "angemeldet") throw new OhneFreigabe();
      const werte = {
        stand: erlaubt ? ("angemeldet" as const) : ("abgemeldet" as const),
        clientId,
        geheimnis: verschlossen(personId, erlaubt ? { ...konto, token: alsToken(antwort) } : { sub: konto.sub, email: null, token: null }),
        ...(vorher?.clientId === clientId ? {} : { modelle: [], modellGut: null, modellGuenstig: null, ergebnisse: [], geprueftAm: null }),
      };
      await alsPerson(db, personId, (tx) =>
        tx
          .insert(tabelle)
          .values({ personId, modelle: [], ergebnisse: [], ...werte })
          .onConflictDoUpdate({ target: tabelle.personId, set: { ...werte, geaendertAm: sql`now()` } }),
      );
      if (!erlaubt) throw new OhneFreigabe();
      // Die frühere Anmeldung derselben Person endet, sobald die neue gilt.
      const alt = vorher?.klar?.token;
      if (alt && alt.erneuerung !== antwort.refresh_token && vorher.clientId !== clientId) void widerrufen(vorher.clientId, alt.erneuerung);
    } catch (fehler) {
      await widerrufen(clientId, antwort.refresh_token);
      throw fehler;
    }
    const [ich] = await alsPerson(db, personId, (tx) => tx.select({ name: person.name }).from(person).where(eq(person.id, personId)));
    return { ergebnis: "angemeldet", konto: ich?.name ?? "" };
  }

  return {
    lesen: async (personId) => {
      const z = await zeile(personId);
      const an = z !== null && z.stand !== "abgemeldet";
      if (ruecksprung === null && !an) return { chatgpt: null, stand: null };
      versucheAufraeumen();
      return {
        chatgpt: {
          nutzbar: ruecksprung !== null,
          stand: z?.stand ?? "abgemeldet",
          bekannt: Boolean(z?.klar),
          email: z?.klar?.email ?? null,
          anmeldungOffen: imTausch.has(personId) || [...versuche.values()].some((v) => v.personId === personId),
          modelle: an ? z.modelle : [],
          test: { laeuft: tests.has(personId), zeitpunkt: z?.geprueftAm?.toISOString() ?? null, ergebnisse: an ? z.ergebnisse : [] },
          hinweis: hinweise.get(personId) ?? null,
        },
        stand: an ? { modus: "chatgpt", gut: z.modellGut, guenstig: z.modellGuenstig } : null,
      };
    },

    anmelden: async (personId, neu) => {
      if (ruecksprung === null) return null;
      const z = await zeile(personId);
      const bekannt = neu || !z?.klar ? null : { clientId: z.clientId, sub: z.klar.sub, email: z.klar.email };
      const ohneFreigabe = hinweise.get(personId)?.art === "ohne_freigabe";
      const vergeben = bekannt || neu ? undefined : vergebeneKennung.get(personId);
      vergebeneKennung.delete(personId);
      hinweise.delete(personId);
      versucheAufraeumen(personId);
      const state = zufall();
      const versuch: Versuch = {
        personId,
        pruefwort: zufall(),
        nonce: zufall(),
        clientId: bekannt?.clientId ?? vergeben ?? ERSTE_ANMELDUNG,
        sub: bekannt?.sub ?? null,
        bis: jetzt() + VERSUCH_MS,
      };
      versuche.set(state, versuch);
      const adresse = new URL(ANMELDESEITE);
      adresse.search = new URLSearchParams({
        client_id: versuch.clientId,
        ...(versuch.clientId === ERSTE_ANMELDUNG ? { agent_name_hint: "Turned" } : {}),
        // Kein `id_token_hint`: Das ID-Token stünde sonst in der Adresse und damit im Verlauf des Browsers.
        ...(bekannt?.email ? { login_hint: bekannt.email } : {}),
        ...(bekannt && ohneFreigabe ? { prompt: "consent" } : {}),
        ext_agent_host_id: kennung,
        response_type: "code",
        redirect_uri: ruecksprung,
        scope: BERECHTIGUNGEN,
        resource: API,
        state,
        nonce: versuch.nonce,
        code_challenge_method: "S256",
        code_challenge: createHash("sha256").update(versuch.pruefwort).digest("base64url"),
      }).toString();
      return adresse.toString();
    },

    rueckkehr: async (angaben) => {
      versucheAufraeumen();
      const einmal = (name: string) => {
        const werte = angaben.getAll(name);
        return werte.length === 1 && werte[0] ? werte[0] : null;
      };
      const state = einmal("state");
      const versuch = state === null ? undefined : versuche.get(state);
      if (state === null || !versuch) return { ergebnis: "ungueltig" };
      // Nur einmal gültig, auch wenn der Rest scheitert.
      versuche.delete(state);
      const { personId } = versuch;
      const scheitert = (art: ChatGptHinweis["art"], wortlaut: string | null): Rueckkehr => {
        hinweise.set(personId, { art, wortlaut });
        return { ergebnis: art };
      };
      if (angaben.has("error")) {
        return einmal("error") === "access_denied" ? scheitert("abgelehnt", null) : scheitert("gescheitert", musterSchwaerzen((einmal("error") ?? "").slice(0, 200)));
      }
      const code = einmal("code");
      const vergeben = einmal("client_id");
      const erste = versuch.clientId === ERSTE_ANMELDUNG;
      if (code === null || (erste ? vergeben === null || vergeben === ERSTE_ANMELDUNG : vergeben !== null && vergeben !== versuch.clientId) || angaben.getAll("client_id").length > 1) {
        return scheitert("gescheitert", "Die Antwort von OpenAI ist unvollständig oder gehört zu einer anderen Anmeldung.");
      }
      imTausch.add(personId);
      try {
        const ergebnis = await nacheinander(personId, () => abschliessen(versuch, code, vergeben ?? versuch.clientId));
        if (ergebnis.ergebnis === "anderes_konto") return scheitert("anderes_konto", null);
        if (ergebnis.ergebnis === "angemeldet") testen(personId, () => modelleLaden(personId));
        return ergebnis;
      } catch (fehler) {
        if (fehler instanceof OhneFreigabe) return scheitert("ohne_freigabe", null);
        const { wortlaut } = fehlerMelden("Anmeldung mit ChatGPT gescheitert", fehler);
        if (!(fehler instanceof TokenFehler) || fehler.code !== "invalid_grant") return scheitert("gescheitert", wortlaut);
        if (erste && vergeben !== null) vergebeneKennung.set(personId, vergeben);
        return scheitert("nicht_eingeloest", wortlaut);
      } finally {
        imTausch.delete(personId);
      }
    },

    abmelden: async (personId) => {
      versucheAufraeumen(personId);
      vergebeneKennung.delete(personId);
      hinweise.delete(personId);
      tests.delete(personId);
      abbrueche.get(personId)?.abort(new AnbieterFehler("openai", "ChatGPT", undefined, "Du hast dich von ChatGPT abgemeldet."));
      abbrueche.delete(personId);
      await nacheinander(personId, async () => {
        const z = await zeile(personId);
        if (!z) return;
        const token = z.klar?.token;
        const bestaetigt = token ? await widerrufen(z.clientId, token.erneuerung) : true;
        if (z.klar) {
          await aendern(personId, z.clientId, {
            stand: "abgemeldet",
            geheimnis: verschlossen(personId, { sub: z.klar.sub, email: null, token: null }),
            ergebnisse: [],
            geprueftAm: null,
          });
        } else {
          await alsPerson(db, personId, (tx) => tx.delete(tabelle).where(eq(tabelle.personId, personId)));
        }
        if (!bestaetigt) hinweise.set(personId, { art: "widerruf_offen", wortlaut: null });
      });
    },

    modelleSpeichern: async (personId, wahl) => {
      const z = await zeile(personId);
      if (z?.stand !== "angemeldet") throw new SchluesselAbgelehnt(ABGELAUFEN);
      for (const id of [wahl.gut, wahl.guenstig]) {
        if (!z.modelle.some((m) => m.id === id)) throw new SchluesselAbgelehnt(`OpenAI bietet das Modell ${id} diesem Konto nicht an.`);
      }
      await aendern(personId, z.clientId, { modellGut: wahl.gut, modellGuenstig: wahl.guenstig });
      testen(personId);
    },

    pruefen: async (personId) => {
      if ((await zeile(personId))?.stand === "angemeldet") testen(personId, () => modelleLaden(personId));
    },

    aktiv: async (personId) => ((await zeile(personId))?.stand ?? "abgemeldet") !== "abgemeldet",

    widerrufVorbereiten: async (personId) => {
      const z = await zeile(personId);
      const token = z?.klar?.token;
      return async () => {
        // Nach "Turned zurücksetzen" meldet sich die Person vielleicht neu an. Nichts vom alten Zugang darf dann noch gelten.
        versucheAufraeumen(personId);
        vergebeneKennung.delete(personId);
        hinweise.delete(personId);
        tests.delete(personId);
        abbrueche.get(personId)?.abort();
        abbrueche.delete(personId);
        if (z && token) await widerrufen(z.clientId, token.erneuerung);
      };
    },

    zugang: async (personId, art) => {
      const z = await zeile(personId);
      if (!z || z.stand === "abgemeldet") return null;
      const modell = art === "guenstig" ? z.modellGuenstig : z.modellGut;
      const fehler = (meldung: string) => new AnbieterFehler("openai", modell ?? "ChatGPT", undefined, meldung);
      if (ruecksprung === null) throw fehler("Turned läuft nicht mehr lokal. Der Zugang über ChatGPT geht nur auf dem eigenen Rechner.");
      if (z.stand === "abgelaufen") throw fehler(ABGELAUFEN);
      if (modell === null) throw fehler("OpenAI hat noch keine Modellliste geliefert. Prüfe den Zugang in den Einstellungen erneut.");
      return { anbieter: "openai", modell, schluessel: "", chatgpt: { fetch: mitToken(personId), faehigkeiten: faehigkeiten(z.ergebnisse, modell) } };
    },
  };
}
