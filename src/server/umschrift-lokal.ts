import { fork, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { mkdir, open, rename, rm, statfs } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ALL_MODELS, compareEngineVersions, createCatalog, languageAccuracyGrade, modelFile, modelWaitSeconds, resolveModelLanguage, catalog, type CatalogModel } from "@handy-computer/models";
import type { MikrofonModell, MikrofonVorgang } from "../shared/schemas";
import type { Ton } from "./deepgram";

// Ticket 662, gewünscht am 29.12.2026 vom Gründer: Das Mikrofon schreibt auf diesem Rechner um, mit einem Modell aus der
// Liste von Handy (@handy-computer/models) und der Laufzeit transcribe.cpp. Nur wenn Turned lokal läuft: Auf einem Server
// für viele Personen reichte die Rechenzeit nicht.

/** Die Version von transcribe-cpp in package.json. Modelle, die eine neuere verlangen, stehen nicht zur Wahl. */
const LAUFZEIT = "0.6.0";
/** Diese Lizenzen erlauben jede Nutzung. Modelle mit eigenen Bedingungen ("other") oder ohne kommerzielle Nutzung fehlen. */
const FREI = new Set(["apache-2.0", "mit", "bsd-2-clause", "cc-by-4.0"]);
/** So lang ist eine Aufnahme höchstens (Mikrofon.tsx). */
const LAENGSTE_AUFNAHME_SEKUNDEN = 300;
/** Nach dieser Zeit ohne Aufnahme endet der Prozess und gibt den Speicher frei. Startwert ohne Evidenz. */
const RUHE_MS = 5 * 60_000;
/** Laden des Modells und Umschreiben einer langen Aufnahme auf einem langsamen Rechner. Startwert ohne Evidenz. */
const ZEITGRENZE_MS = 5 * 60_000;
/** So lange darf beim Herunterladen nichts ankommen. */
const STILLSTAND_MS = 60_000;
/** Bleibt nach dem Herunterladen mindestens frei. */
const RESERVE_BYTES = 500_000_000;
// In der Desktop-App liegt der Server als JavaScript, das Programm also auch.
const PROGRAMM = fileURLToPath(new URL(`./umschrift-prozess${extname(import.meta.url)}`, import.meta.url));
/** Was der Prozess von der Umgebung braucht. Schlüssel aus `.env` bekommt er nicht. */
const UMGEBUNG = ["PATH", "Path", "HOME", "USERPROFILE", "SystemRoot", "windir", "TEMP", "TMP", "TMPDIR", "APPDATA", "LOCALAPPDATA", "ProgramData", "ProgramFiles", "XDG_RUNTIME_DIR", "LD_LIBRARY_PATH"];

export interface AnUmschrift {
  nr: number;
  /** 16 kHz, Mono, Werte von -1 bis 1. */
  ton: Float32Array;
  sprache: string;
}
export type VonUmschrift = { nr: number; text: string } | { nr: number; fehler: string };

/** Die Umschrift auf diesem Rechner geht nicht. `message` nennt den Grund, die Person sieht ihn. */
export class UmschriftFehler extends Error {
  override name = "UmschriftFehler";
}

const auswahl = ALL_MODELS.filter(
  (m) =>
    m.curated &&
    m.role === "asr" &&
    FREI.has(m.license) &&
    compareEngineVersions(m.minEngine ?? "0", LAUFZEIT) <= 0 &&
    (m.maxAudioSeconds == null || m.maxAudioSeconds >= LAENGSTE_AUFNAHME_SEKUNDEN),
);
// Die Empfehlung rechnet nur über die Modelle, die zur Wahl stehen. Ohne sein Modell zum Erkennen der Sprache nimmt der
// Katalog keine Liste an.
const liste = createCatalog({ ...catalog.data, models: ALL_MODELS.filter((m) => auswahl.includes(m) || m.id === catalog.data.languageDetector) });
const modellVon = (id: string) => auswahl.find((m) => m.id === id);

const adresseVon = (m: CatalogModel) => `https://huggingface.co/${m.repository}/resolve/${m.revision}/${modelFile(m).filename}`;

/** Die Abtastwerte einer Aufnahme, wie die Oberfläche sie schickt: WAV, 16 kHz, Mono, 16 Bit. */
export function wavLesen(daten: Uint8Array): Float32Array {
  const v = new DataView(daten.buffer, daten.byteOffset, daten.byteLength);
  const marke = (stelle: number) => String.fromCharCode(...daten.subarray(stelle, stelle + 4));
  const falsch = new UmschriftFehler("Die Aufnahme hat ein Format, das Turned nicht lesen kann.");
  if (daten.byteLength < 44 || marke(0) !== "RIFF" || marke(8) !== "WAVE") throw falsch;
  let passt = false;
  for (let p = 12; p + 8 <= daten.byteLength; ) {
    const laenge = v.getUint32(p + 4, true);
    if (marke(p) === "fmt " && p + 24 <= daten.byteLength) {
      passt = v.getUint16(p + 8, true) === 1 && v.getUint16(p + 10, true) === 1 && v.getUint32(p + 12, true) === 16_000 && v.getUint16(p + 22, true) === 16;
    } else if (marke(p) === "data" && passt) {
      const werte = new Float32Array(Math.floor(Math.min(laenge, daten.byteLength - p - 8) / 2));
      for (let i = 0; i < werte.length; i++) werte[i] = v.getInt16(p + 8 + i * 2, true) / 0x8000;
      return werte;
    }
    p += 8 + laenge + (laenge % 2);
  }
  throw falsch;
}

export interface LokaleUmschrift {
  /** Sprachen, für die es ein Modell gibt, als Kürzel wie "de". */
  sprachen: string[];
  /** Die Modelle, die `sprache` verstehen, die empfohlenen zuerst. */
  modelle: (sprache: string) => MikrofonModell[];
  /** Das laufende Herunterladen oder das zuletzt gescheiterte. */
  vorgang: () => MikrofonVorgang | null;
  /** Beginnt das Herunterladen und kehrt sofort zurück. Eines zugleich. false: unbekanntes Modell oder es lädt schon eines. */
  herunterladen: (modell: string) => boolean;
  abbrechen: () => void;
  loeschen: (modell: string) => Promise<void>;
  /** Wirft `UmschriftFehler`. */
  umschreiben: (ton: Ton, modell: string, sprache: string) => Promise<string>;
  /** Beendet den Prozess. */
  beenden: () => void;
}

/** `ordner`: wo die Modelle liegen, neben der Ablage und darum nicht in der Sicherung. */
export function lokaleUmschriftErstellen({
  ordner,
  fetch: abruf = fetch,
  programm = PROGRAMM,
  ruheMs = RUHE_MS,
}: {
  ordner: string;
  /** Ersetzt Hugging Face. Tests stellen es nach. */
  fetch?: typeof globalThis.fetch;
  /** Ersetzt das Programm mit der Laufzeit. */
  programm?: string;
  ruheMs?: number;
}): LokaleUmschrift {
  // Reste eines Herunterladens, das mit dem Server endete.
  if (existsSync(ordner)) for (const name of readdirSync(ordner)) if (name.endsWith(".teil")) rmSync(join(ordner, name), { force: true });

  const pfad = (m: CatalogModel) => join(ordner, modelFile(m).filename);
  let vorgang: MikrofonVorgang | null = null;
  let abbruch: AbortController | null = null;
  let prozess: { kind: ChildProcess; modell: string } | null = null;
  let uhr: NodeJS.Timeout | null = null;
  let nummer = 0;
  let reihe: Promise<unknown> = Promise.resolve();

  function beenden(): void {
    if (uhr) clearTimeout(uhr);
    uhr = null;
    prozess?.kind.kill("SIGKILL");
    prozess = null;
  }

  async function laden(m: CatalogModel, steuerung: AbortController, stand: MikrofonVorgang): Promise<void> {
    const { size, sha256 } = modelFile(m);
    const teil = `${pfad(m)}.teil`;
    let wache: NodeJS.Timeout | undefined;
    const wachen = () => {
      clearTimeout(wache);
      wache = setTimeout(() => { steuerung.abort(new UmschriftFehler("Es kommen keine Daten mehr an. Prüf die Internetverbindung.")); }, STILLSTAND_MS);
    };
    try {
      await mkdir(ordner, { recursive: true });
      const platz = await statfs(ordner);
      if (platz.bavail * platz.bsize < size + RESERVE_BYTES) throw new UmschriftFehler("Auf dem Laufwerk ist zu wenig Platz frei.");
      wachen();
      const antwort = await abruf(adresseVon(m), { signal: steuerung.signal });
      if (!antwort.ok || !antwort.body) throw new UmschriftFehler(`Hugging Face antwortete mit HTTP ${String(antwort.status)}.`);
      const pruefsumme = createHash("sha256");
      const datei = await open(teil, "w");
      try {
        for await (const stueck of antwort.body) {
          wachen();
          stand.geladen += stueck.byteLength;
          if (stand.geladen > size) throw new UmschriftFehler("Die Datei ist grösser als erwartet.");
          pruefsumme.update(stueck);
          await datei.writeFile(stueck);
        }
      } finally {
        await datei.close();
      }
      steuerung.signal.throwIfAborted();
      if (pruefsumme.digest("hex") !== sha256) throw new UmschriftFehler("Die Prüfsumme stimmt nicht. Lade das Modell noch einmal.");
      await rename(teil, pfad(m));
    } finally {
      clearTimeout(wache);
      await rm(teil, { force: true });
    }
  }

  /** Eine Aufnahme zugleich: Die Laufzeit rechnet je Modell ohnehin nacheinander. */
  function rechnen(m: CatalogModel, ton: Float32Array, sprache: string): Promise<string> {
    if (uhr) clearTimeout(uhr);
    uhr = null;
    if (prozess?.modell !== m.id || !prozess.kind.connected) {
      beenden();
      const env = Object.fromEntries(UMGEBUNG.flatMap((name) => (process.env[name] === undefined ? [] : [[name, process.env[name]]])));
      if (process.versions.electron !== undefined) env.ELECTRON_RUN_AS_NODE = "1";
      prozess = { modell: m.id, kind: fork(programm, [pfad(m)], { env, execArgv: [], serialization: "advanced", stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true }) };
      // Ein Fehler ohne wartende Aufnahme, etwa beim Beenden, stört niemanden.
      prozess.kind.on("error", () => undefined);
    }
    const { kind } = prozess;
    const nr = ++nummer;
    return new Promise<string>((fertig, scheitern) => {
      const ende = (ergebnis: () => void) => {
        clearTimeout(frist);
        kind.off("message", antwort);
        kind.off("exit", weg);
        kind.off("error", weg);
        ergebnis();
      };
      const antwort = (n: VonUmschrift) => {
        if (n.nr !== nr) return;
        ende(() => {
          if ("text" in n) {
            uhr = setTimeout(beenden, ruheMs);
            uhr.unref();
            fertig(n.text);
          } else {
            // Der Prozess lädt sein Modell nur einmal. Die nächste Aufnahme beginnt mit einem neuen.
            beenden();
            scheitern(new UmschriftFehler(n.fehler));
          }
        });
      };
      const weg = () => {
        ende(() => {
          scheitern(new UmschriftFehler(
            process.platform === "win32"
              ? "Die Spracherkennung auf diesem Computer ist abgestürzt. Oft hilft es, „Microsoft Visual C++ Redistributable (x64)“ in der neusten Version zu installieren."
              : "Die Spracherkennung auf diesem Computer ist abgestürzt. Vielleicht reicht der Arbeitsspeicher nicht, dann hilft ein kleineres Modell.",
          ));
        });
      };
      const frist = setTimeout(() => {
        ende(() => {
          beenden();
          scheitern(new UmschriftFehler("Das Umschreiben dauert zu lange. Wähl in den Einstellungen ein schnelleres Modell."));
        });
      }, ZEITGRENZE_MS);
      kind.on("message", antwort);
      kind.once("exit", weg);
      kind.once("error", weg);
      kind.send({ nr, ton, sprache } satisfies AnUmschrift);
    });
  }

  return {
    sprachen: [...new Set(auswahl.flatMap((m) => m.languages))].sort(),
    modelle: (sprache) => {
      const rollen = new Map<string, MikrofonModell["rollen"]>();
      for (const e of liste.recommend([sprache], { engineVersion: LAUFZEIT })) if (e.status === "eligible") rollen.set(e.model.id, [...e.roles]);
      return auswahl
        .filter((m) => resolveModelLanguage(m, sprache) !== undefined)
        .map((m) => ({
          id: m.id,
          name: m.name,
          groesse: modelFile(m).size,
          lizenz: m.license,
          rollen: rollen.get(m.id) ?? [],
          note: languageAccuracyGrade(m, sprache)?.label ?? null,
          sekunden: modelWaitSeconds(m, "cpu") ?? null,
          geladen: existsSync(pfad(m)),
        }));
    },
    vorgang: () => vorgang,
    herunterladen: (id) => {
      const m = modellVon(id);
      if (!m || abbruch) return false;
      const steuerung = new AbortController();
      const stand: MikrofonVorgang = { modell: id, geladen: 0, groesse: modelFile(m).size, fehler: null };
      abbruch = steuerung;
      vorgang = stand;
      void laden(m, steuerung, stand)
        .then(
          () => null,
          (fehler: unknown) => {
            const grund: unknown = steuerung.signal.aborted ? steuerung.signal.reason : fehler;
            if (grund instanceof UmschriftFehler) return grund.message;
            if (steuerung.signal.aborted) return null;
            console.error("Modell für die Umschrift nicht geladen:", fehler);
            return "Das Modell liess sich nicht herunterladen. Prüf die Internetverbindung.";
          },
        )
        .then((fehler) => {
          abbruch = null;
          vorgang = fehler === null ? null : { ...stand, fehler };
        });
      return true;
    },
    abbrechen: () => { abbruch?.abort(); },
    loeschen: async (id) => {
      const m = modellVon(id);
      if (!m) return;
      // Windows löscht keine Datei, die ein Prozess offen hält.
      const { kind } = prozess?.modell === id ? prozess : { kind: null };
      if (kind) {
        const zu = new Promise((fertig) => kind.once("exit", fertig));
        beenden();
        await zu;
      }
      await rm(pfad(m), { force: true, maxRetries: 5, retryDelay: 200 });
    },
    umschreiben: (ton, id, sprache) => {
      const m = modellVon(id);
      const kuerzel = m && resolveModelLanguage(m, sprache);
      if (!m || kuerzel === undefined || !existsSync(pfad(m))) {
        return Promise.reject(new UmschriftFehler("Auf diesem Computer ist noch kein Modell geladen. Lade eines in den Einstellungen unter „Spracherkennung“."));
      }
      const werte = wavLesen(ton.daten);
      const lauf = reihe.then(() => rechnen(m, werte, kuerzel));
      reihe = lauf.catch(() => undefined);
      return lauf;
    },
    beenden,
  };
}
