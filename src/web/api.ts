import { z } from "zod";
import {
  meldungenSchema,
  type Meldung,
  type MeldungEingabe,
  lernzielSchema,
  themenplanSchema,
  type Themenplan,
  type Lernzielplan,
  sicherheitZahlenSchema,
  type LernzielAendern,
  type SicherheitZahl,
  diagrammSchema,
  type Diagramm,
  type KontoLoeschen,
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
  umschriftSchema,
  type Umschrift,
  inhaltEintragSchema,
  type InhaltArt,
  type InhaltEintrag,
  type Skizze,
  type SkizzeImBaum,
  type SkizzeKurz,
  type SkizzeSzene,
  type Attrappe,
  type DiagrammEingabe,
  type NebenfrageEingabe,
  dokumentHochgeladenSchema,
  type DokumentHochgeladen,
  belegAusschnittSchema,
  dokumentInhaltSchema,
  dokumentSchema,
  type BelegAusschnitt,
  type DokumentInhalt,
  suchergebnisSchema,
  type Suchergebnis,
  fehlerSchema,
  gespraechSchema,
  type Gespraech,
  abschlussSchema,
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
  profilSchema,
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
  type Challenge,
  type ChallengeAnlegen,
  type Vorbild,
  type VorbildAnlegen,
  type Lernzeitziel,
  type Profil,
  ordnerSchema,
  terminSchema,
  themaSchema,
  themenUebersichtSchema,
  type Ordner,
  type OrdnerReihenfolge,
  type OrdnerAendern,
  type OrdnerAnlegen,
  type Termin,
  type TerminAnlegen,
  type TodoAendern,
  type TodoAnlegen,
  type Thema,
  type ThemaAendern,
  type ThemaAnlegen,
  type ThemenUebersicht,
  turnyEreignisSchema,
  verlaufSchema,
  type Nachricht,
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
  modellzugangSchema,
  dienstschluesselSchema,
  type Dienst,
  type DienstschluesselStand,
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
  type KarteAendern,
  type Karteikarte,
  type KartenErstellen,
  mitschriftSchema,
  neuGruppiertSchema,
  kontextSchema,
  type Kontext,
  type KontextAendern,
  type InDieMitschrift,
  type Mitschrift,
  type MitschriftAendern,
  type NeuGruppiert,
  kartenFrageSchema,
  wiederholenAuswahlSchema,
  wiederholSessionSchema,
  type WiederholSession,
  type ThemenSession,
  themenSessionSchema,
  meinFehlerSchema,
  type MeinFehler,
  wiederholKarteSchema,
  type WiederholKarte,
  type Ansicht,
  type KartenFrage,
  type Uhr,
  type WiederholenAuswahl,
  type WiederholungEingabe,
  papierkorbEintragSchema,
  themaUmfangSchema,
  sessionUmfangSchema,
  type SessionLoeschenWahl,
  type SessionUmfang,
  type ThemaLoeschenWahl,
  type ThemaUmfang,
  type PapierkorbEintragArt,
  type PapierkorbEintrag,
} from "../shared/schemas";
import { sseLesen } from "../shared/sse";

export type Ergebnis<T> =
  | { ok: true; wert: T }
  | { ok: false; status: number; code: Fehler["code"] | null; meldung?: string };

async function fehlerLesen(antwort: Response): Promise<Ergebnis<never>> {
  const geprueft = fehlerSchema.safeParse(await antwort.json().catch(() => null));
  if (!geprueft.success) return { ok: false, status: antwort.status, code: null };
  const { code, meldung } = geprueft.data;
  return { ok: false, status: antwort.status, code, ...(meldung === undefined ? {} : { meldung }) };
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
  return fetch(pfad, { credentials: "same-origin" });
}

function senden(pfad: string, body: unknown, methode: "POST" | "PATCH" | "PUT" | "DELETE" = "POST"): Promise<Response> {
  return fetch(pfad, {
    method: methode,
    headers: { "content-type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(body),
  });
}

export async function ichLaden(): Promise<Ergebnis<Ich>> {
  return lesen(await holen("/api/ich"), ichSchema);
}

/** Speichert Einstellungen aus dem Fenster "Einstellungen" (Ticket 40) und dem Pomodoro (Ticket 37). */
export async function einstellungenAendern(neu: IchAendern): Promise<Ergebnis<Ich>> {
  return lesen(await senden("/api/ich", neu, "PATCH"), ichSchema);
}

/**
 * "Konto löschen" (Ticket 40): löscht alle Daten der Person sofort und endgültig. Danach ist sie abgemeldet. Nur mit
 * ihrem Passwort (Ticket 165); ein falsches gibt den Code `falsches_passwort`.
 */
export async function kontoLoeschen(passwort: string): Promise<Ergebnis<null>> {
  return ohneInhalt(
    await fetch("/api/konto", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ passwort } satisfies KontoLoeschen),
    }),
  );
}

/** Adresse von "Meine Daten herunterladen" (Ticket 40). Ein Link darauf lädt das ZIP herunter. */
export const DATEN_EXPORT = "/api/export";

/** Schaltet den Ablenkungs-Hinweis vor jeder Session an oder ab. */
export async function ablenkungsHinweisSetzen(ablenkungsHinweis: boolean): Promise<Ergebnis<Ich>> {
  return lesen(await senden("/api/ich", { ablenkungsHinweis } satisfies IchAendern, "PATCH"), ichSchema);
}

/** Ändert "Dein Hintergrund", der für alle Themen der Person gilt. */
export async function hintergrundAendern(hintergrund: string): Promise<Ergebnis<Ich>> {
  return lesen(await senden("/api/ich", { hintergrund } satisfies IchAendern, "PATCH"), ichSchema);
}

/** Ticket 72: schickt eine Meldung aus dem Feedback-Fenster. Anonym, nur der Gründer liest sie. */
export async function meldungSenden(eingabe: MeldungEingabe): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden("/api/meldungen", eingabe));
}

/** Ticket 72: die Meldungen, neueste zuerst. Nur für den Administrator, sonst 403. */
export async function meldungenLaden(): Promise<Ergebnis<Meldung[]>> {
  return lesen(await holen("/api/admin/meldungen"), meldungenSchema);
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
    await fetch(`/api/admin/schluessel/${encodeURIComponent(anbieter)}`, { method: "DELETE", credentials: "same-origin" }),
    modellseiteSchema,
  );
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
  return lesen(await fetch("/api/modellzugang", { method: "DELETE", credentials: "same-origin" }), modellzugangSchema);
}

/** Ticket 202: die eigenen Schlüssel der Person für Dienste neben den Sprachmodellen, heute Jev. */
export async function dienstschluesselLaden(): Promise<Ergebnis<DienstschluesselStand>> {
  return lesen(await holen("/api/dienstschluessel"), dienstschluesselSchema);
}

/** Speichert einen Jev-Schlüssel nach dem Prüfaufruf. Lehnt TypeSafe ab, steht der Grund in `meldung`. */
export async function dienstschluesselSpeichern(dienst: Dienst, schluessel: string): Promise<Ergebnis<DienstschluesselStand>> {
  return lesen(await senden(`/api/dienstschluessel/${dienst}`, { schluessel }, "PUT"), dienstschluesselSchema);
}

/** Löscht den Jev-Schlüssel. Danach läuft Jev wieder über turned. */
export async function dienstschluesselLoeschen(dienst: Dienst): Promise<Ergebnis<DienstschluesselStand>> {
  return lesen(await fetch(`/api/dienstschluessel/${dienst}`, { method: "DELETE", credentials: "same-origin" }), dienstschluesselSchema);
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

export async function verlaufLaden(): Promise<Ergebnis<Nachricht[]>> {
  return lesen(await holen("/api/turny/verlauf"), verlaufSchema);
}

/**
 * Schickt eine Nachricht an Turny und gibt jedes Ereignis des SSE-Streams an `beiEreignis`, sobald es ankommt.
 * Scheitert die Anfrage selbst, kommt ein Ereignis `fehler`.
 */
export async function turnySchreiben(text: string, beiEreignis: (e: TurnyEreignis) => void): Promise<void> {
  await ereignisseLesen(await senden("/api/turny", { text }), beiEreignis);
}

/** Gibt jedes Ereignis von Turnys SSE-Stream weiter. Scheitert die Anfrage selbst, kommt ein Ereignis `fehler`. */
async function ereignisseLesen(antwort: Response, beiEreignis: (e: TurnyEreignis) => void): Promise<void> {
  if (!antwort.ok || !antwort.body) {
    beiEreignis({ art: "fehler", code: "turny_fehler" });
    return;
  }
  for await (const e of sseLesen(antwort.body)) beiEreignis(turnyEreignisSchema.parse(JSON.parse(e.data)));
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
  return ohneInhalt(await fetch(`${pfad}${bestaetigt ? "?bestaetigt=1" : ""}`, { method: "DELETE", credentials: "same-origin" }));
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
  const antwort = await fetch(`/api/notizen/${encodeURIComponent(notizId)}/bilder`, {
    method: "POST",
    credentials: "same-origin",
    body: formular,
  });
  return lesen(antwort, notizBildSchema);
}

/**
 * Speichert Titel, Inhalt oder beides. `keepalive` lässt die Anfrage zu Ende laufen, auch wenn die Person die Seite
 * gerade neu lädt oder schliesst.
 */
export async function notizSpeichern(id: string, aenderung: NotizAendern, keepalive = false): Promise<Ergebnis<NotizKurz>> {
  const antwort = await fetch(`/api/notizen/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(aenderung),
    keepalive,
  });
  return lesen(antwort, notizKurzSchema);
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
  const antwort = await fetch(adresse, { method: ablage.ueberschreibt ? "PUT" : "POST", credentials: "same-origin", body: formular });
  const ergebnis = await lesen(antwort, skizzeSchema.pick({ id: true }));
  if (ergebnis.ok && ablage.ueberschreibt) fassungen.set(ablage.ueberschreibt, Date.now());
  return ergebnis;
}

/** Ticket 79: Turnys Modell schreibt eine Tonaufnahme in Text um. Der Server speichert die Aufnahme nicht. */
export async function umschreiben(ton: Blob): Promise<Ergebnis<Umschrift>> {
  const formular = new FormData();
  formular.set("ton", new File([ton], "aufnahme.wav", { type: ton.type }));
  return lesen(await fetch("/api/umschrift", { method: "POST", credentials: "same-origin", body: formular }), umschriftSchema);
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

export async function diagrammAendern(id: string, aenderung: { titel?: string; mermaid?: string }): Promise<Ergebnis<Diagramm>> {
  return lesen(await senden(`/api/diagramme/${encodeURIComponent(id)}`, aenderung, "PATCH"), diagrammSchema);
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

export async function ordnerAnlegen(name: string): Promise<Ergebnis<Ordner>> {
  return lesen(await senden("/api/ordner", { name } satisfies OrdnerAnlegen), ordnerSchema);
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

/** Alle Termine der Person, frühester zuerst. */
export async function termineLaden(): Promise<Ergebnis<Termin[]>> {
  return lesen(await holen("/api/termine"), z.array(terminSchema));
}

export async function terminAnlegen(eingabe: TerminAnlegen): Promise<Ergebnis<Termin>> {
  return lesen(await senden("/api/termine", eingabe), terminSchema);
}

export async function terminLoeschen(id: string): Promise<Ergebnis<null>> {
  return ohneInhalt(
    await fetch(`/api/termine/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "same-origin" }),
  );
}

/** Ticket 108: legt ein Todo an, gelesen wird es mit den Inhalten der Art "todos". */
export async function todoAnlegen(eingabe: TodoAnlegen): Promise<Ergebnis<InhaltEintrag>> {
  return lesen(await senden("/api/todos", eingabe), inhaltEintragSchema);
}

export async function todoAendern(id: string, aenderung: TodoAendern): Promise<Ergebnis<InhaltEintrag>> {
  return lesen(await senden(`/api/todos/${encodeURIComponent(id)}`, aenderung, "PATCH"), inhaltEintragSchema);
}

function entfernen(pfad: string): Promise<Response> {
  return fetch(pfad, { method: "DELETE", credentials: "same-origin" });
}

/** Ticket 99: "Löschen" an einer Notiz, Skizze, einem Diagramm oder Todo legt den Eintrag in den Papierkorb. */
export async function inPapierkorbLegen(art: "notiz" | "skizze" | "diagramm" | "todo", id: string): Promise<Ergebnis<null>> {
  const pfad = { notiz: "notizen", skizze: "skizzen", diagramm: "diagramme", todo: "todos" }[art];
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
    await fetch(`/api/dokumente/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "same-origin" }),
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
  ausschnitt: { ersteSeite: number; bildseiten: number[] } | null = null,
): Promise<Ergebnis<DokumentHochgeladen>> {
  const formular = new FormData();
  formular.set("datei", datei);
  if (nichtVertraulich) formular.set("nichtVertraulich", "true");
  // Ticket 66: `datei` ist dann schon der geschnittene Seitenbereich.
  if (ausschnitt) {
    formular.set("ersteSeite", String(ausschnitt.ersteSeite));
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
  const antwort = await fetch(dokumentePfad(themaId), {
    method: "POST",
    credentials: "same-origin",
    body: formular,
  });
  return lesen(antwort, dokumentHochgeladenSchema);
}

/** Turny schlägt Lernziele vor, aus dem Material des Themas oder ohne Material aus dem Namen. Speichert nichts. */
export async function lernzielVorschlagHolen(themaId: string): Promise<Ergebnis<LernzielVorschlag[]>> {
  return lesen(
    await senden(`/api/themen/${encodeURIComponent(themaId)}/lernziele/vorschlag`, {}),
    lernzielVorschlagListeSchema,
  );
}

export async function lernzieleLaden(themaId: string): Promise<Ergebnis<Lernziel[]>> {
  return lesen(await holen(`/api/themen/${encodeURIComponent(themaId)}/lernziele`), lernzielListeSchema);
}

/** Ticket 35: Priorität ändern oder selbst abhaken. Gibt das geänderte Lernziel zurück. */
export async function lernzielAendern(id: string, aenderung: LernzielAendern): Promise<Ergebnis<Lernziel>> {
  return lesen(await senden(`/api/lernziele/${encodeURIComponent(id)}`, aenderung, "PATCH"), lernzielSchema);
}

/** Ticket 218: der gemeinsame Plan der Lernziele eines Themas. */
export async function lernzielplanLaden(themaId: string): Promise<Ergebnis<Themenplan>> {
  return lesen(await holen(`/api/themen/${encodeURIComponent(themaId)}/lernzielplan`), themenplanSchema);
}

/** Ticket 168: speichert den ganzen Plan der Lernziele. */
export async function lernzielplanSpeichern(themaId: string, plan: Lernzielplan): Promise<Ergebnis<Themenplan>> {
  return lesen(await senden(`/api/themen/${encodeURIComponent(themaId)}/lernzielplan`, plan, "PUT"), themenplanSchema);
}

/** Ticket 218: "Vorschlag von Turny", zurück zu Turnys letztem eigenen Vorschlag. */
export async function lernzielplanZuruecksetzen(themaId: string): Promise<Ergebnis<Themenplan>> {
  return lesen(
    await fetch(`/api/themen/${encodeURIComponent(themaId)}/lernzielplan`, { method: "DELETE", credentials: "same-origin" }),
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
    await fetch(`/api/markierungen/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "same-origin" }),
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

/** Ordnet eine Session ohne Thema einem Thema zu. Ihre Dokumente gehen in das Thema über (Ticket 68). */
export async function sessionZuordnen(id: string, themaId: string): Promise<Ergebnis<Session>> {
  return lesen(await senden(`/api/sessions/${encodeURIComponent(id)}`, { themaId }, "PATCH"), sessionSchema);
}

/** "Session anpassen": Ziel, Tiefe, Abfrage-Abstand, Regler und Materialtreue gelten ab dem nächsten Turn (Ticket 18). */
export async function sessionAnpassen(id: string, werte: SessionAnpassen): Promise<Ergebnis<Session>> {
  return lesen(await senden(`/api/sessions/${encodeURIComponent(id)}/einstellungen`, werte, "PATCH"), sessionSchema);
}

/** Ticket 83: "Plan ändern" schaltet den Planmodus an, "Weiter lernen" wieder aus. */
export async function planmodusSchalten(id: string, an: boolean): Promise<Ergebnis<Session>> {
  return lesen(await senden(`/api/sessions/${encodeURIComponent(id)}/planmodus`, { an }), sessionSchema);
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
  verlassen = fetch(`/api/sessions/${encodeURIComponent(sessionId)}/unterbrechen`, {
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

/** Ticket 27: "Weitermachen" auf Heute, zuerst offene Nacherzählungen, dann unterbrochene Sessions. */
export async function weitermachenLaden(): Promise<Ergebnis<Weitermachen>> {
  await verlassen;
  return lesen(await holen("/api/weitermachen"), weitermachenSchema);
}

/**
 * Ticket 27: Schliesst die Session ab. Fehlt noch eine integrative oder Transferfrage, stellt Turny sie als Stream. Sonst
 * kommt nichts, und die Nacherzählung folgt gleich.
 */
export async function sessionAbschliessen(sessionId: string, beiEreignis: (e: TurnyEreignis) => void): Promise<void> {
  const antwort = await senden(`/api/sessions/${encodeURIComponent(sessionId)}/abschliessen`, null);
  if (antwort.status === 204) return;
  await ereignisseLesen(antwort, beiEreignis);
}

/**
 * Ticket 94: Turny stellt nach dem Plan die Frage zum Zusammenhang der Schritte, als Stream. Ist sie nicht mehr fällig,
 * kommt nichts.
 */
export async function zusammenhangStellen(sessionId: string, beiEreignis: (e: TurnyEreignis) => void): Promise<void> {
  const antwort = await senden(`/api/sessions/${encodeURIComponent(sessionId)}/zusammenhang`, null);
  if (antwort.status === 204) return;
  await ereignisseLesen(antwort, beiEreignis);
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
): Promise<void> {
  await ereignisseLesen(await senden(`/api/sessions/${encodeURIComponent(sessionId)}/ueberspringen`, eingabe), beiEreignis);
}

/** Beantwortet die offene Frage im Schritt. Turnys Antwort kommt als SSE-Stream wie bei `turnySchreiben`. */
export async function schrittAntworten(
  sessionId: string,
  eingabe: SchrittEingabe,
  beiEreignis: (e: TurnyEreignis) => void,
): Promise<void> {
  await ereignisseLesen(await senden(`/api/sessions/${encodeURIComponent(sessionId)}/turny`, eingabe), beiEreignis);
}

/** Schickt eine Nebenfrage oder den Gedanken auf Turnys Rückfrage, Ticket 120. Turny antwortet als Stream. */
export async function nebenfrageSenden(
  sessionId: string,
  eingabe: NebenfrageEingabe,
  beiEreignis: (e: TurnyEreignis) => void,
): Promise<void> {
  await ereignisseLesen(await senden(`/api/sessions/${encodeURIComponent(sessionId)}/nebenfragen`, eingabe), beiEreignis);
}

/** Bittet Turny um ein Diagramm über "Visualisieren als …", Ticket 120. Er antwortet im Gespräch, als Stream. */
export async function diagrammAnfordern(
  sessionId: string,
  eingabe: DiagrammEingabe,
  beiEreignis: (e: TurnyEreignis) => void,
): Promise<void> {
  await ereignisseLesen(await senden(`/api/sessions/${encodeURIComponent(sessionId)}/diagramm`, eingabe), beiEreignis);
}

/**
 * Meldet, dass die Person in der laufenden Minute getippt, geklickt oder gescrollt hat (Ticket 37). `lernen`: in einer
 * Session oder beim Wiederholen, nur solche Minuten zählen für die Streak (Ticket 38).
 */
export async function aktiveMinuteMelden(lernen: boolean, sessionId: string | null = null): Promise<Ergebnis<null>> {
  return ohneInhalt(await senden("/api/aktivitaet", sessionId ? { lernen, sessionId } : { lernen }));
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
    await fetch(`/api/vorbilder/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "same-origin" }),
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
    await fetch(`/api/freunde/einladungen/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "same-origin" }),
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
    await fetch(`/api/blockiert/${encodeURIComponent(benutzername)}`, { method: "DELETE", credentials: "same-origin" }),
  );
}

/** Ticket 39: die Challenges der Person, eigene, beigetretene und solche mit Einladung. */
export async function challengesLaden(): Promise<Ergebnis<Challenge[]>> {
  return lesen(await holen("/api/challenges"), z.array(challengeSchema));
}

export async function challengeAnlegen(eingabe: ChallengeAnlegen): Promise<Ergebnis<{ id: string }>> {
  return lesen(await senden("/api/challenges", eingabe), z.object({ id: z.string() }));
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
    await fetch(`/api/challenges/${encodeURIComponent(id)}/lernziele/${encodeURIComponent(lernziel)}`, {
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
export async function lernzeitzielAendern(lernzeitziel: Lernzeitziel): Promise<Ergebnis<Ich>> {
  return lesen(await senden("/api/ich", { lernzeitziel } satisfies IchAendern, "PATCH"), ichSchema);
}

export async function kartenLaden(themaId: string): Promise<Ergebnis<Karteikarte[]>> {
  return lesen(await holen(`/api/themen/${themaId}/karten`), karteikarteListeSchema);
}

/** Turny schreibt zu jedem Lernziel eine Karte. Gibt nur die neuen zurück. */
export async function kartenErstellen(themaId: string, eingabe: KartenErstellen): Promise<Ergebnis<Karteikarte[]>> {
  return lesen(await senden(`/api/themen/${themaId}/karten`, eingabe), karteikarteListeSchema);
}

export async function karteAendern(id: string, aenderung: KarteAendern): Promise<Ergebnis<Karteikarte>> {
  return lesen(await senden(`/api/karten/${id}`, aenderung, "PATCH"), karteikarteSchema);
}

/** Löscht eine Karte endgültig (Ticket 127). */
export async function karteLoeschen(id: string): Promise<Ergebnis<null>> {
  return ohneInhalt(await fetch(`/api/karten/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "same-origin" }));
}

/** Die Karten einer Ansicht beim Wiederholen (Ticket 32). `nurFaellig`: nur fällige Karten, wie auf "Heute". */
export async function wiederholenLaden(
  ansicht: Ansicht,
  zeit: Uhr,
  nurFaellig = false,
  sets: string[] = [],
): Promise<Ergebnis<WiederholenAuswahl>> {
  const faellig = nurFaellig ? "&faellig=1" : "";
  const gewaehlt = sets.length > 0 ? `&sets=${sets.join(",")}` : "";
  return lesen(await holen(`/api/wiederholen?ansicht=${ansicht}&zeit=${String(zeit)}${faellig}${gewaehlt}`), wiederholenAuswahlSchema);
}

/** Ticket 33: die abgeschlossenen Sessions zum Nacherzählen beim Wiederholen. */
/** Ticket 167: die Sessions eines Themas für die Themenseite, älteste zuerst. */
export async function themenSessionsLaden(themaId: string): Promise<Ergebnis<ThemenSession[]>> {
  return lesen(await holen(`/api/themen/${themaId}/sessions`), themenSessionSchema.array());
}

export async function wiederholSessionsLaden(): Promise<Ergebnis<WiederholSession[]>> {
  return lesen(await holen("/api/wiederholen/sessions"), wiederholSessionSchema.array());
}

/** Ticket 33: die Liste "Meine Fehler". */
export async function fehlerLaden(): Promise<Ergebnis<MeinFehler[]>> {
  return lesen(await holen("/api/fehler"), meinFehlerSchema.array());
}

/** Ticket 33: die Karte zu einem Fehler für "Nochmal üben". Der Server legt sie beim ersten Mal an. */
export async function fehlerKarte(id: string): Promise<Ergebnis<WiederholKarte>> {
  return lesen(await senden(`/api/fehler/${encodeURIComponent(id)}/karte`, null), wiederholKarteSchema);
}

/** Die Frage einer Karte, wie die Wiederholung sie zeigt: gesperrt wörtlich, sonst von Turny umformuliert. */
export async function kartenFrageLaden(id: string): Promise<Ergebnis<KartenFrage>> {
  return lesen(await senden(`/api/karten/${encodeURIComponent(id)}/frage`, {}), kartenFrageSchema);
}

/** Hält die Selbstbewertung fest. Der Server rechnet daraus die nächste Fälligkeit nach FSRS. */
export async function wiederholungSenden(id: string, eingabe: WiederholungEingabe): Promise<Ergebnis<Karteikarte>> {
  return lesen(await senden(`/api/karten/${encodeURIComponent(id)}/wiederholung`, eingabe), karteikarteSchema);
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
  const antwort = await fetch(`/api/versuche/${encodeURIComponent(versuchId)}/lesezeichen`, { method: "POST", credentials: "same-origin" });
  return antwort.ok ? { ok: true, wert: true } : fehlerLesen(antwort);
}

/** Ticket 154: Der zweite Klick auf das Lesezeichen legt die Karte in den Papierkorb, nach Änderung erst mit `bestaetigt`. */
export function lesezeichenZuruecknehmen(versuchId: string, bestaetigt: boolean): Promise<Ergebnis<null>> {
  return zuruecknehmen(`/api/versuche/${encodeURIComponent(versuchId)}/lesezeichen`, bestaetigt);
}

/** Energie oder verfügbare Zeit aus der Energiefrage. */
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
export async function mitschriftAendern(sessionId: string, aenderung: MitschriftAendern): Promise<Ergebnis<Mitschrift>> {
  return lesen(await senden(`/api/sessions/${encodeURIComponent(sessionId)}/mitschrift`, aenderung, "PATCH"), mitschriftSchema);
}

/** "Neu gruppieren" (Ticket 137). Wartet auf das günstige Modell. 409 mit "mitschrift_gesperrt": Die Mitschrift ist gesperrt. */
export async function mitschriftNeuGruppieren(sessionId: string): Promise<Ergebnis<NeuGruppiert>> {
  return lesen(await senden(`/api/sessions/${encodeURIComponent(sessionId)}/mitschrift/neu-gruppieren`, {}), neuGruppiertSchema);
}

/** Macht eine Änderung des Systems rückgängig. 409 mit "mitschrift_geaendert": Der Block hat sich seither geändert. */
export async function mitschriftRueckgaengig(sessionId: string, aenderungId: string): Promise<Ergebnis<Mitschrift>> {
  return lesen(
    await senden(`/api/sessions/${encodeURIComponent(sessionId)}/mitschrift/aenderungen/${encodeURIComponent(aenderungId)}/rueckgaengig`, {}),
    mitschriftSchema,
  );
}


/** Ticket 174: was Turny in der Session liest, mit den Schaltern und dem Füllstand. */
export async function kontextLaden(sessionId: string): Promise<Ergebnis<Kontext>> {
  return lesen(await holen(`/api/sessions/${encodeURIComponent(sessionId)}/kontext`), kontextSchema);
}

/** Legt einen Schalter um, fügt ein Dokument oder eine Notiz hinzu oder entfernt sie. Gilt ab dem nächsten Turn. */
export async function kontextAendern(sessionId: string, aenderung: KontextAendern): Promise<Ergebnis<Kontext>> {
  return lesen(await senden(`/api/sessions/${encodeURIComponent(sessionId)}/kontext`, aenderung, "PUT"), kontextSchema);
}
