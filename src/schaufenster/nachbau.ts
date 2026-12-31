import { ausschnittKuerzen, zeilenBereich } from "../shared/seitentext";
import { stelleAufSeite } from "../server/dokumente/belegstelle";
import { AUSZUEGE, auszugDateiname } from "../shared/probe-pdfs";
import {
  dokumentInhaltSchema,
  sessionSchema,
  ZUSAMMENFASSEN_AB_MAX,
  lernzieleSpeichernSchema,
  ordnerAendernSchema,
  ordnerAnlegenSchema,
  terminAnlegenSchema,
  terminSchema,
  themaAendernSchema,
  themaAnlegenSchema,
  themaSchema,
  type Dokument,
  type DokumentInhalt,
  type Ich,
  type Lernziel,
  type Session,
  type Profil,
  type Sprache,
  type Termin,
  type Thema,
  type ThemaAendern,
  type Themenkarte,
  type ThemenOrdner,
  type TurnyEreignis,
  type EvidenzStand,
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

/** Ticket 688: ein Ordner der Person. `themaId` null: ein gewöhnlicher Ordner, sonst einer innerhalb dieses Themas. */
type EigenerOrdner = Omit<ThemenOrdner, "themaId"> & { themaId: string | null };

/** Ticket 688: ein Thema, das nicht aus der Aufnahme kommt. `probe`: Die Beispiel-PDFs liegen darin. */
interface EigenesThema {
  thema: Thema;
  lernziele: Lernziel[];
  probe: boolean;
}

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
  /** Ticket 688: was die Person selbst anlegt und ändert. Es bleibt in diesem Tab. */
  ordner: EigenerOrdner[];
  eigene: EigenesThema[];
  termine: Termin[];
  /** Was die Person am aufgenommenen Thema änderte, ohne den Namen. */
  themaAenderung: Partial<Thema>;
  /** Ob die Beispiel-PDFs unter "Nicht zugeordnet" liegen. */
  probeLose: boolean;
}

export const LAGE_AM_ANFANG = (jetzt: number): Lage => ({
  stand: "leer",
  beginn: jetzt,
  thema: null,
  sicherheiten: [],
  ich: {},
  ordner: [],
  eigene: [],
  termine: [],
  themaAenderung: {},
  probeLose: false,
});

/** Warum eine Anfrage nicht geht. */
export type Ablehnung = "nichtVerfuegbar" | "keineDateien" | "keinVorschlag" | "weissNicht" | "ende" | "zuFrueh";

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

/** Der Beispielordner aus Ticket 527. Ohne Namen heisst er wie im Wörterbuch, so folgt er der Sprache. */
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

  /** Eine Antwort aus Eigenem. `anpassen` würde darin Daten verschieben und Namen ersetzen. */
  private eigenes(wert: unknown, status = 200): Response {
    return new Response(JSON.stringify(wert), { status, headers: { "content-type": "application/json" } });
  }

  /** Beantwortet eine Anfrage an `/api/…`. */
  async beantworten(methode: string, adresse: string, inhalt: unknown): Promise<Response> {
    const url = new URL(adresse, "http://schaufenster");
    const pfad = url.pathname;
    if (methode === "GET") return this.lesen(pfad, url.searchParams);
    if (STILL.test(pfad)) return new Response(null, { status: 204 });
    if (methode === "PATCH" && pfad === "/api/ich") return this.einstellen(inhalt as Partial<Ich>);
    const [, bereich, id = "", ...rest] = pfad.split("/").slice(1);
    const teil = rest.join("/");
    if (bereich === "ordner") return this.ordnerSchreiben(methode, id, teil, inhalt);
    if (bereich === "termine") return this.terminSchreiben(methode, id, teil, inhalt);
    if (bereich === "themen" && id !== "") {
      const eigenes = this.u.lage.eigene.find((e) => e.thema.id === id);
      if (eigenes) return this.imEigenenThema(methode, eigenes, teil, inhalt);
      if (this.stand === "leer" || id !== this.themaId) return this.ablehnen("nichtVerfuegbar");
      if (methode === "PATCH" && teil === "") return this.themaAendern(inhalt);
      if (methode === "DELETE" && teil === "") {
        this.setzen({ stand: "leer", thema: null, themaAenderung: {}, sicherheiten: [], termine: this.u.lage.termine.filter((t) => t.themaId !== id) });
        return new Response(null, { status: 204 });
      }
    }
    if (methode === "POST") {
      if (pfad === "/api/themen") return this.themaAnlegen(inhalt);
      if (pfad === "/api/sessions") return this.sessionStarten(inhalt as { dokumentIds?: string[] });
      if (pfad === "/api/probe-pdfs") {
        this.setzen({ probeLose: true });
        return this.eigenes(this.probePdfs(null), 201);
      }
      if (pfad === "/api/lernziele/vorschlag") {
        return (inhalt as { dokumentIds?: string[] }).dokumentIds?.length ? this.json(await this.spaeter(this.wert("vorschlag"), 900)) : this.ablehnen("keinVorschlag");
      }
      const themaTeil = bereich === "themen" ? teil : null;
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

  /**
   * Ticket 688: Jedes Thema beginnt als eigenes. Liegt es zuerst da und kommen die Beispiel-PDFs hinein, übernimmt die
   * Aufnahme. Darum trägt es schon ihre ID.
   */
  private themaAnlegen(eingabe: unknown): Response {
    const { lage } = this.u;
    const frei = this.stand === "leer" && !lage.eigene.some((e) => e.thema.id === this.themaId);
    const angaben = themaAnlegenSchema.parse(eingabe);
    const ordnerId = angaben.ordnerId ?? (frei && lage.eigene.length === 0 ? this.beispielordner() : null);
    const thema: Thema = { ...themaSchema.parse(this.wert("thema")), ...angaben, ordnerId, id: frei ? this.themaId : crypto.randomUUID() };
    this.setzen({ eigene: [...lage.eigene, { thema, lernziele: [], probe: false }] });
    return this.eigenes(thema, 201);
  }

  /** Ticket 527: Das erste Thema liegt in einem Beispielordner, damit die Seitenleiste zeigt, wie Ordner aussehen. */
  private beispielordner(): string {
    if (!this.u.lage.ordner.some((o) => o.id === ORDNER_ID)) {
      this.setzen({ ordner: [...this.u.lage.ordner, { id: ORDNER_ID, name: "", oberordnerId: null, themaId: null }] });
    }
    return ORDNER_ID;
  }

  /** Das eigene Thema wird zum aufgenommenen, mit Name, Ordner und Rahmen, wie die Person sie wählte. */
  private uebernehmen(eigenes: EigenesThema, stand: string): void {
    const { zweck, rahmen, ordnerId, fachzeichen } = eigenes.thema;
    this.setzen({
      stand,
      thema: eigenes.thema.name,
      themaAenderung: { zweck, rahmen, ordnerId, fachzeichen },
      eigene: this.u.lage.eigene.filter((e) => e !== eigenes),
    });
  }

  private themaGeaendert(thema: Thema, inhalt: unknown): Thema {
    const { rahmen, ...rest }: ThemaAendern = themaAendernSchema.parse(inhalt);
    return themaSchema.parse({ ...thema, ...rest, rahmen: { ...thema.rahmen, ...rahmen } });
  }

  private themaAendern(inhalt: unknown): Response {
    const neu = this.themaGeaendert(this.aufgenommenesThema(), inhalt);
    this.setzen({ thema: neu.name, themaAenderung: neu });
    return this.eigenes(this.aufgenommenesThema());
  }

  private aufgenommenesThema(): Thema {
    const { lage, aufnahme } = this.u;
    const thema = themaSchema.parse(aufnahme.staende[lage.stand]?.[`/api/themen/${this.themaId}`] ?? this.wert("thema"));
    return { ...thema, ordnerId: null, ...lage.themaAenderung, name: lage.thema ?? thema.name };
  }

  private probePdfs(themaId: string | null): Dokument[] {
    return (this.wert("probe-pdfs") as Dokument[]).map((d) => ({ ...d, themaId }));
  }

  private async imEigenenThema(methode: string, eigenes: EigenesThema, teil: string, inhalt: unknown): Promise<Response> {
    const { lage } = this.u;
    const { id } = eigenes.thema;
    const ersetzen = (neu: Partial<EigenesThema>) => {
      this.setzen({ eigene: lage.eigene.map((e) => (e === eigenes ? { ...e, ...neu } : e)) });
    };
    const weg = `${methode} ${teil}`;
    if (weg === "PATCH ") {
      const thema = this.themaGeaendert(eigenes.thema, inhalt);
      ersetzen({ thema });
      return this.eigenes(thema);
    }
    if (weg === "DELETE ") {
      this.setzen({ eigene: lage.eigene.filter((e) => e !== eigenes), termine: lage.termine.filter((t) => t.themaId !== id) });
      return new Response(null, { status: 204 });
    }
    if (weg === "POST probe-pdfs") {
      if (id === this.themaId && this.stand === "leer") this.uebernehmen(eigenes, "thema");
      else ersetzen({ probe: true });
      return this.eigenes(this.probePdfs(id), 201);
    }
    if (weg === "POST lernziele/vorschlag") return eigenes.probe ? this.json(await this.spaeter(this.wert("vorschlag"), 900)) : this.ablehnen("keinVorschlag");
    if (weg === "POST lernziele") {
      const bisher = eigenes.lernziele;
      const ids = lernzieleSpeichernSchema.parse(inhalt).lernziele.map((l) => ({ ...l, id: crypto.randomUUID() }));
      const neu = ids.map((l, i): Lernziel => ({
        id: l.id,
        kurznummer: `L${String(bisher.length + i + 1)}`,
        wortlaut: l.wortlaut,
        denkstufe: l.denkstufe,
        erkennbarAn: l.erkennbarAn,
        prioritaet: l.prioritaet ?? "normal",
        stand: "open",
        ausKontextEntfernt: false,
        aufgabe: l.aufgabe ?? false,
        grundlagen: l.grundlagen.flatMap((g) => ids[g]?.id ?? []),
      }));
      ersetzen({ lernziele: [...bisher, ...neu] });
      return this.eigenes([...bisher, ...neu], 201);
    }
    if (weg === "POST kurzbeschreibung") return this.eigenes(eigenes.thema);
    return this.ablehnen(weg === "POST dokumente" ? "keineDateien" : "nichtVerfuegbar");
  }

  /** Was die App über ein eigenes Thema liest. undefined: kennt der Nachbau nicht. */
  private ausEigenemThema({ thema, lernziele, probe }: EigenesThema, teil: string): unknown {
    const antworten: Record<string, unknown> = {
      "": thema,
      sessions: [],
      "verlinkt-von": {},
      "e-learning-fassung": null,
      lernziele,
      dokumente: probe ? this.probePdfs(thema.id) : [],
      sicherheit: [],
      lernzielplan: {
        schritte: Object.fromEntries(lernziele.map((l, i) => [l.id, i + 1])),
        pfeile: lernziele.flatMap((l) => l.grundlagen.map((von) => ({ von, nach: l.id }))),
        gruppen: [],
        wieVorschlag: true,
      },
      karten: [],
      umfang: {
        sessions: 0,
        dokumente: probe ? this.probePdfs(thema.id).length : 0,
        notizen: 0,
        lernziele: lernziele.length,
        termine: this.u.lage.termine.filter((t) => t.themaId === thema.id).length,
        karteikarten: 0,
      },
      "e-learning-auswahl": { karten: [], dokumente: [] },
    };
    return antworten[teil];
  }

  private ordnerSchreiben(methode: string, id: string, teil: string, inhalt: unknown): Response {
    const { lage } = this.u;
    if (methode === "POST" && id === "") {
      const neu: EigenerOrdner = { id: crypto.randomUUID(), ...ordnerAnlegenSchema.parse(inhalt) };
      this.setzen({ ordner: [...lage.ordner, neu] });
      return this.eigenes(neu, 201);
    }
    if (methode === "PUT" && id === "reihenfolge") {
      const { ids } = inhalt as { ids: string[] };
      const platz = (o: EigenerOrdner) => (ids.includes(o.id) ? ids.indexOf(o.id) : -1);
      this.setzen({ ordner: [...lage.ordner].sort((a, b) => platz(a) - platz(b)) });
      return new Response(null, { status: 204 });
    }
    const ordner = lage.ordner.find((o) => o.id === id);
    if (!ordner || teil !== "") return this.ablehnen("nichtVerfuegbar");
    if (methode === "PATCH") {
      const { name = ordner.name, oberordnerId = ordner.oberordnerId } = ordnerAendernSchema.parse(inhalt);
      const neu = { ...ordner, name, oberordnerId };
      if (oberordnerId !== null && this.mitUnterordnern(id).has(oberordnerId)) return new Response(JSON.stringify({ code: "ordner_in_sich_selbst" }), { status: 409 });
      this.setzen({ ordner: lage.ordner.map((o) => (o === ordner ? neu : o)) });
      return this.eigenes(this.mitName(neu));
    }
    if (methode === "DELETE") {
      // Was darin liegt, geht mit. Das aufgenommene Thema trägt die Demo, es bleibt ohne Ordner stehen.
      const weg = this.mitUnterordnern(id);
      const drin = (ordnerId: string | null | undefined) => ordnerId != null && weg.has(ordnerId);
      this.setzen({
        ordner: lage.ordner.filter((o) => !weg.has(o.id)),
        eigene: lage.eigene.filter((e) => !drin(e.thema.ordnerId)),
        ...(drin(lage.themaAenderung.ordnerId) ? { themaAenderung: { ...lage.themaAenderung, ordnerId: null } } : {}),
      });
      return new Response(null, { status: 204 });
    }
    return this.ablehnen("nichtVerfuegbar");
  }

  private mitUnterordnern(id: string): Set<string> {
    const alle = new Set([id]);
    for (const wurzel of alle) for (const o of this.u.lage.ordner) if (o.oberordnerId === wurzel) alle.add(o.id);
    return alle;
  }

  private mitName(ordner: EigenerOrdner): EigenerOrdner {
    return ordner.name === "" ? { ...ordner, name: TEXTE[this.u.sprache].ordner } : ordner;
  }

  private terminSchreiben(methode: string, id: string, teil: string, inhalt: unknown): Response {
    const { termine } = this.u.lage;
    const bisher = termine.find((t) => t.id === id);
    if (methode === "POST" && teil === "erledigt" && bisher) {
      this.setzen({ termine: termine.filter((t) => t !== bisher) });
      return this.eigenes({ planungEndet: false });
    }
    if (methode === "DELETE" && bisher) {
      this.setzen({ termine: termine.filter((t) => t !== bisher) });
      return new Response(null, { status: 204 });
    }
    if ((methode === "POST" && id === "") || (methode === "PATCH" && bisher)) {
      const angaben = terminAnlegenSchema.parse(inhalt);
      const termin = terminSchema.parse({ uhrzeit: null, endeDatum: null, endeUhrzeit: null, themaId: null, ...angaben, themaName: null, id: bisher?.id ?? crypto.randomUUID() });
      this.setzen({ termine: bisher ? termine.map((t) => (t === bisher ? termin : t)) : [...termine, termin] });
      return this.eigenes(this.mitThemaname(termin), bisher ? 200 : 201);
    }
    return this.ablehnen("nichtVerfuegbar");
  }

  private mitThemaname(termin: Termin): Termin {
    return { ...termin, themaName: this.themen().find((t) => t.id === termin.themaId)?.name ?? null };
  }

  /** Alle Themen, das aufgenommene zuerst. */
  private themen(): Thema[] {
    return [...(this.stand === "leer" ? [] : [this.aufgenommenesThema()]), ...this.u.lage.eigene.map((e) => e.thema)];
  }

  /** Ticket 688: Jede neue Session ist die aufgenommene, sie beginnt dann von vorne. */
  private sessionStarten(eingabe: { dokumentIds?: string[] }): Response {
    const { lage } = this.u;
    if (this.stand !== "thema" || eingabe.dokumentIds?.join() !== this.session.dokumentIds.join()) this.u.hinweis("nurBrotLagern");
    const eigenes = lage.eigene.find((e) => e.thema.id === this.themaId);
    if (eigenes) this.uebernehmen(eigenes, "s");
    this.setzen({ stand: "s", sicherheiten: [] });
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
      return this.json({ verfuegbar: false, stand: { modus: "turned" }, auswahl: { gut: [], guenstig: [] }, claudeCode: null, chatgpt: null, lokal: null });
    }
    if (pfad === "/api/dienstschluessel") {
      const keiner = { typesafe: false, deepgram: false, tavily: false, mistral: false, cohere: false, jina: false };
      return this.json({ verfuegbar: keiner, typesafe: null, deepgram: null, tavily: null, mistral: null, cohere: null, jina: null });
    }
    if (pfad === "/api/mikrofon") return this.json({ weg: "deepgram", modell: null, rechner: null });
    // Ticket 650: Im Schaufenster läuft nichts auf einem Server weiter.
    // Ohne Server gibt es keine Suche im Web, der Reiter "Aus dem Web" fehlt (Ticket 709).
    if (pfad === "/api/evidenz") return this.json({ weg: null } satisfies EvidenzStand);
    if (pfad === "/api/vorgaenge") return this.json({ art: "keiner" } satisfies Vorgangsstand);
    const [, thema, teil = ""] = /^\/api\/themen\/([^/]+)(?:\/(.*))?$/.exec(pfad) ?? [];
    const eigenes = lage.eigene.find((e) => e.thema.id === thema);
    if (eigenes) {
      const antwort = this.ausEigenemThema(eigenes, teil);
      return antwort === undefined ? this.ablehnen("nichtVerfuegbar") : this.eigenes(antwort);
    }
    if (pfad === "/api/termine") return this.eigenes(lage.termine.map((t) => this.mitThemaname(t)));
    if (pfad === "/api/dokumente" && lage.probeLose) return this.eigenes(this.probePdfs(null));
    if (pfad.endsWith("/zwischenfrage")) return new Response(null, { status: 204 });
    if (/^\/api\/sessions\/[^/]+\/gespraech$/.test(pfad)) {
      const g = this.gespraech(pfad);
      return g ? this.json(g) : this.ablehnen("nichtVerfuegbar");
    }
    // Ticket 582: Die Aufnahme ist älter als das Tagebuch. Leer zeigt die Seitenleiste 0 statt einer Meldung.
    if (pfad === "/api/inhalte/tagebuch") return this.json([]);
    // Ticket 688: Die Beispiel-PDFs liegen auch in eigenen Themen, wenn das aufgenommene noch fehlt.
    const stand = { ...(pfad.startsWith("/api/dokumente/") ? aufnahme.staende.thema : {}), ...aufnahme.staende[lage.stand] };
    if (!(pfad in stand)) return this.ablehnen("nichtVerfuegbar");
    // Ticket 661: jünger als die Aufnahme. Das aufgenommene Konto hat noch kein Ziel gewählt und nichts geplant.
    if (pfad === "/api/profil") {
      return this.json({ ...(stand[pfad] as Profil), zielWahl: null, plan: null, nachholen: false } satisfies Profil);
    }
    if (pfad === "/api/themen") {
      const alle = lage.ordner.map((o) => this.mitName(o));
      return this.eigenes({
        ordner: alle.filter((o) => o.themaId === null),
        themenOrdner: alle.flatMap((o) => (o.themaId === null ? [] : [{ ...o, themaId: o.themaId }])),
        themen: this.themen(),
      } satisfies ThemenUebersicht);
    }
    if (pfad === "/api/themenkarten") {
      const eigene = lage.eigene.map(({ thema: t, lernziele: l }): Themenkarte => ({ id: t.id, name: t.name, lernzeitFaktor: t.lernzeitFaktor, staende: l.length > 0 ? { open: l.length } : {} }));
      return this.eigenes([...(this.anpassen(stand[pfad]) as Themenkarte[]), ...eigene]);
    }
    if (pfad === `/api/themen/${this.themaId}`) return this.eigenes(this.aufgenommenesThema());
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
