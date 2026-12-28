import { execFile, spawn, type ChildProcess } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";
import type { ClaudeCodeVorgang } from "../shared/schemas";
import { cliSuchen, orte, programmUmgebung, weitereOrte, type GefundeneCli } from "./gateway/claude-code-cli";
import { aufraeumen, downloadMb, eigeneFassungen, eigenesProgramm, fassungHolen, HolFehler, plattform, type HolAuftrag } from "./gateway/claude-code-holen";

// Claude Code in der Desktop-App, Ticket 618, ADR 0012: finden, auf Klick holen, anmelden. Die Anmeldung ist der Ablauf von
// Anthropic: Turned startet das unveränderte Programm mit `claude auth login`, es öffnet den Browser. Turned liest weder die
// Ausgabe noch Zugangsdaten, nur mit welchem Code das Programm endet.

export interface ClaudeCodeDesktop {
  mb: number;
  /** Ein vorhandenes, genügend neues Claude Code geht vor. Sonst gilt das von Turned geholte. */
  suchen: () => Promise<GefundeneCli>;
  angemeldet: (programm: string) => Promise<boolean>;
  vorgang: () => ClaudeCodeVorgang;
  /** Holt Claude Code und beginnt danach die Anmeldung, falls nötig. Läuft schon etwas, tut es nichts. */
  holen: () => void;
  anmelden: (konsole: boolean) => void;
  /** Läuft eine Anmeldung im Hintergrund, beginnt sie neu in einem sichtbaren Fenster von Claude Code (Ticket 622). */
  imFenster: () => void;
  abbrechen: () => void;
  /** Ersetzt das geholte Claude Code durch eine neuere Fassung, wenn Turned es benutzt. Bei einem Fehler bleibt das alte. */
  aktualisieren: () => Promise<void>;
}

const STATUS_MS = 15_000;
const ANMELDEN_MS = 10 * 60_000;

/**
 * Startet `claude auth login` in einem eigenen Fenster der Kommandozeile (Ticket 622). Dort steht der Link zur Anmeldung, wenn
 * der Browser zu bleibt, und die Person gibt einen Code Claude Code selbst. Der Befehl ist fest, ohne Pfad: `start` öffnet
 * das Fenster im Ordner des Programms, `/wait` wartet auf dessen Ende.
 */
function fensterOeffnen(programm: string, konsole: boolean): ChildProcess {
  return spawn(systemprogramm("cmd.exe"), ["/d", "/c", `start "Claude Code" /wait .\\claude.exe auth login${konsole ? " --console" : ""}`], {
    cwd: path.dirname(programm),
    env: programmUmgebung(programm),
    stdio: ["pipe", "ignore", "ignore"],
    windowsHide: true,
    windowsVerbatimArguments: true,
  });
}
const systemprogramm = (name: string) => path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", name);

/** Beendet unter Windows auch das Programm im Fenster, nicht nur die Kommandozeile davor. */
function mitFensterBeenden(prozess: ChildProcess): void {
  if (process.platform !== "win32" || prozess.pid === undefined) prozess.kill();
  else execFile(systemprogramm("taskkill.exe"), ["/PID", String(prozess.pid), "/T", "/F"], { windowsHide: true }, () => prozess.kill());
}

type Ergebnis = Extract<ClaudeCodeVorgang, { art: "ruht" }>["ergebnis"];

/** null: Für dieses System gibt es kein Claude Code zum Holen. */
export function claudeCodeDesktopErstellen({
  ordner,
  kandidaten = () => [...orte(), ...weitereOrte()],
  holen: holAngaben = {},
  anmeldenMs = ANMELDEN_MS,
  fenster = process.platform === "win32" ? fensterOeffnen : null,
}: {
  ordner: string;
  /** Öffnet die Anmeldung in einem Fenster. null: Auf diesem System geht das nicht. */
  fenster?: ((programm: string, konsole: boolean) => ChildProcess) | null;
  /** Für Tests, wie `holen` und `anmeldenMs`. */
  kandidaten?: () => string[];
  holen?: Pick<HolAuftrag, "fetch" | "schluessel" | "frei" | "wartezeit">;
  anmeldenMs?: number;
}): ClaudeCodeDesktop | null {
  const system = plattform();
  if (system === null) return null;
  let vorgang: ClaudeCodeVorgang = { art: "ruht", ergebnis: null };
  let abbruch: AbortController | null = null;
  /** Was nach dem laufenden Vorgang sofort folgt. */
  let danach: (() => void) | null = null;
  let mitKonsole = false;
  let imHintergrund: { abbruch: AbortController; ende: Promise<void> } | null = null;
  const aufgeraeumt = aufraeumen(ordner);

  async function vorhandenes(): Promise<GefundeneCli> {
    let bestes: GefundeneCli | null = null;
    // Die Desktop-App von Claude legt in "WindowsApps" ein eigenes Claude.exe ab, das Fenster ginge auf.
    for (const programm of new Set(kandidaten().filter((k) => !/\\WindowsApps\\/i.test(k)))) {
      const gefunden = await cliSuchen([programm]);
      if (gefunden.stand.stand === "bereit") return gefunden;
      if (gefunden.stand.stand !== "fehlt") bestes ??= gefunden;
    }
    return bestes ?? cliSuchen([]);
  }

  async function suchen(): Promise<GefundeneCli> {
    const fremd = await vorhandenes();
    if (fremd.stand.stand === "bereit") return fremd;
    await aufgeraeumt;
    const [version] = await eigeneFassungen(ordner);
    const eigen = version === undefined ? null : await cliSuchen([eigenesProgramm(ordner, version)]);
    return eigen?.stand.stand === "bereit" ? eigen : fremd;
  }

  const angemeldet = (programm: string) =>
    new Promise<boolean>((fertig) => {
      // `claude auth status` endet mit 0, wenn es angemeldet ist, sonst mit 1. Die Ausgabe nennt das Konto, Turned verwirft sie.
      execFile(programm, ["auth", "status"], { cwd: tmpdir(), env: programmUmgebung(programm), timeout: STATUS_MS, windowsHide: true }, (fehler) => {
        // Endet es anders, etwa nach der Wartezeit, bleibt "Einschalten" erreichbar. Der Prüfaufruf nennt dann den Grund.
        fertig(fehler?.code !== 1);
      });
    });

  function anmeldungLaufenLassen(programm: string, konsole: boolean, signal: AbortSignal, oeffnen: typeof fenster): Promise<Ergebnis> {
    return new Promise((fertig) => {
      // Die Eingabe bleibt offen und leer: Turned reicht keinen Code weiter.
      const prozess = oeffnen
        ? oeffnen(programm, konsole)
        : spawn(programm, ["auth", "login", ...(konsole ? ["--console"] : [])], {
            cwd: tmpdir(),
            env: programmUmgebung(programm),
            stdio: ["pipe", "ignore", "ignore"],
            windowsHide: true,
          });
      const schliessen = () => { if (oeffnen) mitFensterBeenden(prozess); else prozess.kill(); };
      let ergebnis: Ergebnis = null;
      const beenden = (grund: Ergebnis) => {
        ergebnis ??= grund;
        schliessen();
      };
      const abbrechen = () => { beenden("abgebrochen"); };
      const mitTurned = schliessen;
      const uhr = setTimeout(() => { beenden("zeit"); }, anmeldenMs);
      const ende = (grund: Ergebnis) => {
        clearTimeout(uhr);
        signal.removeEventListener("abort", abbrechen);
        process.off("exit", mitTurned);
        fertig(ergebnis ?? grund);
      };
      signal.addEventListener("abort", abbrechen, { once: true });
      process.once("exit", mitTurned);
      prozess.stdin?.on("error", () => undefined);
      prozess.once("error", () => { ende("start"); });
      prozess.once("close", (code) => { ende(code === 0 ? "fertig" : "anmeldung"); });
      if (signal.aborted) abbrechen();
    });
  }

  function starten(aufgabe: (signal: AbortSignal) => Promise<Ergebnis>, zuerst: ClaudeCodeVorgang): void {
    if (abbruch !== null) return;
    const meiner = new AbortController();
    abbruch = meiner;
    vorgang = zuerst;
    void aufgabe(meiner.signal)
      .catch((fehler: unknown): Ergebnis => {
        if (meiner.signal.aborted) return "abgebrochen";
        console.error(fehler);
        return fehler instanceof HolFehler ? fehler.grund : "start";
      })
      .then((ergebnis) => {
        vorgang = { art: "ruht", ergebnis };
        abbruch = null;
        const folge = danach;
        danach = null;
        if (ergebnis === "abgebrochen") folge?.();
      });
  }

  async function anmeldenWennNoetig(signal: AbortSignal, konsole: boolean, oeffnen: typeof fenster = null): Promise<Ergebnis> {
    const { stand, programm } = await suchen();
    if (stand.stand !== "bereit" || programm === null) return "start";
    if (await angemeldet(programm)) return "fertig";
    signal.throwIfAborted();
    mitKonsole = konsole;
    vorgang = { art: "anmelden", ...(oeffnen ? { fenster: "offen" } : fenster ? { fenster: "moeglich" } : {}) };
    const ergebnis = await anmeldungLaufenLassen(programm, konsole, signal, oeffnen);
    // Wer das Fenster nach der Anmeldung selbst schliesst, ist trotzdem angemeldet.
    return ergebnis === "anmeldung" && oeffnen && (await angemeldet(programm)) ? "fertig" : ergebnis;
  }

  return {
    mb: downloadMb(system),
    suchen,
    angemeldet,
    vorgang: () => vorgang,
    holen: () => {
      starten(
        async (signal) => {
          // Was die Person anklickt, geht einer Aktualisierung im Hintergrund vor.
          imHintergrund?.abbruch.abort();
          await imHintergrund?.ende;
          await aufgeraeumt;
          await fassungHolen({
            ordner,
            plattform: system,
            signal,
            fortschritt: (geladen, groesse) => { vorgang = { art: "holen", geladen, groesse }; },
            pruefen: () => { vorgang = { art: "pruefen" }; },
            ...holAngaben,
          });
          return anmeldenWennNoetig(signal, false);
        },
        { art: "holen", geladen: 0, groesse: null },
      );
    },
    anmelden: (konsole) => {
      starten((signal) => anmeldenWennNoetig(signal, konsole), { art: "anmelden" });
    },
    imFenster: () => {
      if (vorgang.art !== "anmelden" || vorgang.fenster !== "moeglich") return;
      const konsole = mitKonsole;
      danach = () => { starten((signal) => anmeldenWennNoetig(signal, konsole, fenster), { art: "anmelden", fenster: "offen" }); };
      abbruch?.abort();
    },
    abbrechen: () => {
      danach = null;
      abbruch?.abort();
    },
    aktualisieren: async () => {
      if (abbruch !== null || imHintergrund !== null) return;
      // Schon die Suche zählt als laufend, sie dauert mit `vorhandenes` Sekunden: Ein Klick auf "holen" bricht sie so ab
      // und wartet, statt parallel zu laden (Ticket 632). Bis zum ersten `await` läuft der Block ohne Unterbruch.
      const meiner = new AbortController();
      const ende = (async () => {
        await aufgeraeumt;
        if ((await eigeneFassungen(ordner)).length === 0 || (await vorhandenes()).stand.stand === "bereit") return;
        meiner.signal.throwIfAborted();
        await fassungHolen({ ordner, plattform: system, signal: meiner.signal, ...holAngaben });
      })().catch((fehler: unknown) => {
        if (!meiner.signal.aborted) console.error("Claude Code nicht aktualisiert, die bisherige Fassung bleibt:", fehler);
      });
      imHintergrund = { abbruch: meiner, ende };
      await ende;
      imHintergrund = null;
    },
  };
}

/** Einmal am Tag, zuerst eine Minute nach dem Start, damit der Download den Start nicht bremst. */
const TAKT_MS = 24 * 60 * 60_000;
const ERSTES_MAL_MS = 60_000;

/** Hält das geholte Claude Code aktuell, solange es jemand eingeschaltet hat. Sonst fragt Turned nicht bei Anthropic nach. */
export function aktualisierungPlanen(desktop: ClaudeCodeDesktop, verwaltungUrl: string): void {
  const einmal = async () => {
    if (await claudeCodeEingeschaltet(verwaltungUrl)) await desktop.aktualisieren();
  };
  const ohneAbsturz = () => void einmal().catch((fehler: unknown) => { console.error(fehler); });
  setTimeout(ohneAbsturz, ERSTES_MAL_MS).unref();
  setInterval(ohneAbsturz, TAKT_MS).unref();
}

/** Liest als Superuser, denn unter Row-Level Security sieht ohne Person niemand eine Zeile. Liest nur, ob es eine gibt. */
async function claudeCodeEingeschaltet(verwaltungUrl: string): Promise<boolean> {
  const client = new pg.Client({ connectionString: verwaltungUrl });
  await client.connect();
  try {
    const { rows } = await client.query<{ da: boolean }>("SELECT EXISTS (SELECT 1 FROM claude_code_zugang) AS da");
    return rows[0]?.da === true;
  } finally {
    await client.end();
  }
}
