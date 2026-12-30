import { spracheSchema, type Sprache } from "../shared/schemas";
import { alsGesehen } from "../web/Hinweise";
import { DEMO_ABGEFANGEN, DEMO_ART, STATIONEN } from "../web/Demo";
// PDF.js im selben Skript statt als eigener Arbeiter: Beim Öffnen per Doppelklick verbietet der Browser Arbeiter aus Dateien.
import "pdfjs-dist/legacy/build/pdf.worker.mjs";
import backen from "../server/probe-pdfs/brot-backen.pdf?inline";
import lagern from "../server/probe-pdfs/brot-lagern.pdf?inline";
import ansetzen from "../server/probe-pdfs/sauerteig-ansetzen.pdf?inline";
import antwortenDe from "./antworten.de.json";
import antwortenEn from "./antworten.en.json";
import aufnahmeDe from "./aufnahme.de.json";
import aufnahmeEn from "./aufnahme.en.json";
import { auspacken, type GepackteAufnahme } from "./aufnahme";
import { helferStarten, melden } from "./helfer";
import { LAGE_AM_ANFANG, Nachbau, type Lage } from "./nachbau";
import { TEXTE, woerterbuchAnpassen } from "./texte";
import "./schaufenster.css";

/**
 * Ticket 497: der Einstieg des Schaufensters. Er stellt den Nachbau vor den Server und startet dann die App, wie sie ist.
 * Der gewöhnliche Bau (`npm run build`) beginnt bei `src/web/main.tsx` und kennt diesen Ordner nicht.
 */

const PDFS: Record<string, string> = { "brot-backen": backen, "brot-lagern": lagern, "sauerteig-ansetzen": ansetzen };
const SPEICHER = "turned-schaufenster";

/** Manche Browser sperren den Speicher für Dateien. Dann merkt sich das Schaufenster nur bis zum Neuladen, wo es steht. */
function versuchen<T>(was: () => T): T | null {
  try {
    return was();
  } catch {
    return null;
  }
}

const abfrage = new URLSearchParams(window.location.search);
const sprache: Sprache = spracheSchema.catch("de").parse(abfrage.get("sprache"));
const aufnahme = auspacken((sprache === "de" ? aufnahmeDe : aufnahmeEn) as unknown as GepackteAufnahme);

function lageLesen(): Lage {
  const roh = abfrage.has("neu") ? null : versuchen(() => window.sessionStorage.getItem(SPEICHER));
  // Ein Stand aus einer älteren Fassung kennt noch nicht alle Felder.
  if (roh) return { ...LAGE_AM_ANFANG(Date.now()), ...(JSON.parse(roh) as Partial<Lage>) };
  // Ein neuer Besuch beginnt mit Turnys Begrüssung, auch wenn die Person früher schon hier war.
  versuchen(() => {
    for (const s of Object.keys(window.localStorage)) if (s.startsWith("turned")) window.localStorage.removeItem(s);
  });
  return LAGE_AM_ANFANG(Date.now());
}

function merken(lage: Lage): void {
  versuchen(() => {
    window.sessionStorage.setItem(SPEICHER, JSON.stringify(lage));
  });
}

const lage = lageLesen();
merken(lage);
if (abfrage.has("neu")) versuchen(() => { window.history.replaceState(null, "", `?sprache=${sprache}`); });
versuchen(() => {
  window.localStorage.setItem("turned.sprache", sprache);
});
document.documentElement.lang = sprache;

const nachbau = new Nachbau({
  sprache,
  aufnahme,
  antworten: sprache === "de" ? antwortenDe : antwortenEn,
  lage,
  merken,
  hinweis: (was) => {
    melden(TEXTE[sprache][was]);
  },
  // Die Seite um die App herum führt die Sprache, damit beide zugleich wechseln.
  spracheWechseln: (neu) => {
    window.parent.postMessage({ schaufenster: "sprache", sprache: neu }, "*");
  },
  pdf: (id) => {
    const daten = PDFS[id];
    if (!daten) throw new Error(`Probe-PDF ${id} fehlt`);
    return Uint8Array.from(atob(daten.slice(daten.indexOf(",") + 1)), (z) => z.charCodeAt(0));
  },
  takt: 25,
});
// Die Aufnahmen in beiden Sprachen reichen nicht überall gleich tief. Fehlt der Stand nach dem Wechsel, gilt der davor.
nachbau.standPruefen();

const API = /^(?:https?:\/\/[^/]+|file:\/\/(?:\/[A-Za-z]:)?)?(?:\/.*)?(\/api\/.*)$/;

window.fetch = async (anfrage, optionen) => {
  const adresse = anfrage instanceof Request ? anfrage.url : String(anfrage);
  const pfad = API.exec(adresse)?.[1];
  if (!pfad) throw new TypeError("Das Schaufenster fragt keinen Server");
  const inhalt: unknown = typeof optionen?.body === "string" ? JSON.parse(optionen.body) : null;
  return nachbau.beantworten((optionen?.method ?? "GET").toUpperCase(), pfad, inhalt);
};

// PDF.js holt eine Datei beim Öffnen per Doppelklick mit XMLHttpRequest statt mit fetch.
// eslint-disable-next-line @typescript-eslint/unbound-method -- wird mit call an der Anfrage aufgerufen
const oeffnen = XMLHttpRequest.prototype.open;
XMLHttpRequest.prototype.open = function (methode: string, url: string | URL, ...rest: unknown[]) {
  const id = /\/api\/dokumente\/([^/]+)\/datei/.exec(String(url))?.[1];
  const pdf = id ? nachbau.datei(id) : null;
  const ziel = pdf ? URL.createObjectURL(new Blob([pdf], { type: "application/pdf" })) : url;
  (oeffnen as (...a: unknown[]) => void).call(this, methode, ziel, ...(rest.length > 0 ? rest : [true]));
};

// Das Mikrofon ginge an einen fremden Dienst. Die App fragt gar nicht erst danach.
if ("mediaDevices" in navigator) {
  navigator.mediaDevices.getUserMedia = () => {
    melden(TEXTE[sprache].nichtVerfuegbar);
    return Promise.reject(new DOMException("Schaufenster", "NotAllowedError"));
  };
}

woerterbuchAnpassen();
// Ticket 527: Diese Hinweise kämen erst nach der Demo und fingen dort den ersten Klick ab.
// Ticket 564: Die Hinweise zu Glücksrad und Suchfeldern gelten nur in der App, das Schaufenster bleibt unverändert.
versuchen(() => {
  for (const id of ["plan", "filter", "gross", "elearning", "gluecksrad", "lernsuche", "suche"] as const) alsGesehen(id);
});
// Ticket 515: Nach "Abschliessen" geht es gleich zur Übersicht, die Stationen dazwischen fallen weg.
for (const id of ["zurueck", "uebersicht"]) STATIONEN.splice(STATIONEN.findIndex((s) => s.id === id), 1);
const THEMA = '[aria-labelledby="neues-thema-titel"]';
const SESSION = '[aria-labelledby="neue-session-titel"]';
/**
 * Ticket 527, entschieden am 26.12.2026 vom Gründer: Was nicht zur Demo gehört, reagiert nicht. In den Dialogen bleibt nur
 * der Knopf, den die Karte nennt, dazu das Feld für den Namen. In der App füllt die Person die Dialoge wirklich aus.
 */
const KLICKBAR: Record<string, string[]> = {
  thema: [`${THEMA} input`, `${THEMA} .haupt`],
  rahmen: [`${THEMA} .haupt`],
  material: [`${THEMA} .haupt`],
  lernziele: [`${THEMA} .haupt`],
  sessionWeiter: [`${SESSION} .haupt`],
  plan: [`${SESSION} .haupt`],
  ablenkung: ['[aria-labelledby="ablenkung-titel"] .haupt'],
};
/** Ticket 643: Im Schaufenster steht fest, womit die Person antwortet, also zeigt die Hand auch dort. */
const SCHIEBER = '.schritt .zug-regler input[type="range"]';
const regler = () => document.querySelector(".schritt .sicher-regler-fuellung") !== null;
const DRUCK: Record<string, () => string> = {
  antwort: () => ".schritt .zug-weiss",
  naechste: () => (regler() ? '.schritt .senden-knopf[type="submit"]' : SCHIEBER),
};
for (const station of STATIONEN) {
  const druck = DRUCK[station.id];
  if (druck) station.druck = druck;
  // Ticket 527: zwei Antworten. Jede Antwortstation endet erst, wenn Turny fertig ist, sonst nennt die nächste Karte etwas,
  // das noch nicht dasteht. Die zweite Antwort berichtigt Turny mit Beleg.
  if (station.id === "antwort") station.fertig = () => (nachbau.weg ?? "-") !== "" && nachbau.ruhig;
  if (station.id === "naechste") station.fertig = () => nachbau.abschluss && nachbau.ruhig;
  // Der Helfer geht nach dem Abschliessen gleich zur Übersicht, dann ist das Zeichen dafür in der Session schon weg.
  if (station.id === "bestaetigen") station.fertig = () => nachbau.abgeschlossen;
  const klickbar = KLICKBAR[station.id];
  if (klickbar) station.klickbar = klickbar;
  delete station.warten;
}
// Ticket 548: Das Schaufenster bleibt vorerst, wie es ist.
DEMO_ART.meldung = false;
DEMO_ART.rollenSperren = false;
window.addEventListener(DEMO_ABGEFANGEN, () => {
  melden(TEXTE[sprache].nichtVerfuegbar);
});
helferStarten(nachbau, sprache);
window.parent.postMessage({ schaufenster: "bereit" }, "*");

void import("../web/main");
