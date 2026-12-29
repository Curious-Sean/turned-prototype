import { afterEach, expect, test, vi } from "vitest";
import antwortenDe from "../src/schaufenster/antworten.de.json";
import antwortenEn from "../src/schaufenster/antworten.en.json";
import aufnahmeDe from "../src/schaufenster/aufnahme.de.json";
import aufnahmeEn from "../src/schaufenster/aufnahme.en.json";
import { auspacken, type GepackteAufnahme } from "../src/schaufenster/aufnahme";
import { LAGE_AM_ANFANG, Nachbau, type Ablehnung } from "../src/schaufenster/nachbau";
import { inhaltArtSchema, sessionSchema, spracheSchema, themaSchema } from "../src/shared/schemas";
import * as api from "../src/web/api";

// Ticket 665: Das Schaufenster beantwortet die Anfragen der Oberfläche selbst. Hier lesen die echten Lesefunktionen der
// App jede seiner Antworten, und `api.ts` prüft sie mit seinen Schemas. Ein neues Pflichtfeld, das im Nachbau fehlt, fällt
// so ohne Browser auf.

const AUFNAHMEN = { de: aufnahmeDe, en: aufnahmeEn };
const ANTWORTEN = { de: antwortenDe, en: antwortenEn };

/** Aufgenommen, aber von der Oberfläche nicht mehr gelesen. */
const UNGELESEN = new Set(["/api/probe-pdfs"]);

interface Ids {
  themaId: string;
  sessionId: string;
  dokumentIds: string[];
}

/** Immer lesbar, auch bevor die Person etwas angelegt hat. */
const ALLGEMEIN = [
  api.ichLaden,
  api.betreiberLaden,
  api.modellzugangLaden,
  api.dienstschluesselLaden,
  api.themenLaden,
  api.themenkartenLaden,
  api.weitermachenLaden,
  api.profilLaden,
  api.tagesTodosLaden,
  api.termineLaden,
  api.externeKalenderLaden,
  api.offeneSessionsLaden,
  api.notizenLaden,
  api.skizzenLaden,
  api.ordnerDokumenteLaden,
  api.leisteReihenfolgeLaden,
  api.papierkorbLaden,
  api.linkZieleLaden,
  api.eLearningsLaden,
  api.vorbilderLaden,
  api.freundeLaden,
  api.einladungenLaden,
  api.blockierteLaden,
  api.challengesLaden,
  api.fehlerLaden,
  api.kartenthemenLaden,
  api.listenkartenLaden,
  api.wiederholSessionsLaden,
  api.beispieldokumenteLaden,
  () => api.dokumenteLaden(null),
  // Ticket 650: Die Fenster zum Erzeugen fragen beim Öffnen nach einem laufenden Vorgang.
  async () => ({ ok: (await api.vorgangsstandLesen("/api/sessions/x/plan", sessionSchema)) === "keiner" }),
  ...inhaltArtSchema.options.map((art) => () => api.inhalteLaden(art)),
];

const IM_THEMA = [
  api.themaLaden,
  api.themenSessionsLaden,
  api.verlinktVonLernzielen,
  api.neueFassungLaden,
  api.lernzieleLaden,
  api.dokumenteLaden,
  api.sicherheitLaden,
  api.lernzielplanLaden,
  api.kartenLaden,
  api.themaUmfangLaden,
  api.eLearningAuswahlLaden,
];

const AM_DOKUMENT = [api.dokumentInhaltLaden, api.markierungenLaden, api.verlinktVonDokument];

const IN_DER_SESSION = [
  api.sessionLaden,
  api.abrufLaden,
  api.gespraechLaden,
  api.kontextLaden,
  api.mitschriftLaden,
  api.verlinktVonMitschrift,
  api.sessionSkizzenLaden,
  api.zwischenfrageLaden,
  api.sessionUmfangLaden,
];

function leser(stand: string, { themaId, sessionId, dokumentIds }: Ids): (() => Promise<{ ok: boolean }>)[] {
  return [
    ...ALLGEMEIN,
    ...(stand === "leer" ? [] : IM_THEMA.map((lesen) => () => lesen(themaId))),
    ...(stand === "leer" ? [] : dokumentIds.flatMap((id) => AM_DOKUMENT.map((lesen) => () => lesen(id)))),
    ...(stand.startsWith("s") ? IN_DER_SESSION.map((lesen) => () => lesen(sessionId)) : []),
  ];
}

function json(aufnahme: ReturnType<typeof auspacken>, name: string): unknown {
  const schritt = aufnahme.schritte[name];
  return schritt && "json" in schritt ? schritt.json : null;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

test.each(
  spracheSchema.options.flatMap((sprache) => Object.keys(AUFNAHMEN[sprache].staende).map((stand) => [sprache, stand] as const)),
)("Schaufenster %s, Stand %s: Die App kann jede aufgenommene Antwort lesen", async (sprache, stand) => {
  const aufnahme = auspacken(AUFNAHMEN[sprache] as unknown as GepackteAufnahme);
  const abgelehnt: Ablehnung[] = [];
  const nachbau = new Nachbau({
    sprache,
    aufnahme,
    antworten: ANTWORTEN[sprache],
    lage: { ...LAGE_AM_ANFANG(Date.now()), stand },
    merken: () => undefined,
    hinweis: (was) => {
      if (was !== "nurBrotLagern") abgelehnt.push(was);
    },
    spracheWechseln: () => undefined,
    pdf: () => new Uint8Array(),
    takt: 0,
  });
  const gelesen = new Set<string>();
  vi.stubGlobal("fetch", (adresse: string, optionen?: RequestInit) => {
    gelesen.add(adresse);
    return nachbau.beantworten(optionen?.method ?? "GET", adresse, null);
  });

  const maengel: string[] = [];
  const inhalt = aufnahme.staende[stand] ?? {};
  const ids: Ids = {
    themaId: themaSchema.parse(json(aufnahme, "thema")).id,
    sessionId: sessionSchema.parse(json(aufnahme, "session")).id,
    dokumentIds: Object.keys(inhalt).flatMap((pfad) => /^\/api\/dokumente\/([^/]+)$/.exec(pfad)?.[1] ?? []),
  };
  for (const lesen of leser(stand, ids)) {
    const bisher = new Set(gelesen);
    const ergebnis = await lesen().catch((fehler: unknown) => ({ ok: false, fehler: String(fehler) }));
    const adresse = [...gelesen].find((a) => !bisher.has(a)) ?? "keine Anfrage";
    if (!ergebnis.ok) maengel.push(`${adresse}: ${"fehler" in ergebnis ? ergebnis.fehler : "abgelehnt"}`);
  }
  expect(maengel).toEqual([]);
  expect(abgelehnt).toEqual([]);
  expect(Object.keys(inhalt).filter((pfad) => !gelesen.has(pfad) && !UNGELESEN.has(pfad))).toEqual([]);
});
