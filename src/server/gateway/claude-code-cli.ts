import { execFile } from "node:child_process";
import { readdirSync } from "node:fs";
import { access, constants } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import type { ClaudeCodeCli } from "../../shared/schemas";
import { desktopApp } from "../desktop";

// Die Claude Code CLI auf dem Rechner, auf dem turned läuft (Ticket 466, ADR 0012). turned sucht das Programm und fragt nur
// nach der Version. Die Desktop-App kann es auch holen und fragt, ob es angemeldet ist (Ticket 618,
// ../claude-code-desktop.ts). Mit welchem Konto, liest turned nie.

/** Ab dieser Version kennt die CLI alle Optionen, mit denen `claude-code.ts` sie startet. Wert wie bei LearnHarness. */
export const MINDESTVERSION = "2.1.259";

/** So lange darf `claude --version` höchstens dauern. */
const WARTEZEIT = 5_000;

/**
 * Was die CLI aus der Umgebung von turned bekommt, sonst nichts. turned lädt `.env` in `process.env`: Ein
 * ANTHROPIC_API_KEY von dort ginge der Anmeldung der Person vor und turned bezahlte, ohne dass es jemand merkt.
 */
const DURCHGEREICHT = [
  // Programme, Heimordner und temporäre Dateien. Im Heimordner liegt die Anmeldung der CLI.
  ...["PATH", "HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "TEMP", "TMP", "LANG", "LC_ALL", "XDG_CONFIG_HOME"],
  // Windows
  ...["USERPROFILE", "USERNAME", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "PROGRAMDATA", "SystemRoot", "SystemDrive", "ComSpec", "PATHEXT"],
  // Windows: Damit findet und startet Claude Code den Browser für die Anmeldung (Ticket 622).
  ...["windir", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432", "CommonProgramFiles", "CommonProgramFiles(x86)", "CommonProgramW6432", "ALLUSERSPROFILE", "PUBLIC", "OS", "PROCESSOR_ARCHITECTURE", "NUMBER_OF_PROCESSORS", "SESSIONNAME", "COMPUTERNAME", "USERDOMAIN"],
  // Netz hinter einem Proxy
  ...["HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy", "NODE_EXTRA_CA_CERTS"],
  // Ein eigener Ort der Einstellungen und die Anmeldung mit `claude setup-token`, beides von Claude Code selbst
  ...["CLAUDE_CONFIG_DIR", "CLAUDE_CODE_OAUTH_TOKEN"],
];

/** Die Umgebung für die CLI, siehe `DURCHGEREICHT`. */
export function cliUmgebung(umgebung: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries(DURCHGEREICHT.flatMap((name) => (umgebung[name] === undefined ? [] : [[name, umgebung[name]]])));
}

/**
 * Die Umgebung für ein bestimmtes Programm. Das von Turned geholte erneuert sich nicht selbst: Es legte sonst eine zweite
 * Installation im Heimordner an. Neue Fassungen holt Turned, siehe `claude-code-holen.ts`.
 */
export function programmUmgebung(programm: string): NodeJS.ProcessEnv {
  const { claudeCodeOrdner } = desktopApp;
  const eigenes = claudeCodeOrdner !== null && programm.startsWith(claudeCodeOrdner + path.sep);
  return { ...cliUmgebung(), ...(eigenes ? { DISABLE_UPDATES: "1" } : {}) };
}

/** Wo die CLI liegen kann: zuerst im PATH, dann an den Orten der üblichen Installationen. */
export function orte(umgebung: NodeJS.ProcessEnv = process.env, plattform: NodeJS.Platform = process.platform, heim = homedir()): string[] {
  const windows = plattform === "win32";
  const p = windows ? path.win32 : path.posix;
  const programm = windows ? "claude.exe" : "claude";
  const imPfad = (umgebung.PATH ?? umgebung.Path ?? "").split(p.delimiter).filter((o) => p.isAbsolute(o));
  const lokal = umgebung.LOCALAPPDATA ?? p.join(heim, "AppData", "Local");
  const npm = p.join(umgebung.APPDATA ?? p.join(heim, "AppData", "Roaming"), "npm");
  const fest = windows
    ? [
        p.join(heim, ".local", "bin"),
        p.join(heim, ".claude", "local"),
        p.join(lokal, "Microsoft", "WinGet", "Links"),
        p.join(heim, "scoop", "shims"),
        p.join(npm, "node_modules", "@anthropic-ai", "claude-code", "bin"),
      ]
    : [p.join(heim, ".local", "bin"), p.join(heim, ".claude", "local"), p.join(heim, ".npm-global", "bin"), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"];
  return [...new Set([...imPfad, ...fest].map((ordner) => p.join(ordner, programm)))];
}

/**
 * Weitere Orte für die Desktop-App (Ticket 618). Sie startet nicht aus der Kommandozeile und kennt deren PATH oft nicht.
 * `auflisten` nennt die Namen in einem Ordner, ohne den Ordner eine leere Liste.
 */
export function weitereOrte(
  umgebung: NodeJS.ProcessEnv = process.env,
  plattform: NodeJS.Platform = process.platform,
  heim = homedir(),
  auflisten: (ordner: string) => string[] = ordnerLesen,
): string[] {
  if (plattform !== "win32") {
    const p = path.posix;
    const nvm = p.join(heim, ".nvm", "versions", "node");
    return [...auflisten(nvm).map((v) => p.join(nvm, v, "bin")), p.join(heim, ".volta", "bin")].map((o) => p.join(o, "claude"));
  }
  const p = path.win32;
  // npm legt nur ein Skript in den PATH, das Programm liegt daneben im Paket.
  const npm = (umgebung.PATH ?? umgebung.Path ?? "").split(p.delimiter).filter((o) => p.isAbsolute(o));
  // WinGet legt ohne Entwicklermodus keine Verknüpfung in "Links" an, dann liegt das Programm nur im Paketordner.
  const pakete = p.join(umgebung.LOCALAPPDATA ?? p.join(heim, "AppData", "Local"), "Microsoft", "WinGet", "Packages");
  const programme = umgebung.ProgramFiles ?? "C:\\Program Files";
  return [
    ...auflisten(pakete).filter((n) => n.startsWith("Anthropic.ClaudeCode_")).map((n) => p.join(pakete, n)),
    p.join(programme, "WinGet", "Links"),
    ...[...npm, p.join(programme, "nodejs")].map((o) => p.join(o, "node_modules", "@anthropic-ai", "claude-code", "bin")),
  ].map((o) => p.join(o, "claude.exe"));
}

function ordnerLesen(ordner: string): string[] {
  try {
    return readdirSync(ordner);
  } catch {
    return [];
  }
}

/** Liest die Version aus der Ausgabe von `claude --version`, etwa "2.1.352 (Claude Code)". */
export function versionLesen(ausgabe: string): string | null {
  return /^\s*(\d+\.\d+\.\d+)\b/.exec(ausgabe)?.[1] ?? null;
}

/** Ob `version` mindestens `MINDESTVERSION` ist. */
export function neuGenug(version: string): boolean {
  return !neuer(MINDESTVERSION, version);
}

/** Ob `a` eine neuere Version ist als `b`. */
export function neuer(a: string, b: string): boolean {
  const teile = (v: string) => v.split(".").map(Number);
  const andere = teile(b);
  for (const [i, wert] of teile(a).entries()) {
    const gegen = andere[i] ?? 0;
    if (wert !== gegen) return wert > gegen;
  }
  return false;
}

export function versionFragen(programm: string, wartezeit = WARTEZEIT, signal?: AbortSignal): Promise<string | null> {
  return new Promise((fertig) => {
    // Ohne Shell und ausserhalb des Projekts.
    execFile(programm, ["--version"], { cwd: tmpdir(), env: programmUmgebung(programm), timeout: wartezeit, windowsHide: true, ...(signal ? { signal } : {}) }, (fehler, ausgabe) => {
      fertig(fehler ? null : versionLesen(ausgabe));
    });
  });
}

/** Die gefundene CLI. `programm` bleibt auf dem Server, die Oberfläche erfährt nur `stand`. */
export interface GefundeneCli {
  stand: ClaudeCodeCli;
  programm: string | null;
}

/**
 * Sucht die CLI und prüft ihre Version. Das erste ausführbare Programm aus `kandidaten` gilt, wie in der Kommandozeile.
 */
export async function cliSuchen(kandidaten: string[] = orte()): Promise<GefundeneCli> {
  for (const programm of kandidaten) {
    if (!(await access(programm, constants.X_OK).then(() => true, () => false))) continue;
    const version = await versionFragen(programm);
    const stand = version === null ? "unklar" : neuGenug(version) ? "bereit" : "zu_alt";
    return { stand: { stand, version, mindestens: MINDESTVERSION, desktop: null }, programm };
  }
  return { stand: { stand: "fehlt", version: null, mindestens: MINDESTVERSION, desktop: null }, programm: null };
}
