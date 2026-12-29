import type { Partiewahl, Schachzug } from "../shared/schach-formen";
import { schachAntwortSchema, type SchachAntwort, type SchachkarteEingabe } from "../shared/schemas";
import { betreiberAntwortSchema, type BetreiberAntwort } from "../shared/betreiber";
import { kontenSchema, startpasswortSchema, type Konten, type KontoAendern, type KontoAnlegen, type Startpasswort } from "../shared/schemas";
import { z } from "zod";
import {
  abrufantwortSchema,
  type Abrufantwort,
  meldungenSchema,
  beispieldokumentSchema,
  bildkriteriumVorschlagSchema,
  type Beispieldokument,
  type Beispielseite,
  type BildkriteriumVorschlag,
  meldungLeserSchema,
  meldungVorschauSchema,
  type MeldungLeser,
  type MeldungVorschau,
  type Meldung,
  type MeldungEingabe,
  type MeldungEntwicklung,
  lernzielSchema,
  themenplanSchema,
  sessionPfeileSchema,
  type SessionPfeile,
  type Themenplan,
  type Lernzielplan,
  type PfadSetzen,
  sicherheitZahlenSchema,
  type LernzielAendern,
  type SicherheitZahl,
  diagrammSchema,
  schaltplanSchema,
  type Schaltplan,
  type Diagramm,
  type KontoLoeschen,
  type TurnedZuruecksetzen,
  type BefindenEingabe,
  type ZwischenfrageAntwortEingabe,
  type ZwischenfrageAntwort,
  type ZwischenfrageBewertungEingabe,
  type Zwischenfrage,
  type ZwischenfrageErgebnis,
  zwischenfrageAntwortSchema,
  zwischenfrageErgebnisSchema,
  zwischenfrageSchema,
  skizzeImBaumSchema,
  skizzeKurzSchema,
  skizzeSchema,
  mikrofonSchema,
  umschriftSchema,
  websucheSchema,
  websucheVorschlagSchema,
  type MikrofonAendern,
  type MikrofonStand,
  type Umschrift,
  type Webfund,
  type Websuche,
  type WebsucheAnfrage,
  type WebsucheVorschlag,
  inhaltEintragSchema,
  planungSchema,
  type Planung,
  type PlanungLerntermin,
  type PlanungTeilAendern,
  type PlanungZeitAendern,
  zielGenauerSchema,
  type ZielGenauer,
  tagebuchBlattSchema,
  type TagebuchAendern,
  type TagebuchArt,
  type TagebuchBlatt,
  tagesTodosSchema,
  schritteVorschlagSchema,
  type SchritteVorschlag,
  type TagesTodos,
  type InhaltArt,
  type InhaltEintrag,
  type Skizze,
  type SkizzeImBaum,
  type SkizzeKurz,
  type SkizzeSzene,
  type Attrappe,
  type DiagrammEingabe,
  turnysZeichnungSchema,
  type TurnysZeichnung,
  type NebenfrageEingabe,
  dokumentHochgeladenSchema,
  type DokumentHochgeladen,
  belegAusschnittSchema,
  dokumentInhaltSchema,
  dokumentSchema,
  type BelegAusschnitt,
  type DokumentInhalt,
  handyfotoSchema,
  type Handyfoto,
  handykanalSchema,
  type Handykanal,
  suchergebnisSchema,
  type Suchergebnis,
  fehlerSchema,
  fehlergrundSchema,
  type Fehlergrund,
  gespraechSchema,
  type Gespraech,
  abschlussSchema,
  lernsucheSchema,
  type Lernsuche,
  themenkarteSchema,
  type Themenkarte,
  weitermachenSchema,
  type Weitermachen,
  type Abschluss,
  type NacherzaehlungEingabe,
  type ReibungEingabe,
  type GrobfrageEingabe,
  type SchrittEingabe,
  type Ueberspringen,
  type Dokument,
  type Zeitstempelformat,
  type ZeitstempelPosition,
  ichSchema,
  vorlagenSchema,
  anweisungenSchema,
  type AnweisungenStand,
  type AnweisungSchluessel,
  type GespeicherteVorlage,
  type VorlageAendern,
  profilSchema,
  gluecksradErgebnisSchema,
  type GluecksradDreh,
  type GluecksradErgebnis,
  vorbildSchema,
  vorbilderSchema,
  einladungSchema,
  einladungVorschauSchema,
  freundSchema,
  offeneEinladungSchema,
  type Einladung,
  type Freund,
  type OffeneEinladung,
  challengeSchema,
  eLearningAuswahlSchema,
  eLearningEintragSchema,
  eLearningErstelltSchema,
  eLearningGeoeffnetSchema,
  eLearningNeuerungSchema,
  eLearningVorgabeSchema,
  type ELearningFassungWahl,
  type ELearningNeueFassung,
  type ELearningNeuerung,
  type ELearningVorgabe,
  type ELearningAuswahl,
  type ELearningEintrag,
  type ELearningErstellen,
  type ELearningErstellt,
  type ELearningGeoeffnet,
  type Challenge,
  type ChallengeAendern,
  type ChallengeAnlegen,
  type Vorbild,
  type VorbildAnlegen,
  type AktivitaetMelden,
  type Lernzeitziel,
  type ZielWahl,
  type Profil,
  ordnerSchema,
  terminErledigtSchema,
  terminSchema,
  externeKalenderSchema,
  themaSchema,
  themenUebersichtSchema,
  type Ordner,
  type OrdnerReihenfolge,
  type LeisteReihenfolge,
  type LeisteReihenfolgeSetzen,
  leisteReihenfolgeSchema,
  type OrdnerAendern,
  type OrdnerAnlegen,
  type Termin,
  type ExterneKalender,
  type TerminAendern,
  type TerminAnlegen,
  type TerminErledigt,
  type TodoAendern,
  type TodoAnlegen,
  type Thema,
  type ThemaAendern,
  type ThemaAnlegen,
  type ThemenUebersicht,
  turnyEreignisSchema,
  type TurnyEreignis,
  type ErsterLogin,
  type Fehler,
  type Ich,
  type IchAendern,
  type ZustimmungNachholen,
  lernzielListeSchema,
  lernzielVorschlagListeSchema,
  type Lernziel,
  type LernzieleSpeichern,
  type LernzielVorschlag,
  type VorschlagImThema,
  type VorschlagOhneThema,
  exaktVorschlagSchema,
  type ExaktVorschlag,
  type ExaktVorschlagOhneThema,
  markierungSchema,
  type Markierung,
  type MarkierungAendern,
  type MarkierungAnlegen,
  sessionKurzSchema,
  sessionSchema,
  type DokumentEinordnen,
  type Session,
  type SessionAnpassen,
  type SessionKurz,
  type SessionStarten,
  modellseiteSchema,
  chatgptAdresseSchema,
  modellzugangSchema,
  dienstschluesselSchema,
  entscheidermodelleSchema,
  type DienstschluesselSpeichern,
  type Entscheidermodelle,
  type Dienst,
  type DienstschluesselStand,
  lokaleModelleSchema,
  type ChatGptModelle,
  type LokaleModelle,
  type LokaleModelleSuchen,
  type LokalSpeichern,
  type ClaudeCodeSpeichern,
  type ClaudeCodeVorgang,
  claudeCodeVorgangSchema,
  type Modellzugang,
  type ModellzugangSpeichern,
  type ModelleSpeichern,
  type Modellseite,
  notizKurzSchema,
  notizBildSchema,
  notizSchema,
  type Notiz,
  type NotizAendern,
  type NotizBild,
  type NotizAnlegen,
  type NotizKurz,
  verlinktVonSchema,
  type VerlinktVon,
  verlinktVonNachZielSchema,
  type VerlinktVonNachZiel,
  linkZieleSchema,
  type LinkZiele,
  karteikarteListeSchema,
  karteikarteSchema,
  type EigeneKarte,
  type KarteAendern,
  type Karteikarte,
  type KartenErstellen,
  type AnkiImport,
  type AnkiImportAntwort,
  ankiImportAntwortSchema,
  mitschriftSchema,
  neuGeordnetSchema,
  kontextSchema,
  type Kontext,
  type KontextAendern,
  type InDieMitschrift,
  type Mitschrift,
  type MitschriftAendern,
  type MitschriftOrdnen,
  type NeuGeordnet,
  kartenFrageSchema,
  kartenthemaSchema,
  wiederholenAuswahlSchema,
  type WiederholSessionEintrag,
  wiederholSessionEintragSchema,
  type ThemenSession,
  themenSessionSchema,
  meinFehlerSchema,
  type MeinFehler,
  wiederholKarteSchema,
  type WiederholKarte,
  type WiederholWahl,
  type KartenFrage,
  type Uhr,
  type Kartenthema,
  listenkarteSchema,
  type Listenkarte,
  type WiederholenAuswahl,
  type WiederholungEingabe,
  papierkorbEintragSchema,
  themaUmfangSchema,
  sessionUmfangSchema,
  sessionUmzugSchema,
  type SessionLoeschenWahl,
  type SessionUmfang,
  type SessionUmzug,
  type ThemaLoeschenWahl,
  type ThemaUmfang,
  type PapierkorbEintragArt,
  type PapierkorbEintrag,
  vorgangslisteSchema,
  type Vorgangsliste,
  vorgangsstandSchema,
} from "../shared/schemas";
import { sseLesen } from "../shared/sse";
import { anfrageMerken } from "./letzteAktion";

export type Ergebnis<T> =
  | { ok: true; wert: T }
  | { ok: false; status: number; code: Fehler["code"] | null; meldung?: string; grund?: Fehlergrund };

/**
 * Ticket 333: der Grund des letzten Fehlers einer Anfrage mit seiner Zeit. `Fehlermeldung` übernimmt ihn, wenn ihr keiner
 * gegeben ist und er frisch ist, siehe `frischerGrund`.
 */
let letzterGrund: { grund: Fehlergrund; zeit: number } | null = null;

/** Wie lange ein Grund als Ursache einer gerade erschienenen Fehlermeldung gilt. */
const GRUND_FRISCH_MS = 10_000;

function grundMerken(grund: Fehlergrund): Fehlergrund {
  letzterGrund = { grund, zeit: Date.now() };
  return grund;
}

/**
 * Ticket 333: Gibt den Grund des letzten Fehlers einer Anfrage zurück, wenn er höchstens zehn Sekunden alt ist, und
 * vergisst ihn. So zeigt ihn nur die eine Fehlermeldung, die er ausgelöst hat.
 */
export function frischerGrund(): Fehlergrund | undefined {
  const g = letzterGrund;
  letzterGrund = null;
  return g && Date.now() - g.zeit <= GRUND_FRISCH_MS ? g.grund : undefined;
}

/** Eine kurze ID für einen Fehler, den die Oberfläche selbst feststellt, etwa ohne Netz. */
function eigeneFehlerId(): string {
  return Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, "0");
}

/**
 * `fetch` für alle Anfragen an den Server. Ticket 333: Ohne Verbindung wirft `fetch`. Daraus wird eine Antwort mit Status
 * 599 und dem Grund "netz", damit auch dieser Fehler als Ergebnis ankommt. Ein Abbruch durch die Oberfläche bleibt ein Wurf.
 */
async function abrufen(eingabe: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(eingabe, init);
  } catch (fehler) {
    if (fehler instanceof DOMException && fehler.name === "AbortError") throw fehler;
    const grund: Fehlergrund = { herkunft: "netz", wortlaut: fehler instanceof Error ? fehler.message : String(fehler), id: eigeneFehlerId() };
    return new Response(JSON.stringify({ grund }), { status: 599, headers: { "content-type": "application/json" } });
  }
}

async function fehlerLesen(antwort: Response): Promise<Ergebnis<never>> {
  const inhalt: unknown = await antwort.json().catch(() => null);
  const geprueft = fehlerSchema.safeParse(inhalt);
  // Ohne Code, etwa ohne Netz, zählt der Grund allein.
  const nurGrund = z.object({ grund: fehlergrundSchema }).safeParse(inhalt);
  const grund = geprueft.success ? geprueft.data.grund : nurGrund.success ? nurGrund.data.grund : undefined;
  const mitGrund = grund ? { grund: grundMerken(grund) } : {};
  if (!geprueft.success) return { ok: false, status: antwort.status, code: null, ...mitGrund };
  const { code, meldung } = geprueft.data;
  return { ok: false, status: antwort.status, code, ...(meldung === undefined ? {} : { meldung }), ...mitGrund };
}

/** Liest eine Antwort: bei Erfolg den Inhalt, geprüft mit `schema`, sonst den Fehler. */
async function lesen<T>(antwort: Response, schema: z.ZodType<T>): Promise<Ergebnis<T>> {
  if (!antwort.ok) return fehlerLesen(antwort);
  return { ok: true, wert: schema.parse(await antwort.json()) };
}

/** Wie `lesen`, für Antworten ohne Inhalt. */
async function ohneInhalt(antwort: Response): Promise<Ergebnis<null>> {
  return antwort.ok ? { ok: true, wert: null } : fehlerLesen(antwort);
}

function holen(pfad: string): Promise<Response> {
  anfrageMerken("GET", pfad);
  return abrufen(pfad, { credentials: "same-origin" });
}

function senden(
  pfad: string,
  body: unknown,
  methode: "POST" | "PATCH" | "PUT" | "DELETE" = "POST",
  /** Ticket 379: Bricht die Person ab, bricht das Signal die Anfrage ab, und der Server beendet den Aufruf beim Modell. */
  signal?: AbortSignal,
  /** Die Person verlässt gerade die Seite: Der Browser führt die Anfrage zu Ende, auch wenn die Seite schon weg ist. */
  verlassen = false,
): Promise<Response> {
  anfrageMerken(methode, pfad);
  const text = JSON.stringify(body);
  return abrufen(pfad, {
    ...(signal ? { signal } : {}),
    ...(verlassen && new Blob([text]).size <= KEEPALIVE_BYTES ? { keepalive: true } : {}),
    method: methode,
    headers: { "content-type": "application/json" },
    credentials: "same-origin",
    body: text,
  });
}

/**
 * Mehr als 64 KiB lehnt der Browser mit `keepalive` ab, über alle solchen Anfragen zusammen. Eine grössere geht darum
 * ohne ab: Sie kommt an, solange die App offen bleibt, und beim Schliessen der Seite nur vielleicht.
 */
const KEEPALIVE_BYTES = 60_000;

/** Ticket 505: öffnet einen QR-Code für Fotos vom Handy. */
export async function handykanalOeffnen(sessionId: string): Promise<Ergebnis<Handykanal>> {
  return lesen(await senden(`/api/sessions/${encodeURIComponent(sessionId)}/handykanal`, {}), handykanalSchema);
}

/** Die wartenden Fotos. `erhalten`: was schon angekommen ist, das löscht der Server. */
export async function handyfotosAbholen(id: string, erhalten: string[]): Promise<Ergebnis<Handyfoto[]>> {
  return lesen(await senden(`/api/handykanal/${encodeURIComponent(id)}/abholen`, { erhalten }), handyfotoSchema.array());
}

/** Auch beim Verlassen der Seite, siehe `senden`. */
export async function handykanalSchliessen(id: string): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden(`/api/handykanal/${encodeURIComponent(id)}`, {}, "DELETE", undefined, true));
}

/** Ticket 542: der Betreiber dieser Instanz, für das Impressum. */
export async function betreiberLaden(): Promise<Ergebnis<BetreiberAntwort>> {
  return lesen(await holen("/api/betreiber"), betreiberAntwortSchema);
}

export async function ichLaden(): Promise<Ergebnis<Ich>> {
  return lesen(await holen("/api/ich"), ichSchema);
}

/** Speichert Einstellungen aus dem Fenster "Einstellungen" (Ticket 40) und dem Pomodoro (Ticket 37). */
export async function einstellungenAendern(neu: IchAendern): Promise<Ergebnis<Ich>> {
  return lesen(await senden("/api/ich", neu, "PATCH"), ichSchema);
}

/** Ticket 531: Turnys Anweisungen mit Originalen und eigenen Texten. */
export async function anweisungenLaden(): Promise<Ergebnis<AnweisungenStand>> {
  return lesen(await holen("/api/anweisungen"), anweisungenSchema);
}

/** Ticket 531: speichert den eigenen Text zu einem Abschnitt oder nur seinen Schalter. Antwort: der ganze Stand. */
export async function anweisungAendern(schluessel: AnweisungSchluessel, neu: { text?: string; aktiv: boolean }): Promise<Ergebnis<AnweisungenStand>> {
  return lesen(await senden(`/api/anweisungen/${schluessel}`, neu, "PUT"), anweisungenSchema);
}

/** Ticket 484: legt eine Vorlage der Übersicht an, ohne `id`, oder ändert sie. Antwort: alle gespeicherten Vorlagen der Person. */
export async function vorlageSpeichern(id: string | null, vorlage: VorlageAendern): Promise<Ergebnis<GespeicherteVorlage[]>> {
  return lesen(id === null ? await senden("/api/vorlagen", vorlage) : await senden(`/api/vorlagen/${encodeURIComponent(id)}`, vorlage, "PUT"), vorlagenSchema);
}

export async function vorlageLoeschen(id: string): Promise<Ergebnis<GespeicherteVorlage[]>> {
  return lesen(await abrufen(`/api/vorlagen/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "same-origin" }), vorlagenSchema);
}

/** Ticket 345: die PDFs der Person, aus denen sie Beispielseiten für den Satz zu den Bildern wählt. */
export async function beispieldokumenteLaden(): Promise<Ergebnis<Beispieldokument[]>> {
  return lesen(await holen("/api/bildkriterium/dokumente"), beispieldokumentSchema.array());
}

/** Ticket 345: Vorschlag des günstigen Modells für den Satz zu den Bildern, aus bis zu 3 Beispielseiten. Speichert nichts. */
export async function bildkriteriumVorschlagen(seiten: Beispielseite[]): Promise<Ergebnis<BildkriteriumVorschlag>> {
  return lesen(await senden("/api/bildkriterium/vorschlag", { seiten }), bildkriteriumVorschlagSchema);
}

/**
 * "Konto löschen" (Ticket 40): löscht alle Daten der Person sofort und endgültig. Danach ist sie abgemeldet. Nur mit
 * ihrem Passwort (Ticket 165); ein falsches gibt den Code `falsches_passwort`.
 */
export async function kontoLoeschen(passwort: string): Promise<Ergebnis<null>> {
  return ohneInhalt(
    await abrufen("/api/konto", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ passwort } satisfies KontoLoeschen),
    }),
  );
}

/** "Turned zurücksetzen" (Ticket 623): löscht alle Inhalte sofort und endgültig, auf Wunsch auch die Einstellungen. Das Konto bleibt. */
export async function turnedZuruecksetzen(eingabe: TurnedZuruecksetzen): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden("/api/konto/zuruecksetzen", eingabe));
}

/** Adresse von "Meine Daten herunterladen" (Ticket 40). Ein Link darauf lädt das ZIP herunter. */
export const DATEN_EXPORT = "/api/export";

/** Ändert "Dein Hintergrund", der für alle Themen der Person gilt. */
export async function hintergrundAendern(hintergrund: string): Promise<Ergebnis<Ich>> {
  return lesen(await senden("/api/ich", { hintergrund } satisfies IchAendern, "PATCH"), ichSchema);
}

/** Ticket 72: schickt eine Meldung aus dem Feedback-Fenster. Anonym, nur der Gründer liest sie. */
export async function meldungSenden(eingabe: MeldungEingabe, datei?: File | null): Promise<Ergebnis<null>> {
  if (!datei) return ohneInhalt(await senden("/api/meldungen", eingabe));
  // Ticket 357: mit Anhang als Formular, die Eingabe als JSON im Feld `eingabe`.
  const formular = new FormData();
  formular.set("eingabe", JSON.stringify(eingabe));
  formular.set("datei", datei);
  return ohneInhalt(await abrufen("/api/meldungen", { method: "POST", credentials: "same-origin", body: formular }));
}

/** Ticket 663: schickt den gelesenen Text an die Entwicklung von Turned. */
export async function entwicklungMelden(meldung: MeldungEntwicklung): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden("/api/meldungen/entwicklung", meldung));
}

/** Ticket 357: Adresse der angehängten Datei einer Meldung, nur für den Administrator. */
export function meldungAnhangAdresse(meldungId: string): string {
  return `/api/admin/meldungen/${encodeURIComponent(meldungId)}/anhang`;
}

/**
 * Ticket 316: der Kontext, der mit dieser Eingabe mitginge, für "Ansehen, was mitgeht". Speichert nichts. Direkt mit
 * `fetch`, damit die Vorschau nicht als letzte Aktion der Meldung gilt.
 */
export async function meldungVorschau(eingabe: MeldungEingabe): Promise<Ergebnis<MeldungVorschau>> {
  return lesen(await abrufen("/api/meldungen/vorschau", {
    method: "POST",
    headers: { "content-type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(eingabe),
  }), meldungVorschauSchema);
}

/** Ticket 316: wer Meldungen liest, die Benutzernamen der Administratoren. */
export async function meldungLeserLaden(): Promise<Ergebnis<MeldungLeser>> {
  return lesen(await abrufen("/api/meldungen/leser", { credentials: "same-origin" }), meldungLeserSchema);
}

/** Ticket 72: die Meldungen, neueste zuerst. Nur für den Administrator, sonst 403. */
export async function meldungenLaden(): Promise<Ergebnis<Meldung[]>> {
  return lesen(await holen("/api/admin/meldungen"), meldungenSchema);
}

/** Ticket 367: Der Administrator löscht eine Meldung, ein Anhang geht mit. */
export async function meldungLoeschen(id: string): Promise<Ergebnis<null>> {
  return ohneInhalt(await abrufen(`/api/admin/meldungen/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "same-origin" }));
}

/** Ticket 540: die Konten in der Verwaltung. Jede Änderung antwortet mit der neuen Liste. */
export async function kontenLaden(): Promise<Ergebnis<Konten>> {
  return lesen(await holen("/api/admin/konten"), kontenSchema);
}

export async function kontoAnlegen(eingabe: KontoAnlegen): Promise<Ergebnis<Startpasswort>> {
  return lesen(await senden("/api/admin/konten", eingabe), startpasswortSchema);
}

export async function kontoAendern(id: string, eingabe: KontoAendern): Promise<Ergebnis<Konten>> {
  return lesen(await senden(`/api/admin/konten/${encodeURIComponent(id)}`, eingabe, "PATCH"), kontenSchema);
}

export async function kontoPasswortZuruecksetzen(id: string): Promise<Ergebnis<Startpasswort>> {
  return lesen(await senden(`/api/admin/konten/${encodeURIComponent(id)}/passwort`, {}), startpasswortSchema);
}

/** Wahl und Auswahl der Seite "Modelle". Nur für den Administrator, sonst 403. */
export async function modelleLaden(): Promise<Ergebnis<Modellseite>> {
  return lesen(await holen("/api/admin/modelle"), modellseiteSchema);
}

/** Speichert das gute und das günstige Modell. Bei ungültiger Wahl steht der Grund in `meldung`. */
export async function modelleSpeichern(wahl: ModelleSpeichern): Promise<Ergebnis<Modellseite>> {
  return lesen(await senden("/api/admin/modelle", wahl, "PUT"), modellseiteSchema);
}

/** Ticket 70: Speichert oder ersetzt den Schlüssel von turned für einen Anbieter. */
export async function anbieterschluesselSpeichern(anbieter: string, schluessel: string): Promise<Ergebnis<Modellseite>> {
  return lesen(await senden(`/api/admin/schluessel/${encodeURIComponent(anbieter)}`, { schluessel }, "PUT"), modellseiteSchema);
}

/** Ticket 70: Löscht den gespeicherten Schlüssel eines Anbieters. Einer aus der Umgebung bleibt. */
export async function anbieterschluesselLoeschen(anbieter: string): Promise<Ergebnis<Modellseite>> {
  return lesen(
    await abrufen(`/api/admin/schluessel/${encodeURIComponent(anbieter)}`, { method: "DELETE", credentials: "same-origin" }),
    modellseiteSchema,
  );
}

/** Ticket 261: Prüft und speichert den Schlüssel von turned für Cohere, Jev oder Deepgram. Lehnt der Dienst ab, steht der Grund in `meldung`. */
export async function dienstVonTurnedSpeichern(dienst: string, schluessel: string): Promise<Ergebnis<Modellseite>> {
  return lesen(await senden(`/api/admin/dienste/${encodeURIComponent(dienst)}`, { schluessel }, "PUT"), modellseiteSchema);
}

/** Ticket 261: Löscht den gespeicherten Schlüssel eines Dienstes. Einer aus der Umgebung bleibt. */
export async function dienstVonTurnedLoeschen(dienst: string): Promise<Ergebnis<Modellseite>> {
  return lesen(
    await abrufen(`/api/admin/dienste/${encodeURIComponent(dienst)}`, { method: "DELETE", credentials: "same-origin" }),
    modellseiteSchema,
  );
}

/** Ticket 279: Zustimmung des Administrators, die Dokumente ohne Embeddings an Cohere zu schicken. Läuft im Hintergrund. */
export async function einbettenStarten(): Promise<Ergebnis<Modellseite>> {
  return lesen(await abrufen("/api/admin/einbetten", { method: "POST", credentials: "same-origin" }), modellseiteSchema);
}

/** Ticket 51: Modellzugang der Person, mit Auswahllisten für den eigenen Schlüssel. */
export async function modellzugangLaden(): Promise<Ergebnis<Modellzugang>> {
  return lesen(await holen("/api/modellzugang"), modellzugangSchema);
}

/** Speichert einen eigenen Schlüssel nach dem Prüfaufruf. Lehnt der Anbieter ab, steht der Grund in `meldung`. */
export async function modellzugangSpeichern(wahl: ModellzugangSpeichern): Promise<Ergebnis<Modellzugang>> {
  return lesen(await senden("/api/modellzugang", wahl, "PUT"), modellzugangSchema);
}

/** Löscht den eigenen Schlüssel. Danach gilt "Modell von Turned". */
export async function modellzugangLoeschen(): Promise<Ergebnis<Modellzugang>> {
  return lesen(await abrufen("/api/modellzugang", { method: "DELETE", credentials: "same-origin" }), modellzugangSchema);
}

/** Ticket 466: schaltet Claude Code ein, nach einem Prüfaufruf an jedes Modell. Scheitert er, steht der Grund in `meldung`. */
export async function claudeCodeSpeichern(wahl: ClaudeCodeSpeichern): Promise<Ergebnis<Modellzugang>> {
  return lesen(await senden("/api/modellzugang/claude-code", wahl, "PUT"), modellzugangSchema);
}

/** Ticket 466: schaltet Claude Code aus. Danach gilt der eigene Schlüssel, sonst "Modell von Turned". */
export async function claudeCodeAusschalten(): Promise<Ergebnis<Modellzugang>> {
  return lesen(await abrufen("/api/modellzugang/claude-code", { method: "DELETE", credentials: "same-origin" }), modellzugangSchema);
}

/** Ticket 618, nur in der Desktop-App: Stand beim Holen und Anmelden von Claude Code. */
export async function claudeCodeVorgangLaden(): Promise<Ergebnis<ClaudeCodeVorgang>> {
  return lesen(await holen("/api/modellzugang/claude-code/vorgang"), claudeCodeVorgangSchema);
}

/** Ticket 618: holt Claude Code von Anthropic und beginnt danach die Anmeldung. */
export async function claudeCodeHolen(): Promise<Ergebnis<ClaudeCodeVorgang>> {
  return lesen(await senden("/api/modellzugang/claude-code/holen", {}), claudeCodeVorgangSchema);
}

/** Ticket 618: Claude Code öffnet seine Anmeldung im Browser. `konsole`: mit einem API-Konto statt mit dem Claude-Abo. */
export async function claudeCodeAnmelden(konsole: boolean): Promise<Ergebnis<ClaudeCodeVorgang>> {
  return lesen(await senden("/api/modellzugang/claude-code/anmelden", { konsole }), claudeCodeVorgangSchema);
}

/** Ticket 622: Der Browser blieb zu, die Anmeldung beginnt neu in einem Fenster von Claude Code. */
export async function claudeCodeImFenster(): Promise<Ergebnis<ClaudeCodeVorgang>> {
  return lesen(await senden("/api/modellzugang/claude-code/fenster", {}), claudeCodeVorgangSchema);
}

/** Ticket 618: bricht das Holen oder Anmelden ab. */
export async function claudeCodeAbbrechen(): Promise<Ergebnis<ClaudeCodeVorgang>> {
  return lesen(await senden("/api/modellzugang/claude-code/abbrechen", {}), claudeCodeVorgangSchema);
}

/** Ticket 584: beginnt die Anmeldung mit ChatGPT und liefert die Seite von OpenAI. `neu`: ein anderes ChatGPT-Konto. */
export async function chatgptAnmelden(neu: boolean): Promise<Ergebnis<{ adresse: string }>> {
  return lesen(await senden("/api/modellzugang/chatgpt/anmelden", { neu }), chatgptAdresseSchema);
}

/** Ticket 584: speichert die Modelle und startet den Selbsttest. */
export async function chatgptModelleSpeichern(wahl: ChatGptModelle): Promise<Ergebnis<Modellzugang>> {
  return lesen(await senden("/api/modellzugang/chatgpt/modelle", wahl, "PUT"), modellzugangSchema);
}

/** Ticket 584: lädt die Modellliste neu und startet den Selbsttest. */
export async function chatgptPruefen(): Promise<Ergebnis<Modellzugang>> {
  return lesen(await senden("/api/modellzugang/chatgpt/pruefen", {}), modellzugangSchema);
}

/** Ticket 634: die Modelle, die der Server unter der eigenen Adresse nennt. */
export async function lokaleModelleSuchen(suche: LokaleModelleSuchen): Promise<Ergebnis<LokaleModelle>> {
  return lesen(await senden("/api/modellzugang/lokal/modelle", suche), lokaleModelleSchema);
}

/** Ticket 634: prüft beide Modelle und schaltet die eigene Adresse ein. Das kann Minuten dauern, bis das Modell geladen ist. */
export async function lokalSpeichern(wahl: LokalSpeichern): Promise<Ergebnis<Modellzugang>> {
  return lesen(await senden("/api/modellzugang/lokal", wahl, "PUT"), modellzugangSchema);
}

/** Ticket 634: schaltet die eigene Adresse aus. */
export async function lokalAusschalten(): Promise<Ergebnis<Modellzugang>> {
  return lesen(await abrufen("/api/modellzugang/lokal", { method: "DELETE", credentials: "same-origin" }), modellzugangSchema);
}

/** Ticket 584: meldet ChatGPT ab und widerruft die Anmeldung bei OpenAI. */
export async function chatgptAbmelden(): Promise<Ergebnis<Modellzugang>> {
  return lesen(await abrufen("/api/modellzugang/chatgpt", { method: "DELETE", credentials: "same-origin" }), modellzugangSchema);
}

/** Ticket 202: die eigenen Schlüssel der Person für Dienste neben den Sprachmodellen, heute Jev. */
export async function dienstschluesselLaden(): Promise<Ergebnis<DienstschluesselStand>> {
  return lesen(await holen("/api/dienstschluessel"), dienstschluesselSchema);
}

/** Speichert einen Schlüssel nach dem Prüfaufruf, beim Entscheider auch das Modell (Ticket 683). Lehnt der Dienst ab, steht der Grund in `meldung`. */
export async function dienstschluesselSpeichern(dienst: Dienst, neu: DienstschluesselSpeichern): Promise<Ergebnis<DienstschluesselStand>> {
  return lesen(await senden(`/api/dienstschluessel/${dienst}`, neu, "PUT"), dienstschluesselSchema);
}

/** Ticket 683: die Entscheidungsmodelle, die OpenRouter anbietet. */
export async function entscheidermodelleLaden(): Promise<Ergebnis<Entscheidermodelle>> {
  return lesen(await holen("/api/entscheidermodelle"), entscheidermodelleSchema);
}

/** Löscht den Jev-Schlüssel. Danach läuft Jev wieder über turned. */
export async function dienstschluesselLoeschen(dienst: Dienst): Promise<Ergebnis<DienstschluesselStand>> {
  return lesen(await abrufen(`/api/dienstschluessel/${dienst}`, { method: "DELETE", credentials: "same-origin" }), dienstschluesselSchema);
}

export async function anmelden(benutzername: string, passwort: string): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden("/api/auth/sign-in/username", { username: benutzername, password: passwort }));
}

export async function abmelden(): Promise<void> {
  await senden("/api/auth/sign-out", {});
}

export async function ersterLogin(eingabe: ErsterLogin): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden("/api/erster-login", eingabe));
}

export async function zustimmungNachholen(eingabe: ZustimmungNachholen): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden("/api/zustimmungen", eingabe));
}

/** Gibt jedes Ereignis von Turnys SSE-Stream weiter. Scheitert die Anfrage selbst, kommt ein Ereignis `fehler`. */
async function ereignisseLesen(antwort: Response, beiEreignis: (e: TurnyEreignis) => void): Promise<void> {
  if (!antwort.ok || !antwort.body) {
    const gelesen = antwort.ok ? null : await fehlerLesen(antwort);
    const grund = gelesen && !gelesen.ok ? gelesen.grund : undefined;
    beiEreignis({ art: "fehler", code: "turny_fehler", ...(grund ? { grund } : {}) });
    return;
  }
  for await (const e of sseLesen(antwort.body)) {
    const ereignis = turnyEreignisSchema.parse(JSON.parse(e.data));
    if (ereignis.art === "fehler" && ereignis.grund) grundMerken(ereignis.grund);
    beiEreignis(ereignis);
  }
}

/** Ordner und Themen der Person für die Seitenleiste. */
export async function themenLaden(): Promise<Ergebnis<ThemenUebersicht>> {
  return lesen(await holen("/api/themen"), themenUebersichtSchema);
}

export async function themaLaden(id: string): Promise<Ergebnis<Thema>> {
  return lesen(await holen(`/api/themen/${encodeURIComponent(id)}`), themaSchema);
}

export async function themaAnlegen(eingabe: ThemaAnlegen): Promise<Ergebnis<Thema>> {
  return lesen(await senden("/api/themen", eingabe), themaSchema);
}

/** Verschiebt ein Thema oder ändert Felder seines Rahmens. */
export async function themaAendern(id: string, aenderung: ThemaAendern): Promise<Ergebnis<Thema>> {
  return lesen(await senden(`/api/themen/${encodeURIComponent(id)}`, aenderung, "PATCH"), themaSchema);
}

/** Ticket 560: Der Server zeichnet einen Schaltplan aus CircuiTikZ. */
export async function schaltplanZeichnen(quelltext: string): Promise<Ergebnis<Schaltplan>> {
  return lesen(await senden("/api/schaltplan", { quelltext }), schaltplanSchema);
}

/** Ticket 420: Turny sucht zur Umschreibung unter Exakt-Werte die Zahlen im Material. Gibt das Thema mit der Liste zurück. */
export async function exaktWerteVorschlagen(themaId: string): Promise<Ergebnis<Thema>> {
  return lesen(await senden(`/api/themen/${encodeURIComponent(themaId)}/exakt-werte/vorschlag`, {}), themaSchema);
}

/** Ticket 420: streicht eine vorgeschlagene Zahl oder holt sie zurück. */
export async function exaktWertStreichen(themaId: string, wert: string, gestrichen: boolean): Promise<Ergebnis<Thema>> {
  return lesen(await senden(`/api/themen/${encodeURIComponent(themaId)}/exakt-werte`, { wert, gestrichen }, "PATCH"), themaSchema);
}

/** Alle eigenen Notizen der Person, älteste zuerst (Ticket 96). */
export async function notizenLaden(): Promise<Ergebnis<NotizKurz[]>> {
  return lesen(await holen("/api/notizen"), z.array(notizKurzSchema));
}

/** Legt eine leere eigene Notiz an. Sie liegt unter "Nicht zugeordnet". */
export async function notizAnlegen(): Promise<Ergebnis<Notiz>> {
  return lesen(await senden("/api/notizen", {}), notizSchema);
}

/**
 * Ticket 104: "Speichern" unter einer Antwort von Turny. Der Text wird eine eigene Notiz im Thema der Session; ein
 * zweites Speichern findet dieselbe Notiz.
 */
export async function antwortAlsNotizSpeichern(nachrichtId: string): Promise<Ergebnis<Notiz>> {
  return lesen(await senden("/api/notizen", { nachrichtId } satisfies NotizAnlegen), notizSchema);
}

/**
 * Ticket 157: Der zweite Klick auf "Speichern". Nimmt es zurück und löscht, was der erste Klick anlegte. Ohne
 * `bestaetigt` lehnt der Server mit `geaendert` oder `in_notiz` ab, wenn die Person vorher eine Warnung sehen muss.
 */
async function zuruecknehmen(pfad: string, bestaetigt: boolean): Promise<Ergebnis<null>> {
  return ohneInhalt(await abrufen(`${pfad}${bestaetigt ? "?bestaetigt=1" : ""}`, { method: "DELETE", credentials: "same-origin" }));
}

/** Entfernt die Notiz, die "Speichern" aus dieser Antwort von Turny machte (Ticket 157). */
export function antwortNotizZuruecknehmen(nachrichtId: string, bestaetigt: boolean): Promise<Ergebnis<null>> {
  return zuruecknehmen(`/api/notizen/aus-antwort/${encodeURIComponent(nachrichtId)}`, bestaetigt);
}

/** Entfernt die Diagramme, die "Speichern" aus dieser Antwort von Turny unter Diagramme legte (Ticket 157). */
export function antwortDiagrammeZuruecknehmen(nachrichtId: string, bestaetigt: boolean): Promise<Ergebnis<null>> {
  return zuruecknehmen(`/api/diagramme/aus-antwort/${encodeURIComponent(nachrichtId)}`, bestaetigt);
}

/** Entfernt die Kopie unter Skizzen, die "Unter Skizzen speichern" von dieser Antwort-Skizze anlegte (Ticket 157). */
export function skizzeUnterSkizzenZuruecknehmen(id: string, bestaetigt: boolean): Promise<Ergebnis<null>> {
  return zuruecknehmen(`/api/skizzen/${encodeURIComponent(id)}/speichern`, bestaetigt);
}

/** Adresse des ZIPs "Als MD und PNG" einer eigenen Notiz (Ticket 107, Name aus Ticket 153). */
/** "Als MD und PNG herunterladen" an einem Ordner (Ticket 98): Adresse des ZIPs mit Unterordnern, Themen und eigenen Notizen. */
export function ordnerObsidianPfad(id: string): string {
  return `/api/ordner/${encodeURIComponent(id)}/obsidian`;
}

export function notizObsidianPfad(id: string): string {
  return `/api/notizen/${encodeURIComponent(id)}/obsidian`;
}

/** Ticket 100: die eigenen Notizen, die auf diese Notiz zeigen, nach Titel. */
export async function verlinktVonLaden(id: string): Promise<Ergebnis<VerlinktVon>> {
  return lesen(await holen(`/api/notizen/${encodeURIComponent(id)}/verlinkt-von`), verlinktVonSchema);
}

/** Ticket 101: Lernziele, Mitschriften, PDFs und Markierungen für die Liste nach "[[". */
export async function linkZieleLaden(): Promise<Ergebnis<LinkZiele>> {
  return lesen(await holen("/api/links/ziele"), linkZieleSchema);
}

/** Ticket 101: "Verlinkt von" je Lernziel des Themas, nach ID des Lernziels. */
export async function verlinktVonLernzielen(themaId: string): Promise<Ergebnis<VerlinktVonNachZiel>> {
  return lesen(await holen(`/api/themen/${encodeURIComponent(themaId)}/verlinkt-von`), verlinktVonNachZielSchema);
}

/** Ticket 101: "Verlinkt von" bei der Mitschrift der Session. */
/** Ticket 220: die Notizen, die das Diagramm einbetten. */
export async function verlinktVonDiagramm(id: string): Promise<Ergebnis<VerlinktVon>> {
  return lesen(await holen(`/api/diagramme/${encodeURIComponent(id)}/verlinkt-von`), verlinktVonSchema);
}

export async function verlinktVonMitschrift(sessionId: string): Promise<Ergebnis<VerlinktVon>> {
  return lesen(await holen(`/api/sessions/${encodeURIComponent(sessionId)}/mitschrift/verlinkt-von`), verlinktVonSchema);
}

/** Ticket 101: "Verlinkt von" je Seite des Dokuments, nach Seite wie im Viewer. */
export async function verlinktVonDokument(dokumentId: string): Promise<Ergebnis<VerlinktVonNachZiel>> {
  return lesen(await holen(`/api/dokumente/${encodeURIComponent(dokumentId)}/verlinkt-von`), verlinktVonNachZielSchema);
}

export async function notizLaden(id: string): Promise<Ergebnis<Notiz>> {
  return lesen(await holen(`/api/notizen/${encodeURIComponent(id)}`), notizSchema);
}

/** Lädt ein Bild für die Notiz hoch (Ticket 112). Die Antwort nennt die Adresse, unter der es liegt. */
export async function notizBildHochladen(notizId: string, datei: File): Promise<Ergebnis<NotizBild>> {
  const formular = new FormData();
  formular.set("datei", datei);
  const antwort = await abrufen(`/api/notizen/${encodeURIComponent(notizId)}/bilder`, {
    method: "POST",
    credentials: "same-origin",
    body: formular,
  });
  return lesen(antwort, notizBildSchema);
}

/** Speichert Titel, Inhalt oder beides. `verlassen`: Die Person verlässt gerade die Notiz oder die Seite. */
export async function notizSpeichern(id: string, aenderung: NotizAendern, verlassen = false): Promise<Ergebnis<NotizKurz>> {
  return lesen(await senden(`/api/notizen/${encodeURIComponent(id)}`, aenderung, "PATCH", undefined, verlassen), notizKurzSchema);
}

/**
 * Wo eine Skizze liegt (Ticket 102): unter Inhalte, Skizzen. Ticket 131: `ueberschreibt` nennt die Skizze unter Skizzen,
 * die das Speichern überschreibt, statt eine neue anzulegen.
 */
export interface SkizzenAblage {
  unterSkizzen?: boolean;
  ueberschreibt?: string;
  /** Ticket 105: "Seite skizzieren". Die Skizze trägt das Bild dieser Seite, gezählt wie im Viewer, und liegt unter Skizzen. */
  seite?: { dokumentId: string; seite: number };
}

/**
 * Speichert eine Skizze mit Szene und PNG (Ticket 24). Die Antwort nennt ihre ID, die geht mit der Antwort an Turny.
 * Ticket 131: Mit `ueberschreibt` ersetzt sie diese Skizze, die ID bleibt.
 */
export async function skizzeSpeichern(
  eingabe: { titel: string; szene: SkizzeSzene; bild: Blob },
  ablage: SkizzenAblage = {},
): Promise<Ergebnis<Pick<Skizze, "id">>> {
  const formular = new FormData();
  formular.set("titel", eingabe.titel);
  if (ablage.unterSkizzen) formular.set("unterSkizzen", "true");
  if (ablage.seite) {
    formular.set("dokumentId", ablage.seite.dokumentId);
    formular.set("seite", String(ablage.seite.seite));
  }
  formular.set("szene", JSON.stringify(eingabe.szene));
  formular.set("bild", new File([eingabe.bild], "skizze.png", { type: "image/png" }));
  const adresse = ablage.ueberschreibt ? `/api/skizzen/${encodeURIComponent(ablage.ueberschreibt)}` : "/api/skizzen";
  const antwort = await abrufen(adresse, { method: ablage.ueberschreibt ? "PUT" : "POST", credentials: "same-origin", body: formular });
  const ergebnis = await lesen(antwort, skizzeSchema.pick({ id: true }));
  if (ergebnis.ok && ablage.ueberschreibt) fassungen.set(ablage.ueberschreibt, Date.now());
  return ergebnis;
}

/** Tickets 79 und 662: Der gewählte Weg schreibt eine Tonaufnahme in Text um. Der Server speichert die Aufnahme nicht. */
export async function umschreiben(ton: Blob): Promise<Ergebnis<Umschrift>> {
  const formular = new FormData();
  formular.set("ton", new File([ton], "aufnahme.wav", { type: ton.type }));
  return lesen(await abrufen("/api/umschrift", { method: "POST", credentials: "same-origin", body: formular }), umschriftSchema);
}

/** Ticket 662: worüber das Mikrofon umschreibt, und die Modelle für diesen Computer. */
export async function mikrofonLaden(): Promise<Ergebnis<MikrofonStand>> {
  return lesen(await holen("/api/mikrofon"), mikrofonSchema);
}

export async function mikrofonAendern(wahl: MikrofonAendern): Promise<Ergebnis<MikrofonStand>> {
  return lesen(await senden("/api/mikrofon", wahl, "PATCH"), mikrofonSchema);
}

/** Beginnt das Herunterladen. Den Fortschritt zeigt `mikrofonLaden`. */
export async function mikrofonModellHolen(modell: string): Promise<Ergebnis<MikrofonStand>> {
  return lesen(await senden(`/api/mikrofon/modelle/${encodeURIComponent(modell)}`, {}), mikrofonSchema);
}

export async function mikrofonModellLoeschen(modell: string): Promise<Ergebnis<MikrofonStand>> {
  return lesen(await senden(`/api/mikrofon/modelle/${encodeURIComponent(modell)}`, {}, "DELETE"), mikrofonSchema);
}

export async function mikrofonVorgangAbbrechen(): Promise<Ergebnis<MikrofonStand>> {
  return lesen(await senden("/api/mikrofon/vorgang", {}, "DELETE"), mikrofonSchema);
}

/** Tickets 291 und 303: sucht im Web nach externer Evidenz zu dem, was die Person unter "Was suchst du?" schreibt. */
export async function websucheSuchen(anfrage: WebsucheAnfrage): Promise<Ergebnis<Websuche>> {
  return lesen(await senden("/api/websuche", anfrage), websucheSchema);
}

/** Ticket 303: die Frage für "Was suchst du?" und vorgewählte Quellenarten zu einem Widerspruch im Material. */
export async function websucheVorschlagen(stellen: string[], vorschlag: string, sessionId: string): Promise<Ergebnis<WebsucheVorschlag>> {
  return lesen(await senden("/api/websuche/vorschlag", { stellen, vorschlag, sessionId }), websucheVorschlagSchema);
}

/** Ticket 303: "Als Quelle hinzufügen". Legt den Fund als Dokument an, das danach eingelesen wird. */
export async function webfundAnlegen(sessionId: string, fund: Webfund): Promise<Ergebnis<{ dokumentId: string }>> {
  return lesen(await senden(`/api/sessions/${encodeURIComponent(sessionId)}/webfunde`, fund), z.object({ dokumentId: z.uuid() }));
}

/** Lädt Titel und Szene einer Skizze, um sie weiter zu bearbeiten. */
export async function skizzeLaden(id: string): Promise<Ergebnis<Skizze>> {
  return lesen(await holen(`/api/skizzen/${encodeURIComponent(id)}`), skizzeSchema);
}

/** Ticket 135: Skizzen, die die Person in dieser Session als Antwort schickte, neueste zuerst. */
export async function sessionSkizzenLaden(sessionId: string): Promise<Ergebnis<SkizzeKurz[]>> {
  return lesen(await holen(`/api/sessions/${encodeURIComponent(sessionId)}/skizzen`), z.array(skizzeKurzSchema));
}

/**
 * Ticket 36: "Speichern" an einer Skizze aus einer Antwort. Legt eine Kopie unter Skizzen ab und nennt ihre ID; ein
 * zweites Speichern findet dieselbe Kopie.
 */
export async function skizzeUnterSkizzenSpeichern(id: string): Promise<Ergebnis<Pick<Skizze, "id">>> {
  return lesen(await senden(`/api/skizzen/${encodeURIComponent(id)}/speichern`, {}), skizzeSchema.pick({ id: true }));
}

/** Ticket 36: alle Einträge einer Art unter Inhalte, mit Titel und Text für die Suche im Browser. */
export async function inhalteLaden(art: InhaltArt): Promise<Ergebnis<InhaltEintrag[]>> {
  return lesen(await holen(`/api/inhalte/${art}`), z.array(inhaltEintragSchema));
}

/** Ticket 582: Rückblick auf einen Tag oder eine Woche, mit dem gerechneten Überblick. */
export async function tagebuchLaden(art: TagebuchArt, datum: string): Promise<Ergebnis<TagebuchBlatt>> {
  return lesen(await holen(`/api/tagebuch/${art}/${datum}`), tagebuchBlattSchema);
}

/** Ticket 582: speichert die geänderten Antworten. `verlassen`: Die Person verlässt gerade das Formular oder die Seite. */
export async function tagebuchSpeichern(art: TagebuchArt, datum: string, aenderung: TagebuchAendern, verlassen = false): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden(`/api/tagebuch/${art}/${datum}`, aenderung, "PATCH", undefined, verlassen));
}

/** Ticket 152: "Speichern" unter einer Antwort mit Diagramm legt jedes Diagramm darin unter Diagramme ab. */
export async function antwortDiagrammeSpeichern(nachrichtId: string): Promise<Ergebnis<Diagramm[]>> {
  return lesen(await senden("/api/diagramme/aus-antwort", { nachrichtId }), z.array(diagrammSchema));
}

/** Ticket 152: "Eigenes Diagramm" mit der Vorlage aus dem Mockup. */
export async function diagrammAnlegen(): Promise<Ergebnis<Diagramm>> {
  return lesen(await senden("/api/diagramme", {}), diagrammSchema);
}

export async function diagrammLaden(id: string): Promise<Ergebnis<Diagramm>> {
  return lesen(await holen(`/api/diagramme/${encodeURIComponent(id)}`), diagrammSchema);
}

export async function diagrammAendern(id: string, aenderung: { titel?: string; mermaid?: string }, verlassen = false): Promise<Ergebnis<Diagramm>> {
  return lesen(await senden(`/api/diagramme/${encodeURIComponent(id)}`, aenderung, "PATCH", undefined, verlassen), diagrammSchema);
}

/** Inhalte, Skizzen (Ticket 102): Skizzen unter Skizzen, neueste zuerst. */
export async function skizzenLaden(): Promise<Ergebnis<SkizzeImBaum[]>> {
  return lesen(await holen("/api/skizzen"), z.array(skizzeImBaumSchema));
}

/**
 * Ticket 131: Zeitpunkt, zu dem die Person eine Skizze auf dieser Seite überschrieben hat. Ein Bild mit derselben Adresse
 * zeigt der Browser auf derselben Seite aus seinem Speicher, ohne nachzufragen. Die Marke gibt der neuen Fassung eine
 * neue Adresse. Nach neuem Laden fragt der Browser ohnehin nach (`no-cache` am Bild einer Skizze unter Skizzen).
 */
const fassungen = new Map<string, number>();

/** Adresse des PNGs einer Skizze, für `<img>`, nach dem Überschreiben mit Versionsmarke. */
export function skizzeBildAdresse(id: string): string {
  const fassung = fassungen.get(id);
  return `/api/skizzen/${encodeURIComponent(id)}/bild${fassung === undefined ? "" : `?v=${String(fassung)}`}`;
}

/** Ticket 577: legt die Skizze einer Seite in einen Ordner ihres Themas, mit null direkt ins Thema. */
export async function skizzeEinordnen(id: string, ordnerId: string | null): Promise<{ ok: boolean }> {
  return ohneInhalt(await senden(`/api/skizzen/${encodeURIComponent(id)}/ordner`, { ordnerId }, "PATCH"));
}

/** Mit `themaId` entsteht der Ordner innerhalb dieses Themas (Ticket 577). */
export async function ordnerAnlegen(name: string, oberordnerId: string | null = null, themaId: string | null = null): Promise<Ergebnis<Ordner>> {
  return lesen(await senden("/api/ordner", { name, oberordnerId, themaId } satisfies OrdnerAnlegen), ordnerSchema);
}

/** Benennt einen Ordner um, verschiebt ihn oder beides (Ticket 98). `oberordnerId` null: auf die oberste Ebene. */
export async function ordnerAendern(id: string, aenderung: OrdnerAendern): Promise<Ergebnis<Ordner>> {
  return lesen(await senden(`/api/ordner/${encodeURIComponent(id)}`, aenderung, "PATCH"), ordnerSchema);
}

/** Ticket 98: die Dokumente, die direkt in einem Ordner liegen. */
export async function ordnerDokumenteLaden(): Promise<Ergebnis<Dokument[]>> {
  return lesen(await holen("/api/ordner/dokumente"), dokumentSchema.array());
}

/** Ticket 98: legt eine eigene Notiz in einen Ordner oder ein Thema, mit beidem null unter "Nicht zugeordnet". */
export async function notizVerschieben(id: string, ort: { ordnerId: string | null } | { themaId: string | null }): Promise<Ergebnis<NotizKurz>> {
  return lesen(await senden(`/api/notizen/${encodeURIComponent(id)}`, ort, "PATCH"), notizKurzSchema);
}

/** Setzt die Reihenfolge der Ordner. `ids` nennt genau alle Ordner der Person. */
export async function ordnerOrdnen(ids: string[]): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden("/api/ordner/reihenfolge", { ids } satisfies OrdnerReihenfolge, "PUT"));
}

/** Ticket 251: die Plätze der Einträge im Reiter "Ordner". */
export async function leisteReihenfolgeLaden(): Promise<Ergebnis<LeisteReihenfolge>> {
  return lesen(await holen("/api/leiste/reihenfolge"), leisteReihenfolgeSchema);
}

/** Ticket 251: setzt die Plätze von Geschwistern gleicher Art im Reiter "Ordner". */
export async function leisteOrdnen(ids: string[]): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden("/api/leiste/reihenfolge", { ids } satisfies LeisteReihenfolgeSetzen, "PUT"));
}

/** Alle Termine der Person, frühester zuerst. */
export async function termineLaden(): Promise<Ergebnis<Termin[]>> {
  return lesen(await holen("/api/termine"), z.array(terminSchema));
}

export async function terminAnlegen(eingabe: TerminAnlegen): Promise<Ergebnis<Termin>> {
  return lesen(await senden("/api/termine", eingabe), terminSchema);
}

export async function terminAendern(id: string, aenderung: TerminAendern): Promise<Ergebnis<Termin>> {
  return lesen(await senden(`/api/termine/${encodeURIComponent(id)}`, aenderung, "PATCH"), terminSchema);
}

export async function terminLoeschen(id: string): Promise<Ergebnis<null>> {
  return ohneInhalt(
    await abrufen(`/api/termine/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "same-origin" }),
  );
}

/** Ticket 595: "Erledigt" löscht den Termin und sagt, ob damit die Planung seines Themas endet. */
export async function terminErledigen(id: string): Promise<Ergebnis<TerminErledigt>> {
  return lesen(await senden(`/api/termine/${encodeURIComponent(id)}/erledigt`, {}), terminErledigtSchema);
}

/** Ticket 393: die externen Kalender der Person, ohne Link, und ihre Termine. */
export async function externeKalenderLaden(): Promise<Ergebnis<ExterneKalender>> {
  return lesen(await holen("/api/kalender-extern"), externeKalenderSchema);
}

/** Ticket 393: verbindet einen iCal-Link. Der Server liest ihn sofort und gibt den neuen Stand zurück. */
export async function kalenderVerbinden(link: string): Promise<Ergebnis<ExterneKalender>> {
  return lesen(await senden("/api/kalender-extern", { link }), externeKalenderSchema);
}

/** Ticket 393: liest Kalender neu, deren letzter Abruf über eine Stunde zurückliegt. */
export async function externeKalenderAktualisieren(): Promise<Ergebnis<ExterneKalender>> {
  return lesen(await senden("/api/kalender-extern/aktualisieren", {}), externeKalenderSchema);
}

/** Ticket 393: "Trennen" löscht den Link und alle übernommenen Termine. */
export async function kalenderTrennen(id: string): Promise<Ergebnis<null>> {
  return ohneInhalt(
    await abrufen(`/api/kalender-extern/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "same-origin" }),
  );
}

/** Ticket 108: legt ein Todo an, gelesen wird es mit den Inhalten der Art "todos". */
export async function todoAnlegen(eingabe: TodoAnlegen): Promise<Ergebnis<InhaltEintrag>> {
  return lesen(await senden("/api/todos", eingabe), inhaltEintragSchema);
}

export async function todoAendern(id: string, aenderung: TodoAendern): Promise<Ergebnis<InhaltEintrag>> {
  return lesen(await senden(`/api/todos/${encodeURIComponent(id)}`, aenderung, "PATCH"), inhaltEintragSchema);
}

/** Ticket 359: die Tages-Todos von heute und die grauen früherer Tage. */
export async function tagesTodosLaden(): Promise<Ergebnis<TagesTodos>> {
  return lesen(await holen("/api/tages-todos"), tagesTodosSchema);
}

/** Ticket 583: der Plan der Person. */
export async function planungLaden(): Promise<Ergebnis<Planung>> {
  return lesen(await holen("/api/planung"), planungSchema);
}

export async function planungZeitSpeichern(aenderung: PlanungZeitAendern, verlassen = false): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden("/api/planung/zeit", aenderung, "PATCH", undefined, verlassen));
}

/** Ticket 583: nimmt ein Thema in den Plan. Antwort: der ganze Plan. */
export async function planungThemaWaehlen(themaId: string): Promise<Ergebnis<Planung>> {
  return lesen(await senden("/api/planung/themen", { themaId }), planungSchema);
}

export async function planungTeilSpeichern(id: string, aenderung: PlanungTeilAendern, verlassen = false): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden(`/api/planung/themen/${encodeURIComponent(id)}`, aenderung, "PATCH", undefined, verlassen));
}

/** Ticket 583: nimmt ein Thema aus dem Plan, seine Angaben kommen in den Papierkorb. */
export async function planungTeilEntfernen(id: string): Promise<Ergebnis<null>> {
  return ohneInhalt(await entfernen(`/api/planung/themen/${encodeURIComponent(id)}`));
}

/** Ticket 583: "Ziel genauer machen", schickt die Antwort an den KI-Anbieter. */
export async function zielGenauer(id: string, antwort: string): Promise<Ergebnis<ZielGenauer>> {
  return lesen(await senden(`/api/planung/themen/${encodeURIComponent(id)}/ziel-genauer`, { antwort }), zielGenauerSchema);
}

/** Ticket 600: legt die Planung aller Themen mit ihren künftigen Lernterminen in den Papierkorb. */
export async function planungAbbrechen(): Promise<Ergebnis<null>> {
  return ohneInhalt(await entfernen("/api/planung"));
}

/** Ticket 583: trägt die bestätigten Lerntermine ein, anstelle der künftigen aus der Planung. */
export async function lerntermineBestaetigen(lerntermine: PlanungLerntermin[], dazu = false): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden("/api/planung/lerntermine", { lerntermine, dazu }, "PUT"));
}

/** Ticket 359: "Zurückholen" mit einer ID, "Alle zurückholen" mit allen grauen. */
export async function tagesTodosZurueckholen(ids: string[]): Promise<Ergebnis<TagesTodos>> {
  return lesen(await senden("/api/tages-todos/zurueckholen", { ids }), tagesTodosSchema);
}

/** Ticket 360: teilt ein Tages-Todo in mindestens zwei kleinere auf. */
export async function tagesTodoAufteilen(id: string, schritte: string[]): Promise<Ergebnis<TagesTodos>> {
  return lesen(await senden(`/api/tages-todos/${encodeURIComponent(id)}/aufteilen`, { schritte }), tagesTodosSchema);
}

/** Ticket 360: "Turny schlägt Schritte vor". */
export async function tagesSchritteVorschlagen(id: string): Promise<Ergebnis<SchritteVorschlag>> {
  return lesen(await senden(`/api/tages-todos/${encodeURIComponent(id)}/schritte-vorschlagen`, {}), schritteVorschlagSchema);
}

/** Ticket 359: Turned ist seit einer Minute offen, das zählt als Öffnen. */
export async function geoeffnetMelden(): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden("/api/tages-todos/geoeffnet", {}));
}

function entfernen(pfad: string): Promise<Response> {
  return abrufen(pfad, { method: "DELETE", credentials: "same-origin" });
}

/** Ticket 99: "Löschen" an einer Notiz, Skizze, einem Diagramm oder Todo legt den Eintrag in den Papierkorb. */
export async function inPapierkorbLegen(art: "notiz" | "skizze" | "diagramm" | "todo" | "tagebuch", id: string): Promise<Ergebnis<null>> {
  const pfad = { notiz: "notizen", skizze: "skizzen", diagramm: "diagramme", todo: "todos", tagebuch: "tagebuch" }[art];
  return ohneInhalt(await entfernen(`/api/${pfad}/${encodeURIComponent(id)}`));
}

/** Ticket 190: legt den Ordner samt Inhalt in den Papierkorb. */
export async function ordnerLoeschen(id: string): Promise<Ergebnis<null>> {
  return ohneInhalt(await entfernen(`/api/ordner/${encodeURIComponent(id)}`));
}

/** Ticket 190: wie viel am Thema hängt, für die Warnung vor dem Löschen. */
export async function themaUmfangLaden(id: string): Promise<Ergebnis<ThemaUmfang>> {
  return lesen(await holen(`/api/themen/${encodeURIComponent(id)}/umfang`), themaUmfangSchema);
}

/** Ticket 190: legt das Thema mit dem Gewählten in den Papierkorb, das übrige kommt unter "Nicht zugeordnet". */
export async function themaLoeschen(id: string, wahl: ThemaLoeschenWahl): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden(`/api/themen/${encodeURIComponent(id)}`, wahl, "DELETE"));
}

/** Ticket 198: was an der Session hängt und zur Wahl steht, für die Warnung vor dem Löschen. */
export async function sessionUmfangLaden(id: string): Promise<Ergebnis<SessionUmfang>> {
  return lesen(await holen(`/api/sessions/${encodeURIComponent(id)}/umfang`), sessionUmfangSchema);
}

/** Ticket 221: was mit der Session in ein anderes Thema geht, für die Meldung davor. */
export async function sessionUmzugLaden(id: string, nachOben = false): Promise<Ergebnis<SessionUmzug>> {
  return lesen(await holen(`/api/sessions/${encodeURIComponent(id)}/umzug${nachOben ? "?nach=oben" : ""}`), sessionUmzugSchema);
}

/** Ticket 198: legt die Session mit dem Gewählten in den Papierkorb. */
export async function sessionLoeschen(id: string, wahl: SessionLoeschenWahl): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden(`/api/sessions/${encodeURIComponent(id)}`, wahl, "DELETE"));
}

/** Ticket 99: Was im Papierkorb liegt, zuletzt Gelöschtes zuerst. */
export async function papierkorbLaden(): Promise<Ergebnis<PapierkorbEintrag[]>> {
  return lesen(await holen("/api/papierkorb"), papierkorbEintragSchema.array());
}

/** Ticket 99: holt einen Eintrag aus dem Papierkorb zurück an seinen Ort. */
export async function wiederherstellen(art: PapierkorbEintragArt, id: string): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden(`/api/papierkorb/${art}/${encodeURIComponent(id)}/wiederherstellen`, {}));
}

/** Ticket 99: "Papierkorb leeren" löscht alles darin endgültig. */
export async function papierkorbLeeren(): Promise<Ergebnis<null>> {
  return ohneInhalt(await entfernen("/api/papierkorb"));
}

/** Adresse der ICS-Datei mit allen Terminen. Ein Link darauf lädt sie herunter. */
export const TERMINE_ICS = "/api/termine.ics";

/** Adresse der Dokumente eines Themas, mit `themaId` null die unter "Nicht zugeordnet". */
function dokumentePfad(themaId: string | null): string {
  return themaId === null ? "/api/dokumente" : `/api/themen/${encodeURIComponent(themaId)}/dokumente`;
}

/** Die Dokumente eines Themas. Mit `themaId` null die unter "Nicht zugeordnet" (Tickets 68 und 81). */
export async function dokumenteLaden(themaId: string | null): Promise<Ergebnis<Dokument[]>> {
  return lesen(await holen(dokumentePfad(themaId)), dokumentSchema.array());
}

/** Legt ein Dokument unter "Nicht zugeordnet" oder in einem Ordner in den Papierkorb (Tickets 81 und 189). */
export async function dokumentLoeschen(id: string): Promise<Ergebnis<null>> {
  return ohneInhalt(
    await abrufen(`/api/dokumente/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "same-origin" }),
  );
}

/** Ticket 189: bricht einen Upload ab, der noch eingelesen wird, und löscht das Dokument sofort endgültig. */
export async function uploadAbbrechen(id: string): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden(`/api/dokumente/${encodeURIComponent(id)}/abbrechen`, {}));
}

/**
 * Gibt ein Dokument unter "Nicht zugeordnet" oder in einem Ordner einem Thema oder einer offenen Session (Ticket 81).
 * Ticket 98: Mit `ordnerId` legt es das Dokument in einen Ordner, mit null unter "Nicht zugeordnet".
 */
export async function dokumentEinordnen(id: string, ziel: DokumentEinordnen): Promise<Ergebnis<Dokument>> {
  return lesen(await senden(`/api/dokumente/${encodeURIComponent(id)}`, ziel, "PATCH"), dokumentSchema);
}

/** Ein Dokument mit dem eingelesenen Text jeder Seite, für die Textansicht von Transkripten. */
export async function dokumentInhaltLaden(id: string): Promise<Ergebnis<DokumentInhalt>> {
  return lesen(await holen(`/api/dokumente/${encodeURIComponent(id)}`), dokumentInhaltSchema);
}

/**
 * Ticket 126: der Satz der belegten Stelle aus dem gespeicherten Seitentext, für den geöffneten Beleg. Bei `seite` null
 * gilt die Zeitmarke. Ticket 130: Bei einer Seite sucht der Server das `zitat` aus der Marke, sonst den Satz mit den
 * Kernwörtern der `aussage`, und liefert die Stelle als Zeichenbereich mit. Ticket 132: Nennt die Marke `zeilen`, gibt
 * der Server den Text dieser Zeilen, und einen Fehler, wenn es sie nicht gibt.
 */
export async function belegAusschnittLaden(
  dokumentId: string,
  stelle: { seite: number | null; zeitmarke: string | null; zeilen: string | null; zitat: string; aussage: string },
): Promise<Ergebnis<BelegAusschnitt>> {
  const abfrage: Record<string, string> =
    stelle.seite === null
      ? { zeitmarke: stelle.zeitmarke ?? "" }
      : stelle.zeilen !== null
        ? { seite: String(stelle.seite), zeilen: stelle.zeilen }
        : { seite: String(stelle.seite), zitat: stelle.zitat, aussage: stelle.aussage };
  return lesen(
    await holen(`/api/dokumente/${encodeURIComponent(dokumentId)}/ausschnitt?${new URLSearchParams(abfrage).toString()}`),
    belegAusschnittSchema,
  );
}

/** Sucht mit der Suche auf dem Server in allen Dokumenten der Person, bester Treffer zuerst (Ticket 14). */
/** Ticket 207: Mit `nurNichtZugeordnet` nur in den Dokumenten unter "Nicht zugeordnet". */
export async function suchen(q: string, nurNichtZugeordnet = false): Promise<Ergebnis<Suchergebnis>> {
  const parameter = new URLSearchParams({ q, ...(nurNichtZugeordnet ? { filter: "nicht_zugeordnet" } : {}) });
  return lesen(await holen(`/api/suche?${parameter.toString()}`), suchergebnisSchema);
}

/** Adresse der hochgeladenen Datei. Lector lädt das PDF selbst von dort. */
export function dokumentDatei(id: string): string {
  return `/api/dokumente/${encodeURIComponent(id)}/datei`;
}

/**
 * Die Angabe "Transkript" für .txt und .md, mit Zeitstempelformat und beim Format "eigen" dem Beispiel und wo der
 * Stempel in der Zeile steht.
 */
export interface TranskriptAngabe {
  zeitstempelformat: Zeitstempelformat;
  zeitstempelBeispiel: string;
  zeitstempelPosition: ZeitstempelPosition;
}

/** Ticket 492: legt die drei Probe-PDFs zum Brotbacken ins Thema, mit null ohne Thema (Ticket 681). Sie kommen vom Server, nicht vom Rechner der Person. */
export async function probePdfsHinzufuegen(themaId: string | null): Promise<Ergebnis<DokumentHochgeladen[]>> {
  return lesen(await senden(themaId === null ? "/api/probe-pdfs" : `/api/themen/${encodeURIComponent(themaId)}/probe-pdfs`, {}), dokumentHochgeladenSchema.array());
}

/**
 * Lädt eine Datei in ein Thema hoch, mit `themaId` null ohne Thema (Ticket 68). `nichtVertraulich` ist das Häkchen im Dialog: Ohne lehnt der Server ab.
 * `transkript`: Die Person gibt eine .txt- oder .md-Datei als Transkript an. Ohne ist sie Text.
 * Der Server liest die Datei danach im Hintergrund ein, bis der Status nicht mehr "wird_eingelesen" ist.
 */
export async function dokumentHochladen(
  themaId: string | null,
  datei: File,
  nichtVertraulich: boolean,
  transkript: TranskriptAngabe | null = null,
  ausschnitt: { ersteSeite: number; originalseiten: number[] | null; bildseiten: number[] } | null = null,
): Promise<Ergebnis<DokumentHochgeladen>> {
  const formular = new FormData();
  formular.set("datei", datei);
  if (nichtVertraulich) formular.set("nichtVertraulich", "true");
  // Tickets 66 und 629: `datei` enthält dann schon nur die gewählten Seiten.
  if (ausschnitt) {
    formular.set("ersteSeite", String(ausschnitt.ersteSeite));
    if (ausschnitt.originalseiten) formular.set("originalseiten", JSON.stringify(ausschnitt.originalseiten));
    formular.set("bildseiten", JSON.stringify(ausschnitt.bildseiten));
  }
  if (transkript) {
    formular.set("transkript", "true");
    formular.set("zeitstempelformat", transkript.zeitstempelformat);
    if (transkript.zeitstempelformat === "eigen") {
      formular.set("zeitstempelBeispiel", transkript.zeitstempelBeispiel);
      formular.set("zeitstempelPosition", transkript.zeitstempelPosition);
    }
  }
  const antwort = await abrufen(dokumentePfad(themaId), {
    method: "POST",
    credentials: "same-origin",
    body: formular,
  });
  return lesen(antwort, dokumentHochgeladenSchema);
}

/** Turny schlägt Lernziele vor, aus dem Material des Themas oder ohne Material aus dem Namen. Speichert nichts. */
export async function lernzielVorschlagHolen(themaId: string, eingabe: VorschlagImThema = {}, signal?: AbortSignal): Promise<Ergebnis<LernzielVorschlag[]>> {
  return lesen(
    await senden(`/api/themen/${encodeURIComponent(themaId)}/lernziele/vorschlag`, eingabe, "POST", signal),
    lernzielVorschlagListeSchema,
  );
}

/**
 * Ticket 422: Turny sucht zur Umschreibung unter Exakt-Werte die Zahlen im Material, das die Person in "Neue Session"
 * ohne Thema gewählt hat. Gibt die bisherige Liste mit den neuen Zahlen dahinter zurück.
 */
export async function exaktWerteVorschlagenOhneThema(eingabe: ExaktVorschlagOhneThema): Promise<Ergebnis<ExaktVorschlag[]>> {
  return lesen(await senden("/api/exakt-werte/vorschlag", eingabe), exaktVorschlagSchema.array());
}

/** Ticket 294: Turnys Vorschlag für eine neue Session ohne Thema aus dem gewählten Material und dem Schwerpunkt. */
export async function lernzielVorschlagOhneThema(eingabe: VorschlagOhneThema, signal?: AbortSignal): Promise<Ergebnis<LernzielVorschlag[]>> {
  return lesen(await senden("/api/lernziele/vorschlag", eingabe, "POST", signal), lernzielVorschlagListeSchema);
}

export async function lernzieleLaden(themaId: string): Promise<Ergebnis<Lernziel[]>> {
  return lesen(await holen(`/api/themen/${encodeURIComponent(themaId)}/lernziele`), lernzielListeSchema);
}

/** Ticket 35: Priorität ändern oder selbst abhaken. Gibt das geänderte Lernziel zurück. */
export async function lernzielAendern(id: string, aenderung: LernzielAendern): Promise<Ergebnis<Lernziel>> {
  return lesen(await senden(`/api/lernziele/${encodeURIComponent(id)}`, aenderung, "PATCH"), lernzielSchema);
}

/** Ticket 304: "Ganz löschen" legt das Lernziel in den Papierkorb. */
export async function lernzielLoeschen(id: string): Promise<Ergebnis<null>> {
  return ohneInhalt(await entfernen(`/api/lernziele/${encodeURIComponent(id)}`));
}

/** Ticket 218: der gemeinsame Plan der Lernziele eines Themas. */
export async function lernzielplanLaden(themaId: string): Promise<Ergebnis<Themenplan>> {
  return lesen(await holen(`/api/themen/${encodeURIComponent(themaId)}/lernzielplan`), themenplanSchema);
}

/** Ticket 168: speichert den ganzen Plan der Lernziele. */
export async function lernzielplanSpeichern(themaId: string, plan: Lernzielplan): Promise<Ergebnis<Themenplan>> {
  return lesen(await senden(`/api/themen/${encodeURIComponent(themaId)}/lernzielplan`, plan, "PUT"), themenplanSchema);
}

/** Ticket 377: die Pfeile und Lernziele einer Session ohne Thema. */
export async function sessionPfeileLaden(sessionId: string): Promise<Ergebnis<SessionPfeile>> {
  return lesen(await holen(`/api/sessions/${encodeURIComponent(sessionId)}/lernzielplan`), sessionPfeileSchema);
}

/** Ticket 377: speichert alle Pfeile einer Session ohne Thema. */
export async function sessionPfeileSpeichern(sessionId: string, pfeile: Lernzielplan["pfeile"]): Promise<Ergebnis<SessionPfeile>> {
  return lesen(await senden(`/api/sessions/${encodeURIComponent(sessionId)}/lernzielplan`, { pfeile }, "PUT"), sessionPfeileSchema);
}

/**
 * Ticket 223: Pfad der Session von Hand ab dem laufenden Stück, siehe `src/server/pfad-von-hand.ts`. Code `geaendert`:
 * Turny oder ein anderes Fenster hat den Plan inzwischen geändert.
 */
export async function pfadSetzen(sessionId: string, eingabe: PfadSetzen): Promise<Ergebnis<Session>> {
  return lesen(await senden(`/api/sessions/${encodeURIComponent(sessionId)}/pfad`, eingabe, "PUT"), sessionSchema);
}

/**
 * Tickets 553 und 593: "Als Nächstes lernen". Turny wechselt sofort zum Lernziel, als Stream. `bereits_erledigt`: Das
 * Lernziel ist schon an der Reihe oder abgeschlossen, es kommt nichts.
 */
export async function alsNaechstesLernen(
  sessionId: string,
  lernziel: string,
  beiEreignis: (e: TurnyEreignis) => void,
  signal?: AbortSignal,
): Promise<"bereits_erledigt" | "gelesen"> {
  const antwort = await senden(`/api/sessions/${encodeURIComponent(sessionId)}/als-naechstes`, { lernziel }, "POST", signal);
  if (antwort.status === 409) return "bereits_erledigt";
  await ereignisseLesen(antwort, beiEreignis);
  return "gelesen";
}

/** Ticket 218: "Vorschlag von Turny", zurück zu Turnys letztem eigenen Vorschlag. */
export async function lernzielplanZuruecksetzen(themaId: string): Promise<Ergebnis<Themenplan>> {
  return lesen(
    await abrufen(`/api/themen/${encodeURIComponent(themaId)}/lernzielplan`, { method: "DELETE", credentials: "same-origin" }),
    themenplanSchema,
  );
}

/** Ticket 35: Zahlen für die Grafik "Sicherheit gegen Ergebnis". */
export async function sicherheitLaden(themaId: string): Promise<Ergebnis<SicherheitZahl[]>> {
  return lesen(await holen(`/api/themen/${encodeURIComponent(themaId)}/sicherheit`), sicherheitZahlenSchema);
}

/** Hängt Lernziele an die des Themas an. Gibt alle Lernziele des Themas zurück. */
export async function lernzieleSpeichern(themaId: string, eingabe: LernzieleSpeichern): Promise<Ergebnis<Lernziel[]>> {
  return lesen(await senden(`/api/themen/${encodeURIComponent(themaId)}/lernziele`, eingabe), lernzielListeSchema);
}

/** Turny schreibt die Kurzbeschreibung des Themas aus Rahmen und Lernzielen. */
export async function kurzbeschreibungSchreiben(themaId: string): Promise<Ergebnis<Thema>> {
  return lesen(await senden(`/api/themen/${encodeURIComponent(themaId)}/kurzbeschreibung`, {}), themaSchema);
}

/** Zählt den Klick auf eine Attrappe. Der Server speichert pro Person und Attrappe höchstens einen. */
export async function attrappeKlicken(attrappe: Attrappe): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden(`/api/attrappen/${encodeURIComponent(attrappe)}`, null));
}

/** Die Markierungen der Person in einem PDF, nach Seite. */
export async function markierungenLaden(dokumentId: string): Promise<Ergebnis<Markierung[]>> {
  return lesen(await holen(`/api/dokumente/${encodeURIComponent(dokumentId)}/markierungen`), markierungSchema.array());
}

export async function markierungAnlegen(dokumentId: string, eingabe: MarkierungAnlegen): Promise<Ergebnis<Markierung>> {
  return lesen(await senden(`/api/dokumente/${encodeURIComponent(dokumentId)}/markierungen`, eingabe), markierungSchema);
}

/** Ändert die Notiz einer Markierung. Leer heisst: keine Notiz. */
export async function markierungAendern(id: string, aenderung: MarkierungAendern): Promise<Ergebnis<Markierung>> {
  return lesen(await senden(`/api/markierungen/${encodeURIComponent(id)}`, aenderung, "PATCH"), markierungSchema);
}

export async function markierungLoeschen(id: string): Promise<Ergebnis<null>> {
  return ohneInhalt(
    await abrufen(`/api/markierungen/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "same-origin" }),
  );
}

/** Startet eine Session mit den Feldern von "Neue Session". Den Plan schneidet Turny danach mit `planErstellen`. */
export async function sessionStarten(eingabe: SessionStarten): Promise<Ergebnis<Session>> {
  return lesen(await senden("/api/sessions", eingabe), sessionSchema);
}

/** Die offenen Sessions der Person, neueste zuerst (Ticket 81). */
export async function offeneSessionsLaden(): Promise<Ergebnis<SessionKurz[]>> {
  return lesen(await holen("/api/sessions"), sessionKurzSchema.array());
}

export async function sessionLaden(id: string): Promise<Ergebnis<Session>> {
  return lesen(await holen(`/api/sessions/${encodeURIComponent(id)}`), sessionSchema);
}

/**
 * Ordnet eine Session ohne Thema einem Thema zu. Ihre Dokumente gehen in das Thema über (Ticket 68). Mit `bestaetigt`
 * zieht auch eine Session mit Thema um (Ticket 221).
 */
export async function sessionZuordnen(
  id: string,
  themaId: string | null,
  bestaetigt = false,
  ordnerId: string | null = null,
): Promise<Ergebnis<Session>> {
  return lesen(await senden(`/api/sessions/${encodeURIComponent(id)}`, { themaId, ordnerId, bestaetigt }, "PATCH"), sessionSchema);
}

/** "Session anpassen": Ziel, Tiefe, Abfrage-Abstand, Regler und Materialtreue gelten ab dem nächsten Turn (Ticket 18). */
export async function sessionAnpassen(id: string, werte: SessionAnpassen): Promise<Ergebnis<Session>> {
  return lesen(await senden(`/api/sessions/${encodeURIComponent(id)}/einstellungen`, werte, "PATCH"), sessionSchema);
}

/** Ticket 407: die Person benennt die Session von Hand um. Der Name bleibt, auch wenn Turny später einen vorschlägt. */
export async function sessionUmbenennen(id: string, name: string): Promise<Ergebnis<Session>> {
  return lesen(await senden(`/api/sessions/${encodeURIComponent(id)}/name`, { name }, "PATCH"), sessionSchema);
}

/** Ticket 83: "Plan ändern" schaltet den Planmodus an, "Weiter lernen" wieder aus. */
export async function planmodusSchalten(id: string, an: boolean): Promise<Ergebnis<Session>> {
  return lesen(await senden(`/api/sessions/${encodeURIComponent(id)}/planmodus`, { an }), sessionSchema);
}

/** Ticket 554: "Rückgängig" unter "Plan geändert" stellt den Plan vor Turnys Änderung her. */
export async function planaenderungZuruecknehmen(id: string, nachrichtId: string): Promise<Ergebnis<Session>> {
  return lesen(await senden(`/api/sessions/${encodeURIComponent(id)}/planaenderungen/${encodeURIComponent(nachrichtId)}/rueckgaengig`, {}), sessionSchema);
}

/** Turny schneidet den Plan der Session. Hat sie schon einen, bleibt er. */
export async function planErstellen(id: string): Promise<Ergebnis<Session>> {
  return lesen(await senden(`/api/sessions/${encodeURIComponent(id)}/plan`, {}), sessionSchema);
}

/** Das Gespräch einer Session: Nachrichten, offene Frage und die Dokumente mit ihren Kürzeln für die Belege. */
export async function gespraechLaden(sessionId: string): Promise<Ergebnis<Gespraech>> {
  return lesen(await holen(`/api/sessions/${encodeURIComponent(sessionId)}/gespraech`), gespraechSchema);
}

/** Ticket 27: Unterbricht die Session oder macht mit ihr weiter. Plan und offene Frage bleiben. */
export async function sessionUnterbrechen(sessionId: string, weiter = false): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden(`/api/sessions/${encodeURIComponent(sessionId)}/${weiter ? "weitermachen" : "unterbrechen"}`, null));
}

/**
 * Ticket 27: Die Person verlässt die Session während Nacherzählung oder Reibungsfrage, dann ist sie unterbrochen.
 * `keepalive` hält die Anfrage am Leben, auch wenn die Seite gerade schliesst.
 */
export function sessionVerlassen(sessionId: string): void {
  verlassen = abrufen(`/api/sessions/${encodeURIComponent(sessionId)}/unterbrechen`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    credentials: "same-origin",
    body: "null",
    keepalive: true,
  })
    .then(() => undefined)
    .catch(() => undefined);
}

/** Die letzte Anfrage von `sessionVerlassen`. "Weitermachen" wartet auf sie, damit die Session schon unterbrochen ist. */
let verlassen: Promise<void> = Promise.resolve();

/** Ticket 258: die Sessions und Kartendecks, die zur Eingabe auf der Übersicht passen, das Passendste zuerst. */
/** `themaId`: nur Sessions und Karten dieses Themas (Ticket 570). */
export async function lernsucheLaden(anfrage: string, themaId?: string): Promise<Ergebnis<Lernsuche>> {
  await verlassen;
  return lesen(await holen(`/api/lernsuche?${new URLSearchParams({ q: anfrage, ...(themaId === undefined ? {} : { thema: themaId }) }).toString()}`), lernsucheSchema);
}

/** Ticket 241: die Themenkarten der Übersicht mit den Ständen der Lernziele je Thema. */
export async function themenkartenLaden(): Promise<Ergebnis<Themenkarte[]>> {
  await verlassen;
  return lesen(await holen("/api/themenkarten"), themenkarteSchema.array());
}

/** Ticket 27: die unterbrochenen Sessions für die Übersicht, neueste zuerst. */
export async function weitermachenLaden(): Promise<Ergebnis<Weitermachen>> {
  await verlassen;
  return lesen(await holen("/api/weitermachen"), weitermachenSchema);
}

/**
 * Ticket 27: Schliesst die Session ab. Fehlt noch eine integrative oder Transferfrage, stellt Turny sie als Stream. Sonst
 * kommt nichts, und die Nacherzählung folgt gleich.
 */
export async function sessionAbschliessen(sessionId: string, beiEreignis: (e: TurnyEreignis) => void, signal?: AbortSignal): Promise<void> {
  const antwort = await senden(`/api/sessions/${encodeURIComponent(sessionId)}/abschliessen`, null, "POST", signal);
  if (antwort.status === 204) return;
  await ereignisseLesen(antwort, beiEreignis);
}

/**
 * Ticket 94: Turny stellt nach dem Plan die Frage zum Zusammenhang der Schritte, als Stream. Ist sie nicht mehr fällig,
 * kommt nichts.
 */
export async function zusammenhangStellen(
  sessionId: string,
  beiEreignis: (e: TurnyEreignis) => void,
  /** Ticket 356: Die Person hat die Frage schon während der Planerstellung beantwortet, sie steht mit festem Wortlaut. */
  vorgemerkt = false,
  signal?: AbortSignal,
): Promise<void> {
  const antwort = await senden(`/api/sessions/${encodeURIComponent(sessionId)}/zusammenhang`, vorgemerkt ? { vorgemerkt: true } : null, "POST", signal);
  if (antwort.status === 204) return;
  await ereignisseLesen(antwort, beiEreignis);
}

/** Ticket 366: die Antwort, die die Person während der Planerstellung vorgemerkt hat, oder null. */
export async function abrufLaden(sessionId: string): Promise<Ergebnis<Abrufantwort | null>> {
  return lesen(await holen(`/api/sessions/${encodeURIComponent(sessionId)}/abruf`), abrufantwortSchema.nullable());
}

/** Ticket 366: legt die vorgemerkte Antwort auf den Server, solange der Plan fehlt. */
export async function abrufVormerken(sessionId: string, antwort: Abrufantwort): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden(`/api/sessions/${encodeURIComponent(sessionId)}/abruf`, antwort, "PUT"));
}

/** Ticket 27: Schickt die Nacherzählung oder überspringt sie. Turny bewertet sie pro Schritt. */
export async function nacherzaehlungSenden(sessionId: string, eingabe: NacherzaehlungEingabe): Promise<Ergebnis<Abschluss>> {
  return lesen(await senden(`/api/sessions/${encodeURIComponent(sessionId)}/nacherzaehlung`, eingabe), abschlussSchema);
}

/** Ticket 27: Beantwortet die Reibungsfrage oder überspringt sie. */
export async function reibungSenden(sessionId: string, eingabe: ReibungEingabe): Promise<Ergebnis<Abschluss>> {
  return lesen(await senden(`/api/sessions/${encodeURIComponent(sessionId)}/reibung`, eingabe), abschlussSchema);
}

/** Meldet "Lösung scheint falsch" zu einem abgeschlossenen Versuch. */
export async function loesungFalschMelden(versuchId: string): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden(`/api/versuche/${encodeURIComponent(versuchId)}/loesung-falsch`, null));
}

/** "Weiter" in der Grobfrage nach einer Abweichung: die gewählte Gruppe. Turny stellt die Feinfrage als Stream (Ticket 110). */
export async function gruppeWaehlen(
  sessionId: string,
  nachrichtId: string,
  eingabe: GrobfrageEingabe,
  beiEreignis: (e: TurnyEreignis) => void,
): Promise<void> {
  await ereignisseLesen(
    await senden(`/api/sessions/${encodeURIComponent(sessionId)}/grobfragen/${encodeURIComponent(nachrichtId)}`, eingabe),
    beiEreignis,
  );
}

/** Ticket 297: Das Kreuz an der Grobfrage. Die Eingabe davor gilt als Antwort, Turny antwortet als Stream. */
export async function grobfrageVerwerfen(
  sessionId: string,
  nachrichtId: string,
  beiEreignis: (e: TurnyEreignis) => void,
  signal?: AbortSignal,
): Promise<void> {
  await ereignisseLesen(
    await senden(`/api/sessions/${encodeURIComponent(sessionId)}/grobfragen/${encodeURIComponent(nachrichtId)}/verwerfen`, null, "POST", signal),
    beiEreignis,
  );
}

/** "Zurück" in der Feinfrage: Die Grobfrage steht wieder da (Ticket 110). */
export async function grobfrageZurueck(sessionId: string, nachrichtId: string): Promise<Ergebnis<null>> {
  return ohneInhalt(
    await senden(`/api/sessions/${encodeURIComponent(sessionId)}/grobfragen/${encodeURIComponent(nachrichtId)}/zurueck`, null),
  );
}

/** Ticket 172: Turny fragt nach einigen Minuten Stille nach. Die Nachfrage kommt als Stream wie ein Hinweis. */
export async function nachfrageStellen(sessionId: string, beiEreignis: (e: TurnyEreignis) => void): Promise<void> {
  await ereignisseLesen(await senden(`/api/sessions/${encodeURIComponent(sessionId)}/nachfrage`, null), beiEreignis);
}

/** Überspringt die offene Frage mit Gründen, Ticket 23. Turny antwortet als Stream wie auf eine Antwort. */
export async function frageUeberspringen(
  sessionId: string,
  eingabe: Ueberspringen,
  beiEreignis: (e: TurnyEreignis) => void,
  signal?: AbortSignal,
): Promise<void> {
  await ereignisseLesen(await senden(`/api/sessions/${encodeURIComponent(sessionId)}/ueberspringen`, eingabe, "POST", signal), beiEreignis);
}

/** Beantwortet die offene Frage im Schritt. Turnys Antwort kommt als SSE-Stream wie bei `turnySchreiben`. */
export async function schrittAntworten(
  sessionId: string,
  eingabe: SchrittEingabe,
  beiEreignis: (e: TurnyEreignis) => void,
  signal?: AbortSignal,
): Promise<void> {
  await ereignisseLesen(await senden(`/api/sessions/${encodeURIComponent(sessionId)}/turny`, eingabe, "POST", signal), beiEreignis);
}

/** Schickt eine Nebenfrage oder den Gedanken auf Turnys Rückfrage, Ticket 120. Turny antwortet als Stream. */
export async function nebenfrageSenden(
  sessionId: string,
  eingabe: NebenfrageEingabe,
  beiEreignis: (e: TurnyEreignis) => void,
  signal?: AbortSignal,
): Promise<void> {
  await ereignisseLesen(await senden(`/api/sessions/${encodeURIComponent(sessionId)}/nebenfragen`, eingabe, "POST", signal), beiEreignis);
}

/** Bittet Turny um ein Diagramm über "Visualisieren als …", Ticket 120. Er antwortet im Gespräch, als Stream. */
export async function diagrammAnfordern(
  sessionId: string,
  eingabe: DiagrammEingabe,
  beiEreignis: (e: TurnyEreignis) => void,
  signal?: AbortSignal,
): Promise<void> {
  await ereignisseLesen(await senden(`/api/sessions/${encodeURIComponent(sessionId)}/diagramm`, eingabe, "POST", signal), beiEreignis);
}

/** Ticket 556: Turnys Zeichnung in der Machart "nachbearbeitbar", geprüft vom Server. Speichert nichts. */
export async function zeichnungAnfordern(sessionId: string, eingabe: Omit<DiagrammEingabe, "machart">): Promise<Ergebnis<TurnysZeichnung>> {
  return lesen(await senden(`/api/sessions/${encodeURIComponent(sessionId)}/zeichnung`, eingabe), turnysZeichnungSchema);
}

/**
 * Meldet, dass die Person in der laufenden Minute getippt, geklickt oder gescrollt hat (Ticket 37). `lernen`: in einer
 * Session oder beim Wiederholen, nur solche Minuten zählen für die Streak (Ticket 38).
 */
export async function aktiveMinuteMelden(lernen: boolean, sessionId: string | null = null, themaId: string | null = null): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden("/api/aktivitaet", { lernen, ...(sessionId ? { sessionId } : {}), ...(themaId ? { themaId } : {}) } satisfies AktivitaetMelden));
}

/** Streak, Heatmap, XP, Lernzeitziel und Verbrauch (Ticket 38). */
export async function profilLaden(): Promise<Ergebnis<Profil>> {
  return lesen(await holen("/api/profil"), profilSchema);
}

/** Die Vorbilder der Person, neueste zuerst (Ticket 38). */
export async function vorbilderLaden(): Promise<Ergebnis<Vorbild[]>> {
  return lesen(await holen("/api/vorbilder"), vorbilderSchema);
}

export async function vorbildAnlegen(eingabe: VorbildAnlegen): Promise<Ergebnis<Vorbild>> {
  return lesen(await senden("/api/vorbilder", eingabe), vorbildSchema);
}

export async function vorbildEntfernen(id: string): Promise<Ergebnis<null>> {
  return ohneInhalt(
    await abrufen(`/api/vorbilder/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "same-origin" }),
  );
}

/** Ticket 39: ein neuer Einladungslink für einen Freund. */
export async function einladungAnlegen(): Promise<Ergebnis<Einladung>> {
  return lesen(await senden("/api/freunde/einladungen", {}), einladungSchema);
}

/** Ticket 39: die eigenen Einladungen, die noch gelten. */
export async function einladungenLaden(): Promise<Ergebnis<OffeneEinladung[]>> {
  return lesen(await holen("/api/freunde/einladungen"), z.array(offeneEinladungSchema));
}

export async function einladungWiderrufen(id: string): Promise<Ergebnis<null>> {
  return ohneInhalt(
    await abrufen(`/api/freunde/einladungen/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "same-origin" }),
  );
}

/** Ticket 39: vor dem Bestätigen nur der Benutzername der einladenden Person. */
export async function einladungVorschau(token: string): Promise<Ergebnis<{ benutzername: string }>> {
  return lesen(await holen(`/api/einladung/${encodeURIComponent(token)}`), einladungVorschauSchema);
}

export async function einladungAnnehmen(token: string): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden(`/api/einladung/${encodeURIComponent(token)}`, {}));
}

/** Tickets 39 und 182: Freunde mit Streak, XP und ob das Lernzeitziel erreicht ist, ohne Inhalte. */
export async function freundeLaden(): Promise<Ergebnis<Freund[]>> {
  return lesen(await holen("/api/freunde"), z.array(freundSchema));
}

/** Ticket 39: "Blockieren" einer Person, die man unter Freunden oder in einer Challenge sieht. */
export async function blockieren(benutzername: string): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden("/api/blockieren", { benutzername }));
}

/** Ticket 182: wen die Person blockiert hat, nach Benutzername. */
export async function blockierteLaden(): Promise<Ergebnis<string[]>> {
  return lesen(await holen("/api/blockiert"), z.array(z.string()));
}

/** Ticket 182: Blockieren zurücknehmen. Die Freundschaft kommt dabei nicht zurück. */
export async function entblocken(benutzername: string): Promise<Ergebnis<null>> {
  return ohneInhalt(
    await abrufen(`/api/blockiert/${encodeURIComponent(benutzername)}`, { method: "DELETE", credentials: "same-origin" }),
  );
}

/** Ticket 39: die Challenges der Person, eigene, beigetretene und solche mit Einladung. */
export async function challengesLaden(): Promise<Ergebnis<Challenge[]>> {
  return lesen(await holen("/api/challenges"), z.array(challengeSchema));
}

export async function challengeAnlegen(eingabe: ChallengeAnlegen): Promise<Ergebnis<{ id: string }>> {
  return lesen(await senden("/api/challenges", eingabe), z.object({ id: z.string() }));
}

/** Ticket 273: Die anlegende Person korrigiert ihre Challenge, solange niemand beigetreten ist. */
export async function challengeAendern(id: string, eingabe: ChallengeAendern): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden(`/api/challenges/${encodeURIComponent(id)}`, eingabe, "PATCH"));
}

export async function challengeEinladen(id: string, benutzername: string): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden(`/api/challenges/${encodeURIComponent(id)}/einladen`, { benutzername }));
}

/** Ticket 169: Die erstellende Person ändert den Wortlaut eines Lernziels der Liste. */
export async function challengeLernzielAendern(id: string, lernziel: string, wortlaut: string): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden(`/api/challenges/${encodeURIComponent(id)}/lernziele/${encodeURIComponent(lernziel)}`, { wortlaut }, "PATCH"));
}

/** Ticket 169: Die erstellende Person hängt Kopien eigener Lernziele an die Liste an. */
export async function challengeLernzieleHinzufuegen(id: string, lernziele: string[]): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden(`/api/challenges/${encodeURIComponent(id)}/lernziele`, { lernziele }));
}

/** Ticket 169: Die erstellende Person entfernt ein Lernziel aus der Liste. Die Kopien der Teilnehmenden bleiben. */
export async function challengeLernzielEntfernen(id: string, lernziel: string): Promise<Ergebnis<null>> {
  return ohneInhalt(
    await abrufen(`/api/challenges/${encodeURIComponent(id)}/lernziele/${encodeURIComponent(lernziel)}`, {
      method: "DELETE",
      credentials: "same-origin",
    }),
  );
}

/** Beitreten oder austreten; Austreten lehnt auch eine Einladung ab. */
export async function challengeAktion(id: string, was: "beitreten" | "austreten"): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden(`/api/challenges/${encodeURIComponent(id)}/${was}`, {}));
}

/** Setzt das Lernzeitziel, Minuten pro Tag oder pro Woche. */
export async function lernzeitzielAendern(lernzeitziel: Lernzeitziel, zielWahl?: ZielWahl): Promise<Ergebnis<Ich>> {
  return lesen(await senden("/api/ich", { lernzeitziel, ...(zielWahl ? { zielWahl } : {}) } satisfies IchAendern, "PATCH"), ichSchema);
}

export async function kartenLaden(themaId: string): Promise<Ergebnis<Karteikarte[]>> {
  return lesen(await holen(`/api/themen/${themaId}/karten`), karteikarteListeSchema);
}

/** Turny schreibt zu jedem Lernziel eine Karte. Gibt nur die neuen zurück. */
export async function kartenErstellen(themaId: string, eingabe: KartenErstellen): Promise<Ergebnis<Karteikarte[]>> {
  return lesen(await senden(`/api/themen/${themaId}/karten`, eingabe), karteikarteListeSchema);
}

/** Ticket 490: speichert eine selbst geschriebene Karte, auf Wunsch mit einem neuen Lernziel. */
export async function eigeneKarteAnlegen(themaId: string, eingabe: EigeneKarte): Promise<Ergebnis<Karteikarte>> {
  return lesen(await senden(`/api/themen/${encodeURIComponent(themaId)}/karten/eigene`, eingabe), karteikarteSchema);
}

export async function karteAendern(id: string, aenderung: KarteAendern): Promise<Ergebnis<Karteikarte>> {
  return lesen(await senden(`/api/karten/${id}`, aenderung, "PATCH"), karteikarteSchema);
}

/** Löscht eine Karte endgültig (Ticket 127). */
export async function karteLoeschen(id: string): Promise<Ergebnis<null>> {
  return ohneInhalt(await abrufen(`/api/karten/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "same-origin" }));
}

/**
 * Die Karten einer Auswahl beim Wiederholen (Ticket 32). `zeit` null: ohne Grenze. `nurFaellig`: nur fällige Karten, wie
 * auf der Übersicht. `nur`: nur Karten dieser Sets oder, Ticket 482, dieser Stapel, siehe `stapelVon`.
 */
export async function wiederholenLaden(
  wahl: WiederholWahl,
  zeit: Uhr | null,
  nurFaellig = false,
  nur: { sets?: string[]; themen?: string[] } = {},
): Promise<Ergebnis<WiederholenAuswahl>> {
  const suche = new URLSearchParams({ folge: wahl.folge });
  if (wahl.tiefe) suche.set("tiefe", wahl.tiefe);
  if (wahl.fokus) suche.set("fokus", wahl.fokus);
  if (wahl.markiert) suche.set("markiert", "1");
  if (zeit !== null) suche.set("zeit", String(zeit));
  if (nurFaellig) suche.set("faellig", "1");
  if (nur.themen?.length) suche.set("themen", nur.themen.join(","));
  if (nur.sets?.length) suche.set("sets", nur.sets.join(","));
  return lesen(await holen(`/api/wiederholen?${suche.toString()}`), wiederholenAuswahlSchema);
}

/** Ticket 482: die fälligen Karten je Thema für die Zeilen der Übersicht. */
export async function kartenthemenLaden(): Promise<Ergebnis<Kartenthema[]>> {
  return lesen(await holen("/api/wiederholen/themen"), kartenthemaSchema.array());
}

/** Ticket 498: alle Karten der Person für die grosse Ansicht der Liste. */
export async function listenkartenLaden(): Promise<Ergebnis<Listenkarte[]>> {
  return lesen(await holen("/api/wiederholen/karten"), listenkarteSchema.array());
}

/** Ticket 167: die Sessions eines Themas für die Themenseite, älteste zuerst. */
export async function themenSessionsLaden(themaId: string): Promise<Ergebnis<ThemenSession[]>> {
  return lesen(await holen(`/api/themen/${themaId}/sessions`), themenSessionSchema.array());
}

/** Ticket 33: die abgeschlossenen Sessions zum Nacherzählen beim Wiederholen. */
export async function wiederholSessionsLaden(): Promise<Ergebnis<WiederholSessionEintrag[]>> {
  return lesen(await holen("/api/wiederholen/sessions"), wiederholSessionEintragSchema.array());
}

/** Ticket 33: die Liste "Meine Fehler". */
export async function fehlerLaden(): Promise<Ergebnis<MeinFehler[]>> {
  return lesen(await holen("/api/fehler"), meinFehlerSchema.array());
}

/** Ticket 33: die Karte zu einem Fehler für "Nochmal üben". Der Server legt sie beim ersten Mal an. */
export async function fehlerKarte(id: string): Promise<Ergebnis<WiederholKarte>> {
  return lesen(await senden(`/api/fehler/${encodeURIComponent(id)}/karte`, null), wiederholKarteSchema);
}

/** Ticket 488: legt die Karte zu einem Fehler in den Papierkorb, nach Wiederholen oder Ändern erst mit `bestaetigt`. */
export function fehlerKarteZuruecknehmen(id: string, bestaetigt: boolean): Promise<Ergebnis<null>> {
  return zuruecknehmen(`/api/fehler/${encodeURIComponent(id)}/karte`, bestaetigt);
}

/** Die Frage einer Karte, wie die Wiederholung sie zeigt: gesperrt wörtlich, sonst von Turny umformuliert. */
export async function kartenFrageLaden(id: string): Promise<Ergebnis<KartenFrage>> {
  return lesen(await senden(`/api/karten/${encodeURIComponent(id)}/frage`, {}), kartenFrageSchema);
}

/** Hält die Selbstbewertung fest. Der Server rechnet daraus die nächste Fälligkeit nach FSRS. */
export async function wiederholungSenden(id: string, eingabe: WiederholungEingabe): Promise<Ergebnis<Karteikarte>> {
  return lesen(await senden(`/api/karten/${encodeURIComponent(id)}/wiederholung`, eingabe), karteikarteSchema);
}

/** Ticket 626: die Schachpartie gegen den Bot. Jeder Weg gibt den neuen Stand zurück. */
export async function schachLaden(): Promise<Ergebnis<SchachAntwort>> {
  return lesen(await holen("/api/schach"), schachAntwortSchema);
}

/** Beginnt eine Partie und ersetzt die bisherige. Ohne passende Karte "keine_karten". */
export async function schachBeginnen(wahl: Partiewahl): Promise<Ergebnis<SchachAntwort>> {
  return lesen(await senden("/api/schach", wahl), schachAntwortSchema);
}

export async function schachZiehen(zug: Schachzug): Promise<Ergebnis<SchachAntwort>> {
  return lesen(await senden("/api/schach/zug", zug), schachAntwortSchema);
}

export async function schachkarteBewerten(eingabe: SchachkarteEingabe): Promise<Ergebnis<SchachAntwort>> {
  return lesen(await senden("/api/schach/karte", eingabe), schachAntwortSchema);
}

export async function schachAufgeben(): Promise<Ergebnis<SchachAntwort>> {
  return lesen(await senden("/api/schach/aufgeben", {}), schachAntwortSchema);
}

/** Ticket 673: Karten aus einer Textdatei von Anki, zuerst als Vorschau, mit `uebernehmen` wirklich. */
export async function ankiImportieren(themaId: string, eingabe: AnkiImport): Promise<Ergebnis<AnkiImportAntwort>> {
  return lesen(await senden(`/api/themen/${encodeURIComponent(themaId)}/karten/anki`, eingabe), ankiImportAntwortSchema);
}

/** Adresse der Textdatei für Anki mit allen Karten des Themas. */
export function ankiExportPfad(themaId: string): string {
  return `/api/themen/${themaId}/karten/anki`;
}

/** Die Zwischenfrage, die die Person jetzt sehen soll, oder null, wenn es keine gibt (Ticket 26). */
export async function zwischenfrageLaden(sessionId: string): Promise<Ergebnis<Zwischenfrage | null>> {
  const antwort = await holen(`/api/sessions/${encodeURIComponent(sessionId)}/zwischenfrage`);
  if (antwort.status === 204) return { ok: true, wert: null };
  return lesen(antwort, zwischenfrageSchema);
}

/** Ticket 154: Das Lesezeichen an einer Abfragefrage speichert sie als Karteikarte zu ihrem Lernziel. */
export async function lesezeichenSetzen(versuchId: string): Promise<Ergebnis<true>> {
  const antwort = await abrufen(`/api/versuche/${encodeURIComponent(versuchId)}/lesezeichen`, { method: "POST", credentials: "same-origin" });
  return antwort.ok ? { ok: true, wert: true } : fehlerLesen(antwort);
}

/** Ticket 154: Der zweite Klick auf das Lesezeichen legt die Karte in den Papierkorb, nach Änderung erst mit `bestaetigt`. */
export function lesezeichenZuruecknehmen(versuchId: string, bestaetigt: boolean): Promise<Ergebnis<null>> {
  return zuruecknehmen(`/api/versuche/${encodeURIComponent(versuchId)}/lesezeichen`, bestaetigt);
}

/** Energie oder verfügbare Zeit aus der Energiefrage. */
/** Ticket 385: ein Dreh am Glücksrad. Der Server wählt das Feld und zählt eine Socke ab, ohne Socke "keine_socke". */
export async function gluecksradDrehen(eingabe: GluecksradDreh): Promise<Ergebnis<GluecksradErgebnis>> {
  return lesen(await senden("/api/gluecksrad", eingabe), gluecksradErgebnisSchema);
}

/** Ticket 227: Turnys Strickstück ist fertig, der Server zählt es für das Profil. */
export async function strickstueckFertig(): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden("/api/strickstueck", {}));
}

export async function befindenSenden(sessionId: string, eingabe: BefindenEingabe): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden(`/api/sessions/${encodeURIComponent(sessionId)}/befinden`, eingabe));
}

/** Die Antwort auf eine Wiederholung oder Karteikarte in der Zwischenfrage. Zurück kommen die Punkte zur Selbstbewertung (Ticket 156). */
export async function zwischenfrageAntworten(
  sessionId: string,
  eingabe: ZwischenfrageAntwortEingabe,
): Promise<Ergebnis<ZwischenfrageAntwort>> {
  return lesen(
    await senden(`/api/sessions/${encodeURIComponent(sessionId)}/zwischenfrage/antwort`, eingabe),
    zwischenfrageAntwortSchema,
  );
}

/** Ticket 156: die Selbstbewertung der Zwischenfrage, abgehakte Bewertungspunkte oder das Ergebnis der Karteikarte. */
export async function zwischenfrageBewerten(
  sessionId: string,
  eingabe: ZwischenfrageBewertungEingabe,
): Promise<Ergebnis<ZwischenfrageErgebnis>> {
  return lesen(
    await senden(`/api/sessions/${encodeURIComponent(sessionId)}/zwischenfrage/bewertung`, eingabe),
    zwischenfrageErgebnisSchema,
  );
}

/** Die Mitschrift der Session (Ticket 28). */
export async function mitschriftLaden(sessionId: string): Promise<Ergebnis<Mitschrift>> {
  return lesen(await holen(`/api/sessions/${encodeURIComponent(sessionId)}/mitschrift`), mitschriftSchema);
}

/**
 * "In die Mitschrift" (Ticket 186): die ganze Antwort von Turny oder nur `auswahl`, der darin markierte Text. Bei
 * "umformuliert" schreibt das günstige Modell, die Antwort kommt, wenn es fertig ist.
 */
export async function mitschriftEintragen(sessionId: string, eintrag: InDieMitschrift): Promise<Ergebnis<Mitschrift>> {
  return lesen(
    await senden(`/api/sessions/${encodeURIComponent(sessionId)}/mitschrift/eintraege`, eintrag),
    mitschriftSchema,
  );
}

/** Sperrt oder löst die Mitschrift, oder speichert sie als Markdown. */
export async function mitschriftAendern(sessionId: string, aenderung: MitschriftAendern, verlassen = false): Promise<Ergebnis<Mitschrift>> {
  return lesen(await senden(`/api/sessions/${encodeURIComponent(sessionId)}/mitschrift`, aenderung, "PATCH", undefined, verlassen), mitschriftSchema);
}

/** "Neu ordnen" (Ticket 201). Wartet auf das günstige Modell. 409: Die Mitschrift ist gesperrt oder steht inzwischen anders. */
export async function mitschriftNeuOrdnen(sessionId: string, wahl: MitschriftOrdnen): Promise<Ergebnis<NeuGeordnet>> {
  return lesen(await senden(`/api/sessions/${encodeURIComponent(sessionId)}/mitschrift/neu-ordnen`, wahl), neuGeordnetSchema);
}

/** Ticket 263: der Zurück-Knopf der Mitschrift, nimmt die jüngste Änderung zurück. 409: Der Stand passt nicht mehr zu ihr. */
export async function mitschriftZurueck(sessionId: string): Promise<Ergebnis<Mitschrift>> {
  return lesen(await senden(`/api/sessions/${encodeURIComponent(sessionId)}/mitschrift/zurueck`, {}), mitschriftSchema);
}

/** Ticket 174: was Turny in der Session liest, mit den Schaltern und dem Füllstand. */
export async function kontextLaden(sessionId: string): Promise<Ergebnis<Kontext>> {
  return lesen(await holen(`/api/sessions/${encodeURIComponent(sessionId)}/kontext`), kontextSchema);
}

/** Legt einen Schalter um, fügt ein Dokument oder eine Notiz hinzu oder entfernt sie. Gilt ab dem nächsten Turn. */
export async function kontextAendern(sessionId: string, aenderung: KontextAendern): Promise<Ergebnis<Kontext>> {
  return lesen(await senden(`/api/sessions/${encodeURIComponent(sessionId)}/kontext`, aenderung, "PUT"), kontextSchema);
}

/** Ticket 42: erstellt ein E-Learning. Die Antwort nennt das Token für den Link `/e/<token>`. */
export async function eLearningErstellen(eingabe: ELearningErstellen): Promise<Ergebnis<ELearningErstellt>> {
  return lesen(await senden("/api/e-learnings", eingabe), eLearningErstelltSchema);
}

/** Ticket 489: Karteikarten des Themas und Dokumente seiner Sessions, zur Wahl im Assistenten. */
export async function eLearningAuswahlLaden(themaId: string): Promise<Ergebnis<ELearningAuswahl>> {
  return lesen(await holen(`/api/themen/${encodeURIComponent(themaId)}/e-learning-auswahl`), eLearningAuswahlSchema);
}

/** Ticket 42: die eigenen E-Learnings, neueste zuerst. */
export async function eLearningsLaden(): Promise<Ergebnis<ELearningEintrag[]>> {
  return lesen(await holen("/api/e-learnings"), z.array(eLearningEintragSchema));
}

/** Ticket 155: die gespeicherte Auswahl eines eigenen E-Learnings, zum Ändern. */
export async function eLearningVorgabeLaden(id: string): Promise<Ergebnis<ELearningVorgabe>> {
  return lesen(await holen(`/api/e-learnings/${encodeURIComponent(id)}`), eLearningVorgabeSchema);
}

/** Ticket 155: speichert eine neue Fassung unter demselben Link und Passwort. */
export async function eLearningFassungSpeichern(id: string, eingabe: ELearningNeueFassung): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden(`/api/e-learnings/${encodeURIComponent(id)}`, eingabe, "PUT"));
}

/** Ticket 155: was die neuste Fassung am kopierten Thema ändert, null ohne neue Fassung. */
export async function neueFassungLaden(themaId: string): Promise<Ergebnis<ELearningNeuerung | null>> {
  return lesen(await holen(`/api/themen/${encodeURIComponent(themaId)}/e-learning-fassung`), eLearningNeuerungSchema.nullable());
}

/** Ticket 155: übernimmt die Fassung oder blendet den Hinweis aus. 409, wenn es inzwischen eine neuere gibt. */
export async function eLearningFassungWaehlen(themaId: string, wahl: ELearningFassungWahl): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden(`/api/themen/${encodeURIComponent(themaId)}/e-learning-fassung`, wahl));
}

/** Ticket 42: löscht Link und Fassung. Kopien bei Lernenden bleiben. */
export async function eLearningLoeschen(id: string): Promise<Ergebnis<null>> {
  return ohneInhalt(await abrufen(`/api/e-learnings/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "same-origin" }));
}

/** Ticket 42: öffnet ein E-Learning als neue Kopie. 403 falsches Passwort, 429 gesperrt, 404 unbekannter Link. */
export async function eLearningOeffnen(token: string, passwort: string): Promise<Ergebnis<ELearningGeoeffnet>> {
  return lesen(await senden("/api/e-learnings/oeffnen", { token, passwort }), eLearningGeoeffnetSchema);
}

/**
 * Ticket 650: Stand eines langen Vorgangs auf dem Server. "keiner" oder "laeuft", sonst das Ergebnis, geprüft mit `schema`,
 * als wäre es die Antwort auf die ursprüngliche Anfrage. Ein fertiges Ergebnis gibt der Server nur einmal heraus.
 */
export async function vorgangsstandLesen<T>(weg: string, schema: z.ZodType<T>): Promise<"keiner" | "laeuft" | Ergebnis<T>> {
  const antwort = await holen(`/api/vorgaenge?weg=${encodeURIComponent(weg)}`);
  if (!antwort.ok) return "keiner";
  const stand = vorgangsstandSchema.parse(await antwort.json());
  if (stand.art !== "fertig") return stand.art;
  const ursprung = new Response(JSON.stringify(stand.antwort), { status: stand.status, headers: { "content-type": "application/json" } });
  return lesen(ursprung, schema);
}

/** Ticket 681: woran der Server für die Person arbeitet und was nicht abgeholt ist. Leer, wenn er es nicht sagt. */
export async function vorgaengeLaden(): Promise<Vorgangsliste> {
  const antwort = await holen("/api/vorgaenge");
  const liste = antwort.ok ? vorgangslisteSchema.safeParse(await antwort.json().catch(() => null)) : null;
  return liste?.success ? liste.data : [];
}

/** Ticket 681: bricht einen laufenden Vorschlag ab oder vergisst ein fertiges Ergebnis. */
export async function vorgangVergessen(weg: string): Promise<void> {
  await senden(`/api/vorgaenge?weg=${encodeURIComponent(weg)}`, null, "DELETE");
}
