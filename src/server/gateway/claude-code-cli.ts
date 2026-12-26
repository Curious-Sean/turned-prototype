import { execFile } from "node:child_process";
import { access, constants } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import type { ClaudeCodeCli } from "../../shared/schemas";

// Die Claude Code CLI auf dem Rechner, auf dem turned läuft (Ticket 466, ADR 0012). Die Person installiert sie selbst und
// meldet sich selbst darin an. turned sucht das Programm und fragt nur nach der Version. Ob und mit welchem Konto es
// angemeldet ist, liest turned nicht.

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
  // Netz hinter einem Proxy
  ...["HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy", "NODE_EXTRA_CA_CERTS"],
  // Ein eigener Ort der Einstellungen und die Anmeldung mit `claude setup-token`, beides von Claude Code selbst
  ...["CLAUDE_CONFIG_DIR", "CLAUDE_CODE_OAUTH_TOKEN"],
];

/** Die Umgebung für die CLI, siehe `DURCHGEREICHT`. */
export function cliUmgebung(umgebung: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries(DURCHGEREICHT.flatMap((name) => (umgebung[name] === undefined ? [] : [[name, umgebung[name]]])));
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

/** Liest die Version aus der Ausgabe von `claude --version`, etwa "2.1.352 (Claude Code)". */
export function versionLesen(ausgabe: string): string | null {
  return /^\s*(\d+\.\d+\.\d+)\b/.exec(ausgabe)?.[1] ?? null;
}

/** Ob `version` mindestens `MINDESTVERSION` ist. */
export function neuGenug(version: string): boolean {
  const teile = (v: string) => v.split(".").map(Number);
  const [ist, soll] = [teile(version), teile(MINDESTVERSION)];
  for (const [i, s] of soll.entries()) {
    const wert = ist[i] ?? 0;
    if (wert !== s) return wert > s;
  }
  return true;
}

function versionFragen(programm: string): Promise<string | null> {
  return new Promise((fertig) => {
    // Ohne Shell und ausserhalb des Projekts.
    execFile(programm, ["--version"], { cwd: tmpdir(), env: cliUmgebung(), timeout: WARTEZEIT, windowsHide: true }, (fehler, ausgabe) => {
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
    return { stand: { stand, version, mindestens: MINDESTVERSION }, programm };
  }
  return { stand: { stand: "fehlt", version: null, mindestens: MINDESTVERSION }, programm: null };
}
