import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { testordnerAnlegen } from "../scripts/testablage";

// Ticket 129: Auch ein Merge ohne Konflikt verlangt die Prüfung. Git startet dort `pre-merge-commit`, nicht
// `pre-commit`. Der Test baut ein Wegwerf-Repo mit den Hooks aus .githooks und ersetzt `npm` durch einen Befehl, der
// seinen Aufruf festhält und mit einem vorgegebenen Code endet.

const HOOKS = resolve(".githooks");

let ordner: string | undefined;
afterEach(() => {
  if (ordner !== undefined) rmSync(ordner, { recursive: true, force: true });
  ordner = undefined;
});

/** Umgebung ohne GIT_*-Variablen: Läuft der Test selbst aus einem Hook, zeigten sie sonst auf das echte Repo. */
function umgebung(ersatz: string, code: number): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [name, wert] of Object.entries(process.env)) if (!name.startsWith("GIT_")) env[name] = wert;
  env.PATH = `${ersatz}:${process.env.PATH ?? ""}`;
  env.ERSATZ_CODE = String(code);
  return env;
}

/** Repo mit zwei Zweigen, die verschiedene Dateien ändern: `git merge seite` braucht einen Merge-Commit ohne Konflikt. */
function repoMitZweigen(code: number) {
  ordner = testordnerAnlegen("turned-mergetest-");
  const repo = join(ordner, "repo");
  const ersatz = join(ordner, "bin");
  const protokoll = join(ordner, "npm-aufgerufen");
  mkdirSync(repo);
  mkdirSync(ersatz);
  writeFileSync(join(ersatz, "npm"), `#!/bin/sh\necho "$@" >> "${protokoll}"\nexit $ERSATZ_CODE\n`);
  chmodSync(join(ersatz, "npm"), 0o755);
  const env = umgebung(ersatz, code);
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, env, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "haupt");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.invalid");
  git("config", "core.hooksPath", HOOKS);
  writeFileSync(join(repo, "a.txt"), "a\n");
  git("add", ".");
  git("commit", "-q", "--no-verify", "-m", "Basis");
  git("checkout", "-q", "-b", "seite");
  writeFileSync(join(repo, "b.txt"), "b\n");
  git("add", ".");
  git("commit", "-q", "--no-verify", "-m", "Seite");
  git("checkout", "-q", "haupt");
  writeFileSync(join(repo, "c.txt"), "c\n");
  git("add", ".");
  git("commit", "-q", "--no-verify", "-m", "Haupt");
  const vorher = git("rev-parse", "HEAD");
  const merge = spawnSync("git", ["merge", "--no-edit", "seite"], { cwd: repo, env, encoding: "utf8" });
  return { git, vorher, merge, protokoll };
}

describe("pre-merge-commit", () => {
  it("prüft bei einem Merge ohne Konflikt und lässt den Merge-Commit bei bestandener Prüfung zu", () => {
    const { git, vorher, merge, protokoll } = repoMitZweigen(0);
    expect(merge.status).toBe(0);
    expect(existsSync(protokoll)).toBe(true);
    expect(git("rev-parse", "HEAD^1")).toBe(vorher);
    expect(git("rev-parse", "HEAD^2")).toBe(git("rev-parse", "seite"));
  });

  it("verhindert den Merge-Commit, wenn die Prüfung scheitert", () => {
    const { git, vorher, merge, protokoll } = repoMitZweigen(1);
    expect(merge.status).not.toBe(0);
    expect(existsSync(protokoll)).toBe(true);
    expect(git("rev-parse", "HEAD")).toBe(vorher);
  });
});
