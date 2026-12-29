import { ausschnittKuerzen, zeilenBereich } from "../shared/seitentext";
import { stelleAufSeite } from "../server/dokumente/belegstelle";
import { AUSZUEGE, auszugDateiname } from "../shared/probe-pdfs";
import {
  dokumentInhaltSchema,
  sessionSchema,
  ZUSAMMENFASSEN_AB_MAX,
  themaSchema,
  type DokumentInhalt,
  type Ich,
  type Session,
  type Profil,
  type Sprache,
  type Thema,
  type TurnyEreignis,
  type Vorgangsstand,
  type Weitermachen,
  type ThemenUebersicht,
} from "../shared/schemas";
import { URHEBER, type BetreiberAntwort } from "../shared/betreiber";
import { TEXTE } from "./texte";
import { WEGE, type Antworten, type Antwortart, type Aufnahme } from "./aufnahme";

/**
 * Ticket 497: der Nachbau des Servers für das Schaufenster. Er beantwortet die Anfragen der Oberfläche im Browser aus der
 * Aufnahme (`scripts/schaufenster/aufnehmen.ts`). Lesende Anfragen kommen aus dem aufgenommenen Stand, schreibende führen
 * zum nächsten Stand. Was die Aufnahme nicht kennt, ist im Schaufenster nicht verfügbar.
 */

/** Wo die Person steht. Bleibt im Browser-Tab, damit das Neuladen und der Wechsel der Sprache nichts verlieren. */
export interface Lage {
  /** Name des Stands in der Aufnahme. */
  stand: string;
  /** Wann die Person begonnen hat. Darauf verschiebt der Nachbau die Zeiten der Aufnahme. */
  beginn: number;
  /** Der Name, den die Person ihrem Thema gab. */
  thema: string | null;
  /** Die Sicherheit je Antwort, wie die Person sie am Regler einstellte. */
  sicherheiten: (number | null)[];
  /** Geänderte Einstellungen. */
  ich: Partial<Ich>;
}

export const LAGE_AM_ANFANG = (jetzt: number): Lage => ({ stand: "leer", beginn: jetzt, thema: null, sicherheiten: [], ich: {} });

/** Warum eine Anfrage nicht geht. */
export type Ablehnung = "nichtVerfuegbar" | "keineDateien" | "nurEinThema" | "weissNicht" | "ende" | "zuFrueh";

export interface Umgebung {
  sprache: Sprache;
  aufnahme: Aufnahme;
  antworten: Antworten;
  lage: Lage;
  merken: (lage: Lage) => void;
  hinweis: (was: Ablehnung | "nurBrotLagern") => void;
  /** Die Person stellt in den Einstellungen die Sprache um. */
  spracheWechseln: (sprache: Sprache) => void;
  pdf: (auszugId: string) => Uint8Array<ArrayBuffer>;
  /** Pause zwischen zwei Stücken von Turnys Text, in Millisekunden. */
  takt: number;
}

type Nachricht = { rolle: string; sicherheit?: number | null; text: string; fundstellen?: { urteil: string; stelle: unknown }[] };
type Gespraech = { nachrichten: Nachricht[] } & Record<string, unknown>;

const ZEITPUNKT = /"(\d{4}-\d{2}-\d{2})(T[\d:.]+(?:Z|[+-]\d{2}:\d{2}))?"/g;
/** Anfragen, die von selbst kommen und keine Antwort brauchen. */
const STILL = /\/(aktivitaet|zusammenhang|nachfrage|unterbrechen|weitermachen|befinden|abmelden|bildschirm|geoeffnet)$/;

const ORDNER_ID = "00000000-0000-4000-8000-000000000527";

export class Nachbau {
  constructor(private readonly u: Umgebung) {}

  /** Wann Turnys letzte Antwort zu Ende war. 0, solange eine läuft. */
  private ende = 1;

  /** Ob Turny fertig ist und die App seine Antwort fertig gezeichnet hat. Danach schliesst sie keinen Beleg mehr. */
  get ruhig(): boolean {
    return this.ende > 0 && Date.now() - this.ende > 800;
  }

  get stand(): string {
    return this.u.lage.stand;
  }

  /** Ob die Session abgeschlossen ist. Dann führt das Schaufenster zur Übersicht. */
  get abgeschlossen(): boolean {
    return /^s[rhw]*!!!!$/.test(this.stand);
  }

  /** Der Weg der bisherigen Antworten, etwa "wh". null ausserhalb des Gesprächs, auch nach "Abschliessen". */
  get weg(): string | null {
    return /^s[rhw]*$/.test(this.stand) ? this.stand.slice(1) : null;
  }

  /** Was die Person auf Turnys offene Frage antworten kann. Leer, wenn das aufgezeichnete Gespräch hier endet. */
  private get moeglich(): readonly Antwortart[] {
    return WEGE[this.weg ?? "-"] ?? [];
  }

  /** Ob auf die offene Frage nur "Weiss nicht" vorgesehen ist. */
  get nurWeissNicht(): boolean {
    return this.moeglich.length === 1 && this.moeglich[0] === "w";
  }

  /** Die vorbereitete Antwort auf Turnys offene Frage. */
  get bereit(): string | null {
    return this.moeglich.includes("h") ? (this.u.antworten[this.weg ?? ""] ?? null) : null;
  }

  /** Geht zurück auf den letzten Stand, den die Aufnahme kennt. */
  standPruefen(): void {
    let { stand } = this.u.lage;
    while (stand.length > 1 && !this.u.aufnahme.staende[stand]) stand = stand.slice(0, -1);
    this.setzen({ stand });
  }

  private get session(): Session {
    return sessionSchema.parse(this.wert("session", "plan"));
  }

  private get themaId(): string {
    return themaSchema.parse(this.wert("thema")).id;
  }

  /** Das JSON eines aufgenommenen Schritts, der letzte vorhandene Name zählt. */
  private wert(...namen: string[]): unknown {
    for (const name of [...namen].reverse()) {
      const schritt = this.u.aufnahme.schritte[name];
      if (schritt && "json" in schritt) return schritt.json;
    }
    throw new Error(`Schritt ${namen.join(", ")} fehlt in der Aufnahme`);
  }

  private setzen(aenderung: Partial<Lage>): void {
    Object.assign(this.u.lage, aenderung);
    this.u.merken(this.u.lage);
  }

  /** Verschiebt die Zeiten der Aufnahme auf heute und setzt den Namen ein, den die Person ihrem Thema gab. */
  private anpassen(wert: unknown): unknown {
    const versatz = this.u.lage.beginn - Date.parse(this.u.aufnahme.zeit);
    let text = JSON.stringify(wert).replace(ZEITPUNKT, (_, tag: string, zeit: string | undefined) => {
      const neu = new Date(Date.parse(tag + (zeit ?? "T12:00:00Z")) + versatz).toISOString();
      return JSON.stringify(zeit === undefined ? neu.slice(0, 10) : neu);
    });
    const name = this.u.lage.thema;
    if (name !== null) text = text.replaceAll(JSON.stringify(themaSchema.parse(this.wert("thema")).name), JSON.stringify(name));
    return JSON.parse(text) as unknown;
  }

  /** Beantwortet eine Anfrage an `/api/…`. */
  async beantworten(methode: string, adresse: string, inhalt: unknown): Promise<Response> {
    const url = new URL(adresse, "http://schaufenster");
    const pfad = url.pathname;
    if (methode === "GET") return this.lesen(pfad, url.searchParams);
    if (STILL.test(pfad)) return new Response(null, { status: 204 });
    if (methode === "PATCH" && pfad === "/api/ich") return this.einstellen(inhalt as Partial<Ich>);
    if (methode === "POST") {
      if (pfad === "/api/themen") return this.themaAnlegen(inhalt as Partial<Thema>);
      if (pfad === "/api/sessions") return this.sessionStarten(inhalt as { dokumentIds?: string[] });
      const themaTeil = pfad.startsWith(`/api/themen/${this.u.lage.stand === "leer" ? "-" : this.themaId}/`) ? pfad.split("/").slice(4).join("/") : null;
      if (themaTeil === "probe-pdfs") return this.json(this.wert("probe-pdfs"), 201);
      if (themaTeil === "lernziele/vorschlag") return this.json(await this.spaeter(this.wert("vorschlag"), 900));
      if (themaTeil === "lernziele" && this.stand === "thema") return this.json(this.wert("lernziele"), 201);
      if (themaTeil === "kurzbeschreibung") return this.lesen(`/api/themen/${this.themaId}`, new URLSearchParams());
      if (themaTeil === "dokumente") return this.ablehnen("keineDateien");
      if (this.stand.startsWith("s") && pfad.startsWith(`/api/sessions/${this.session.id}/`)) return this.imGespraech(pfad.split("/").slice(4).join("/"), inhalt);
    }
    return this.ablehnen("nichtVerfuegbar");
  }

  private async spaeter<T>(wert: T, ms: number): Promise<T> {
    if (this.u.takt > 0) await new Promise((r) => setTimeout(r, ms));
    return wert;
  }

  private json(wert: unknown, status = 200): Response {
    return new Response(JSON.stringify(this.anpassen(wert)), { status, headers: { "content-type": "application/json" } });
  }

  private ablehnen(was: Ablehnung): Response {
    this.u.hinweis(was);
    return new Response(JSON.stringify({ code: "ungueltige_wahl" }), { status: 422, headers: { "content-type": "application/json" } });
  }

  private einstellen(neu: Partial<Ich>): Promise<Response> | Response {
    const { sprache, ...rest } = neu;
    if (sprache && sprache !== this.u.sprache) this.u.spracheWechseln(sprache);
    this.setzen({ ich: { ...this.u.lage.ich, ...rest } });
    return this.lesen("/api/ich", new URLSearchParams());
  }

  private themaAnlegen(eingabe: Partial<Thema>): Response {
    if (this.stand !== "leer") return this.ablehnen("nurEinThema");
    this.setzen({ stand: "thema", thema: eingabe.name?.trim() ?? null });
    return this.json({ ...themaSchema.parse(this.wert("thema")), ...(eingabe.zweck ? { zweck: eingabe.zweck } : {}) }, 201);
  }

  private sessionStarten(eingabe: { dokumentIds?: string[] }): Response {
    if (this.stand !== "thema") return this.ablehnen("nichtVerfuegbar");
    const session = this.session;
    if (eingabe.dokumentIds?.join() !== session.dokumentIds.join()) this.u.hinweis("nurBrotLagern");
    this.setzen({ stand: "s" });
    return this.json(this.wert("session"), 201);
  }

  private imGespraech(was: string, inhalt: unknown): Response {
    const stand = this.stand;
    if (was === "plan") return this.json(this.wert("plan"));
    if (was === "turny") {
      const { text, sicherheit } = inhalt as { text: string; sicherheit: number | null };
      const art: Antwortart = sicherheit === null ? "w" : "h";
      if (!this.moeglich.includes(art) || (art === "h" && text.trim() !== this.bereit)) return this.ablehnen(this.nurWeissNicht ? "weissNicht" : "ende");
      this.setzen({ sicherheiten: [...this.u.lage.sicherheiten, sicherheit] });
      return this.stromNach(stand + art);
    }
    // Ticket 515, entschieden am 26.12.2026 vom Gründer: Nach "Abschliessen" geht es gleich zur Übersicht. Die letzte Frage,
    // die Nacherzählung und die Reibungsfrage gelten als übersprungen, der Stand springt auf "!!!!".
    if (was === "abschliessen" && this.weg !== null) {
      if (!this.abschluss) return this.ablehnen("zuFrueh");
      const antwort = this.stromNach(`${stand}!`);
      this.setzen({ stand: `${stand}!!!!` });
      return antwort;
    }
    return this.ablehnen("nichtVerfuegbar");
  }

  /** Ob die Aufnahme das Abschliessen an dieser Stelle kennt. */
  get abschluss(): boolean {
    return this.u.aufnahme.schritte[`${this.stand}!`] !== undefined;
  }

  private stromNach(ziel: string): Response {
    const schritt = this.u.aufnahme.schritte[ziel];
    if (!schritt || !("ereignisse" in schritt)) return this.ablehnen("nichtVerfuegbar");
    this.setzen({ stand: ziel });
    return this.strom(schritt.ereignisse);
  }

  /** Turnys Antwort als Stream, Stück für Stück wie vom echten Server. */
  private strom(ereignisse: TurnyEreignis[]): Response {
    const kodierer = new TextEncoder();
    const { takt } = this.u;
    const fertig = () => {
      this.ende = Date.now();
    };
    this.ende = 0;
    const zeilen = ereignisse.map((e) => `event: ${e.art}\ndata: ${JSON.stringify(this.anpassen(e))}\n\n`);
    let zu = false;
    const body = new ReadableStream<Uint8Array>({
      async start(steuerung) {
        if (takt > 0) await new Promise((r) => setTimeout(r, takt * 15));
        for (const zeile of zeilen) {
          if (zu) return;
          steuerung.enqueue(kodierer.encode(zeile));
          if (takt > 0) await new Promise((r) => setTimeout(r, takt));
        }
        steuerung.close();
        fertig();
      },
      cancel() {
        zu = true;
        fertig();
      },
    });
    return new Response(body, { headers: { "content-type": "text/event-stream" } });
  }

  private lesen(pfad: string, abfrage: URLSearchParams): Response {
    const { lage, aufnahme } = this.u;
    const datei = /^\/api\/dokumente\/([^/]+)\/datei$/.exec(pfad);
    if (datei) {
      const pdf = this.datei(datei[1] ?? "");
      return pdf ? new Response(pdf, { headers: { "content-type": "application/pdf", "content-length": String(pdf.byteLength) } }) : this.ablehnen("nichtVerfuegbar");
    }
    const ausschnitt = /^\/api\/dokumente\/([^/]+)\/ausschnitt$/.exec(pfad);
    if (ausschnitt) return this.ausschnitt(ausschnitt[1] ?? "", abfrage);
    if (pfad === "/api/ich") return this.json(this.ich());
    if (pfad === "/api/betreiber") return this.json({ betreiber: URHEBER } satisfies BetreiberAntwort);
    if (pfad === "/api/weitermachen") return this.json(this.weitermachen());
    if (pfad === "/api/aktivitaet") return this.json({ minuten: [] });
    if (pfad === "/api/modellzugang") {
      return this.json({ verfuegbar: false, stand: { modus: "turned" }, auswahl: { gut: [], guenstig: [] }, standard: null, claudeCode: null, chatgpt: null, lokal: null });
    }
    if (pfad === "/api/dienstschluessel") {
      const keiner = { typesafe: false, deepgram: false, tavily: false, mistral: false, cohere: false };
      return this.json({ verfuegbar: keiner, vorgabe: keiner, typesafe: null, deepgram: null, tavily: null, mistral: null, cohere: null });
    }
    if (pfad === "/api/mikrofon") return this.json({ weg: "deepgram", modell: null, rechner: null });
    // Ticket 650: Im Schaufenster läuft nichts auf einem Server weiter.
    if (pfad === "/api/vorgaenge") return this.json({ art: "keiner" } satisfies Vorgangsstand);
    if (pfad.endsWith("/zwischenfrage")) return new Response(null, { status: 204 });
    if (/^\/api\/sessions\/[^/]+\/gespraech$/.test(pfad)) {
      const g = this.gespraech(pfad);
      return g ? this.json(g) : this.ablehnen("nichtVerfuegbar");
    }
    // Ticket 582: Die Aufnahme ist älter als das Tagebuch. Leer zeigt die Seitenleiste 0 statt einer Meldung.
    if (pfad === "/api/inhalte/tagebuch") return this.json([]);
    const stand = aufnahme.staende[lage.stand] ?? {};
    if (!(pfad in stand)) return this.ablehnen("nichtVerfuegbar");
    // Ticket 661: jünger als die Aufnahme. Das aufgenommene Konto hat noch kein Ziel gewählt und nichts geplant.
    if (pfad === "/api/profil") {
      return this.json({ ...(stand[pfad] as Profil), zielWahl: null, plan: null, nachholen: false } satisfies Profil);
    }
    // Ticket 527: Das Thema liegt in einem Beispielordner, damit die Seitenleiste zeigt, wie Ordner in der App aussehen.
    if (lage.stand !== "leer" && pfad === "/api/themen") {
      const { themen } = stand[pfad] as ThemenUebersicht;
      const ordner = { id: ORDNER_ID, name: TEXTE[this.u.sprache].ordner, oberordnerId: null };
      return this.json({ ordner: [ordner], themen: themen.map((t) => ({ ...t, ordnerId: ORDNER_ID })) } satisfies ThemenUebersicht);
    }
    if (pfad === `/api/themen/${this.themaId}`) return this.json({ ...themaSchema.parse(stand[pfad]), ordnerId: ORDNER_ID });
    return this.json(stand[pfad]);
  }

  private ich(): Ich {
    return {
      ...(this.u.aufnahme.staende.leer?.["/api/ich"] as Ich),
      // Das aufgenommene Konto verwaltet Turned. Wer das Schaufenster ansieht, soll sehen, was Lernende sehen.
      administrator: false,
      verwaltungAnzeigen: true,
      // Diese zwei fragen von selbst nach, darauf hat die Aufnahme keine Antwort.
      zwischenfrage: false,
      nachfrageBeiStille: false,
      // Tickets 562 und 634: jünger als die Aufnahme.
      mistralOcr: true,
      zusammenfassenAb: ZUSAMMENFASSEN_AB_MAX,
      ...this.u.lage.ich,
    };
  }

  /** Das Gespräch mit der Sicherheit, die die Person wählte. */
  private gespraech(pfad: string): Gespraech | null {
    const { lage, aufnahme } = this.u;
    const roh = aufnahme.staende[lage.stand]?.[pfad] as Gespraech | undefined;
    if (!roh) return null;
    let nr = 0;
    return {
      ...roh,
      nachrichten: roh.nachrichten.map((n) => {
        if (n.rolle !== "person") return n;
        if (nr >= lage.sicherheiten.length) return n;
        return { ...n, sicherheit: lage.sicherheiten[nr++] ?? null };
      }),
    };
  }

  /** Eine begonnene Session steht auf der Übersicht zum Weitermachen, damit die Person zurückfindet. */
  private weitermachen(): Weitermachen {
    if (!/^s[rhw]*!{0,3}$/.test(this.stand)) return [];
    const s = this.session;
    const zeit = this.u.aufnahme.zeit;
    return [
      { id: s.id, themaId: s.themaId, name: s.name, schritteErledigt: 0, schritte: 1, tiefe: s.tiefe, zweck: "beides", pruefungInTagen: null, zuletztGelernt: zeit, angelegtAm: zeit },
    ];
  }

  private dokument(id: string): DokumentInhalt | null {
    const gelesen = dokumentInhaltSchema.safeParse(this.u.aufnahme.staende.thema?.[`/api/dokumente/${id}`]);
    return gelesen.success ? gelesen.data : null;
  }

  datei(dokumentId: string): Uint8Array<ArrayBuffer> | null {
    const name = this.dokument(dokumentId)?.dokument.dateiname;
    const auszug = AUSZUEGE.find((a) => auszugDateiname(a, "de") === name || auszugDateiname(a, "en") === name);
    return auszug ? this.u.pdf(auszug.id) : null;
  }

  /** Wie `GET /dokumente/:id/ausschnitt` auf dem Server. */
  private ausschnitt(dokumentId: string, abfrage: URLSearchParams): Response {
    const text = this.dokument(dokumentId)?.seiten.find((s) => s.nr === Number(abfrage.get("seite")))?.text;
    if (text === undefined) return new Response("{}", { status: 404 });
    const zeilen = abfrage.get("zeilen");
    if (zeilen === null) return this.json(stelleAufSeite(text, abfrage.get("zitat") ?? "", abfrage.get("aussage") ?? ""));
    const [von = Number.NaN, bis = von] = zeilen.split("-").map(Number);
    const bereich = zeilenBereich(text, { von, bis });
    return bereich ? this.json({ ausschnitt: ausschnittKuerzen(text.slice(bereich.von, bereich.bis)), bereich }) : new Response("{}", { status: 404 });
  }
}
