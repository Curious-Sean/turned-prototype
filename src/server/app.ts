import { wiederholenRouten } from "./wiederholen";
import { fehlerRouten } from "./fehler";
import { zwischenfrageRouten } from "./zwischenfrage";
import { Hono } from "hono";
import { defineMiddleware } from "hono/handler";
import { and, asc, eq, isNull } from "drizzle-orm";
import type { Auth } from "./auth";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { einwilligung, nachricht, person, thema, zugang } from "./db/schema";
import { type Gateway, type Wochenkosten } from "./gateway";
import { termineRouten } from "./termine";
import { todosRouten } from "./todos";
import { aktivitaetRouten } from "./aktivitaet";
import { profilRouten } from "./profil";
import { attrappenRouten } from "./attrappen";
import { vorbilderRouten } from "./vorbilder";
import { freundeRouten } from "./freunde";
import { challengeRouten } from "./challenge";
import { markierungRouten } from "./markierungen";
import { papierkorbRouten, themaInPapierkorbLegen, themaUmfang } from "./papierkorb";
import { notizRouten } from "./notizen";
import { ordnerLesen, ordnerRouten } from "./ordner";
import { diagrammeRouten } from "./diagramme";
import { inhalteRouten } from "./inhalte";
import { skizzenRouten } from "./skizzen";
import { themaAusZeile } from "./thema";
import { ART_SPALTEN, SACHLICH, turnyAuftrag } from "./turny";
import {
  ersterLoginSchema,
  kontoLoeschenSchema,
  ichAendernSchema,
  turnyEingabeSchema,
  themaAnlegenSchema,
  themaAendernSchema,
  themaLoeschenWahlSchema,
  type ThemaUmfang,
  rolleSchema,
  type Nachricht,
  type Arbeitsschritt,
  type Thema,
  type ThemenUebersicht,
  zustimmungNachholenSchema,
  type Fehler,
  type Ich,
  type Zustimmung,
  type LoginZustimmung,
} from "../shared/schemas";
import { offeneZustimmungen } from "../shared/zustimmungen";
import { zustimmungenSpeichern } from "./einwilligung";
import { idAusPfad, istFremdschluesselFehler, type Angemeldet } from "./http";
import type { Ablage } from "./dokumente/ablage";
import { kontoLoeschen } from "./konto";
import { exportRouten } from "./datenexport";
import { linkRouten } from "./notiz-links";
import { dokumentRouten } from "./dokumente/routen";
import { karteikartenRouten } from "./karteikarten";
import { lesezeichenRouten } from "./lesezeichen";
import { mitschreiberErstellen, mitschriftRouten } from "./mitschrift";
import { lernzielRouten } from "./lernziele";
import { lernzielplanRouten } from "./lernzielplan";
import { planRouten } from "./plan";
import { sessionRouten } from "./sessions";
import { abschlussRouten } from "./abschluss";
import { schrittRouten, vorschreiberErstellen, type Vorschreiber } from "./schritt";
import { sucheRouten } from "./suche";
import type { Bedeutung } from "./bedeutung";
import { entscheiderMitLehrmodell, type Entscheider } from "./entscheider";
import type { FundstellenEntscheider } from "./quellenpruefung";
import type { Warteschlange } from "./dokumente/warteschlange";
import { administratorRouten, istAdministrator } from "./administrator";
import { meldungenRouten } from "./meldungen";
import type { Modellwahl } from "./modellwahl";
import type { EigenerSchluessel } from "./eigener-schluessel";
import { modellzugangRouten } from "./modellzugang";
import { dienstschluesselRouten, type Dienstschluessel } from "./dienstschluessel";
import { turnyAntwort } from "./turny-antwort";
import { umschriftRouten } from "./umschrift";
import { deepgramErstellen, type Umschreiber } from "./deepgram";

/** Einzige Wege von Better Auth, die der Browser erreicht. Alles andere, etwa Registrierung, gibt 404. */
const ERLAUBTE_AUTH_WEGE = new Set([
  "POST /api/auth/sign-in/username",
  "POST /api/auth/sign-out",
  "GET /api/auth/get-session",
]);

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
    countdown: p.countdown,
    countdownSekunden: p.countdownSekunden,
    mitschriftAutomatisch: p.mitschriftAutomatisch,
    zwischenfrage: p.zwischenfrage,
    zwischenfrageSekunden: p.zwischenfrageSekunden,
    karteikartenAlleThemen: p.karteikartenAlleThemen,
    xpAnzeigen: p.xpAnzeigen,
    nachfrageBeiStille: p.nachfrageBeiStille,
    stricken: p.stricken,
    turnyBegeistert: p.turnyBegeistert,
    turnyErmutigend: p.turnyErmutigend,
    turnyEigenerText: p.turnyEigenerText,
    begruessungGesehen: p.begruessungGesehen,
    administrator: p.administrator,
  };
}

/** Sperrt die Zeile der Person bis zum Ende der Transaktion. Eine gleichzeitige Anfrage derselben Person wartet hier. */
async function personSperren(tx: AppDb, personId: string) {
  const [p] = await tx.select().from(person).where(eq(person.id, personId)).for("update");
  return p ?? null;
}

/**
 * Das allgemeine Gespräch: alle Nachrichten der Person ausserhalb einer Session, deren Zeilen `tx` sieht, älteste
 * zuerst. Dort schreiben nur Person und Turny.
 */
async function verlaufLesen(tx: AppDb): Promise<Nachricht[]> {
  const zeilen = await tx
    .select({
      id: nachricht.id,
      rolle: nachricht.rolle,
      text: nachricht.text,
      zeitpunkt: nachricht.zeitpunkt,
      arbeitsschritte: nachricht.arbeitsschritte,
    })
    .from(nachricht)
    .where(isNull(nachricht.sessionId))
    .orderBy(asc(nachricht.nr));
  return zeilen.map(({ arbeitsschritte, ...n }) => ({
    ...n,
    rolle: rolleSchema.parse(n.rolle),
    zeitpunkt: n.zeitpunkt.toISOString(),
    ...(arbeitsschritte.length > 0 ? { arbeitsschritte } : {}),
  }));
}

async function nachrichtSpeichern(
  tx: AppDb,
  personId: string,
  rolle: Nachricht["rolle"],
  text: string,
  arbeitsschritte: Arbeitsschritt[] = [],
): Promise<Nachricht> {
  const [n] = await tx
    .insert(nachricht)
    .values({ personId, rolle, text, arbeitsschritte })
    .returning({ id: nachricht.id, text: nachricht.text, zeitpunkt: nachricht.zeitpunkt });
  if (!n) throw new Error("Nachricht nicht gespeichert");
  return { ...n, rolle, zeitpunkt: n.zeitpunkt.toISOString() };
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
  dienstschluessel,
  umschreiber = deepgramErstellen({ schluessel: null }),
  fundstellen = entscheiderMitLehrmodell(gateway),
  bedeutung = null,
  vorschreiber = vorschreiberErstellen({ db, gateway, bedeutung }),
  zeitzone = "Europe/Zurich",
  wochenkosten,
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
  /** Tickets 202 und 203: die eigenen Schlüssel der Person für Jev und Deepgram. Ohne sie gibt es /api/dienstschluessel nicht. */
  dienstschluessel?: Dienstschluessel;
  /** Ticket 203: Umschrift des Mikrofons über Deepgram. Ohne Angabe meldet das Mikrofon "Kein Schlüssel eingerichtet". */
  umschreiber?: Umschreiber;
  /**
   * Entscheidet bei unklarem Treffer der Quellenprüfung (Ticket 21). Ohne Angabe das Lehrmodell (Ticket 123). null: Dort
   * entscheidet die Regel des Codes, ohne Modell.
   */
  fundstellen?: FundstellenEntscheider | null;
  /** Ticket 86: schreibt Abfragen als Zwischenfrage voraus. null: niemand, die Zwischenfrage bietet dann keine an. */
  vorschreiber?: Vorschreiber | null;
  /** Embeddings und Reranker von Cohere für die Suche nach Bedeutung (Ticket 30). Ohne sucht die Suche nur nach Wortlaut. */
  bedeutung?: Bedeutung | null;
  /** Ticket 38: Zeitzone der Tage im Profil, dieselbe wie die Woche des Kostenlimits (KOSTENLIMIT_ZEITZONE). */
  zeitzone?: string;
  /** Ticket 38: Limit und Verbrauch der laufenden Woche für den Rest im Profil, aus `kostenlimitAusDatenbank`. */
  wochenkosten: Wochenkosten;
}) {
  const app = new Hono();

  // Prüft die Sitzung. Ohne Anmeldung 401, sonst steht die Person in `c.var.personId`.
  const angemeldet = defineMiddleware<Angemeldet>(async (c, next) => {
    const sitzung = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!sitzung) return c.json<Fehler>({ code: "nicht_angemeldet" }, 401);
    c.set("personId", sitzung.user.id);
    await next();
  });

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

  app.on(["GET", "POST"], "/api/auth/*", (c) => {
    if (!ERLAUBTE_AUTH_WEGE.has(`${c.req.method} ${c.req.path}`)) {
      return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    }
    return auth.handler(c.req.raw);
  });

  // Alle Wege unter /api ausser /api/auth verlangen eine Anmeldung.
  const geschuetzt = new Hono<Angemeldet>().use(angemeldet);

  geschuetzt.get("/ich", async (c) => {
    const ich = await alsPerson(db, c.var.personId, (tx) => ichLesen(tx, c.var.personId));
    if (!ich) return c.json<Fehler>({ code: "nicht_angemeldet" }, 401);
    return c.json<Ich>(ich);
  });

  // Einstellungen der Person ändern, etwa "Dein Hintergrund", das Lernzeitziel (Ticket 38) und das Fenster "Einstellungen" (Ticket 40).
  geschuetzt.patch("/ich", async (c) => {
    const { personId } = c.var;
    const eingabe = ichAendernSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const ich = await alsPerson(db, personId, async (tx) => {
      const { lernzeitziel, ...rest } = eingabe.data;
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

  // "Konto löschen" in den Einstellungen (Ticket 40), nur mit dem Passwort der Person (Ticket 165).
  geschuetzt.delete("/konto", async (c) => {
    const eingabe = kontoLoeschenSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const ergebnis = await kontoLoeschen(auth, dokumente, c.var.personId, eingabe.data.passwort);
    if (ergebnis === "falsches_passwort") return c.json<Fehler>({ code: ergebnis }, 403);
    return c.body(null, 204);
  });

  geschuetzt.post("/erster-login", async (c) => {
    const { personId } = c.var;
    const eingabe = ersterLoginSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const { neuesPasswort, sprache } = eingabe.data;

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
    const eingabe = zustimmungNachholenSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const { arten, sprache } = eingabe.data;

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

  geschuetzt.get("/turny/verlauf", async (c) => {
    const verlauf = await alsPerson(db, c.var.personId, verlaufLesen);
    return c.json<Nachricht[]>(verlauf);
  });

  // Die Person schreibt, Turny antwortet als SSE-Stream, Stück für Stück.
  // Ihre Nachricht ist gespeichert, bevor das Modell gerufen wird. Turnys Antwort, sobald sie ganz ist.
  geschuetzt.post("/turny", async (c) => {
    const { personId } = c.var;
    const eingabe = turnyEingabeSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);

    const auftrag = await alsPerson(db, personId, async (tx) => {
      const [p] = await tx.select({ sprache: person.sprache, ...ART_SPALTEN }).from(person).where(eq(person.id, personId));
      await nachrichtSpeichern(tx, personId, "person", eingabe.data.text);
      return turnyAuftrag(personId, p?.sprache ?? "de", p ?? SACHLICH, await verlaufLesen(tx));
    });

    // Kostenlimit erreicht: Turny pausiert bis zur nächsten Woche (S11 Nr. 5). Kein Fehler, sondern eine Meldung.
    return turnyAntwort(c, gateway, {
      fehlerText: "Turny konnte nicht antworten",
      arbeit: async ({ anlauf, arbeitsschritte }) => {
        const text = await anlauf(auftrag);
        return alsPerson(db, personId, (tx) => nachrichtSpeichern(tx, personId, "turny", text, arbeitsschritte()));
      },
    });
  });

  // Schritte 1 und 2 von "Neues Thema": Name, Zweck und Rahmen.
  geschuetzt.post("/themen", async (c) => {
    const { personId } = c.var;
    const eingabe = themaAnlegenSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const { name, ordnerId, zweck, rahmen } = eingabe.data;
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
      return { ordner: alleOrdner, themen };
    });
    return c.json<ThemenUebersicht>(uebersicht);
  });

  // Verschiebt ein Thema in einen Ordner oder, mit `ordnerId` null, aus dem Ordner, und ändert Felder des Rahmens.
  geschuetzt.patch("/themen/:id", async (c) => {
    const id = idAusPfad(c);
    if (!id) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const eingabe = themaAendernSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    // Drizzle lässt Felder mit undefined beim Ändern weg. So ändert sich nur, was die Anfrage nennt.
    const aenderung = { ordnerId: eingabe.data.ordnerId, rahmenAn: eingabe.data.rahmenAn, ...eingabe.data.rahmen };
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
    const id = idAusPfad(c);
    if (!id) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const gefunden = await alsPerson(db, c.var.personId, async (tx) => {
      const [zeile] = await tx.select().from(thema).where(eq(thema.id, id));
      return zeile ? themaAusZeile(zeile) : null;
    });
    if (!gefunden) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Thema>(gefunden);
  });

  geschuetzt.route("/", termineRouten(db));
  geschuetzt.route("/", todosRouten(db));
  geschuetzt.route("/", dokumentRouten({ db, ...dokumente }));
  geschuetzt.route("/", lernzielRouten({ db, gateway, guenstig, bedeutung }));
  geschuetzt.route("/", lernzielplanRouten(db));
  geschuetzt.route("/", karteikartenRouten({ db, gateway }));
  geschuetzt.route("/", lesezeichenRouten(db));
  geschuetzt.route("/", wiederholenRouten(db));
  geschuetzt.route("/", fehlerRouten(db));
  geschuetzt.route("/", attrappenRouten(db));
  geschuetzt.route("/", vorbilderRouten(db));
  geschuetzt.route("/", freundeRouten({ db, zeitzone }));
  geschuetzt.route("/", challengeRouten({ db, zeitzone }));
  geschuetzt.route("/", aktivitaetRouten(db));
  geschuetzt.route("/", profilRouten({ db, zeitzone, wochenkosten }));
  geschuetzt.route("/", markierungRouten(db));
  geschuetzt.route("/", notizRouten({ db, ablage: dokumente.ablage }));
  geschuetzt.route("/", linkRouten(db));
  geschuetzt.route("/", ordnerRouten({ db, ablage: dokumente.ablage }));
  geschuetzt.route("/", exportRouten({ db, ablage: dokumente.ablage, eigenerSchluessel, dienstschluessel }));
  geschuetzt.route("/", skizzenRouten(db));
  geschuetzt.route("/", inhalteRouten(db));
  geschuetzt.route("/", diagrammeRouten(db));
  geschuetzt.route("/", papierkorbRouten({ db, ablage: dokumente.ablage }));
  geschuetzt.route("/", sessionRouten({ db }));
  geschuetzt.route("/", planRouten({ db, gateway }));
  // Ticket 28: Die Mitschrift schreibt das günstige Modell, auf "In die Mitschrift" und nach einer Bewertung.
  const mitschreiber = mitschreiberErstellen({ db, guenstig });
  geschuetzt.route("/", schrittRouten({ db, gateway, entscheider, fundstellen, mitschreiber, vorschreiber, bedeutung }));
  geschuetzt.route("/", mitschriftRouten({ db, mitschreiber }));
  geschuetzt.route("/", abschlussRouten({ db, gateway }));
  geschuetzt.route("/", umschriftRouten({ umschreiber }));
  geschuetzt.route("/", sucheRouten(db, bedeutung));
  geschuetzt.route("/", zwischenfrageRouten({ db, vorschreiber }));
  geschuetzt.route("/", meldungenRouten({ db }));
  if (modellwahl) geschuetzt.route("/", administratorRouten({ db, modellwahl }));
  if (eigenerSchluessel) geschuetzt.route("/", modellzugangRouten(eigenerSchluessel));
  if (dienstschluessel) geschuetzt.route("/", dienstschluesselRouten(dienstschluessel));

  app.route("/api", geschuetzt);
  return app;
}
