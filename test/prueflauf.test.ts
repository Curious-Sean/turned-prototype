import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { testordnerAnlegen } from "../scripts/testablage";
import { arbeiterJeLauf, browserJeLauf, direktaufrufMeldung, plaetze } from "../scripts/prueflauf";

let ordner: string | undefined;
const gestartet: ChildProcess[] = [];
afterEach(() => {
  for (const kind of gestartet.splice(0)) kind.kill("SIGKILL");
  if (ordner !== undefined) rmSync(ordner, { recursive: true, force: true });
  ordner = undefined;
});

/** Eigene Plätze für einen Test, damit er nicht hinter echten Prüfläufen ansteht. */
function eigenerOrt(): string {
  ordner = testordnerAnlegen("turned-prueflauftest-");
  return ordner;
}

interface Lauf {
  kind: ChildProcess;
  /** Erfüllt, sobald der Prozess beendet ist und seine Ausgabe vollständig gelesen wurde. */
  ende: Promise<{ code: number | null; ausgabe: string }>;
  /** Erfüllt, sobald der Prozess beendet ist, auch wenn ein Kindprozess von ihm die Ausgabe noch offen hält. */
  beendet: Promise<void>;
}

/** Startet `scripts/prueflauf.ts` mit einem Befehl, wie es die Skripte in package.json tun. */
function anstellen(ort: string, anzahl: number, befehl: string[], env: NodeJS.ProcessEnv = {}): Lauf {
  const umgebung: NodeJS.ProcessEnv = {
    ...process.env,
    TURNED_PRUEFLAUF_PLAETZE: ort,
    TURNED_PRUEFLAEUFE: String(anzahl),
    ...env,
  };
  // Dieser Test läuft selbst in einem Platz. Ohne das Entfernen nähme der Aufruf darunter nie einen eigenen.
  if (env.TURNED_IM_PRUEFLAUF === undefined) delete umgebung.TURNED_IM_PRUEFLAUF;
  const kind = spawn(process.execPath, ["scripts/prueflauf.ts", ...befehl], { env: umgebung });
  gestartet.push(kind);
  let ausgabe = "";
  kind.stdout.on("data", (stueck: Buffer) => (ausgabe += stueck.toString()));
  kind.stderr.on("data", (stueck: Buffer) => (ausgabe += stueck.toString()));
  const ende = new Promise<{ code: number | null; ausgabe: string }>((aufloesen) => {
    kind.once("close", (code) => {
      aufloesen({ code, ausgabe });
    });
  });
  const beendet = new Promise<void>((aufloesen) => {
    kind.once("exit", () => {
      aufloesen();
    });
  });
  return { kind, ende, beendet };
}

/** Ein Befehl, der Beginn und Ende mit Namen ins Protokoll schreibt und dazwischen `dauerMs` wartet. */
function arbeit(protokoll: string, name: string, dauerMs: number): string[] {
  const code =
    `const fs = require("node:fs");` +
    `fs.appendFileSync(${JSON.stringify(protokoll)}, "beginn ${name} " + process.pid + "\\n");` +
    `setTimeout(() => fs.appendFileSync(${JSON.stringify(protokoll)}, "ende ${name}\\n"), ${String(dauerMs)});`;
  return [process.execPath, "-e", code];
}

function zeilen(protokoll: string): string[] {
  if (!existsSync(protokoll)) return [];
  return readFileSync(protokoll, "utf8").split("\n").filter((zeile) => zeile !== "");
}

/** Beginn und Ende ohne Prozessnummer, in der Reihenfolge des Schreibens. */
function ablauf(protokoll: string): string[] {
  return zeilen(protokoll).map((zeile) => zeile.split(" ").slice(0, 2).join(" "));
}

async function bis(bedingung: () => boolean, grenzeMs = 30_000): Promise<void> {
  const beginn = Date.now();
  while (!bedingung()) {
    if (Date.now() - beginn > grenzeMs) throw new Error("Bedingung nicht rechtzeitig erfüllt");
    await new Promise((aufloesen) => setTimeout(aufloesen, 50));
  }
}

describe("Anstehen für Prüfläufe", { timeout: 120_000 }, () => {
  it("lässt bei einem Platz den zweiten Lauf warten, bis der erste fertig ist, und nennt den Grund", async () => {
    const ort = eigenerOrt();
    const protokoll = join(ort, "protokoll");
    const erster = anstellen(ort, 1, arbeit(protokoll, "a", 3000));
    await bis(() => ablauf(protokoll).includes("beginn a"));
    const zweiter = anstellen(ort, 1, arbeit(protokoll, "b", 100));
    const [a, b] = await Promise.all([erster.ende, zweiter.ende]);
    expect(ablauf(protokoll)).toEqual(["beginn a", "ende a", "beginn b", "ende b"]);
    expect(a.code).toBe(0);
    expect(a.ausgabe).toBe("");
    expect(b.code).toBe(0);
    expect(b.ausgabe).toContain("Warte auf einen freien Platz");
    expect(b.ausgabe).toContain("Platz frei nach");
  });

  it("lässt bei zwei Plätzen zwei Läufe gleichzeitig rechnen und den dritten warten", async () => {
    const ort = eigenerOrt();
    const protokoll = join(ort, "protokoll");
    const erster = anstellen(ort, 2, arbeit(protokoll, "a", 3000));
    const zweiter = anstellen(ort, 2, arbeit(protokoll, "b", 3000));
    await bis(() => ablauf(protokoll).length === 2);
    const dritter = anstellen(ort, 2, arbeit(protokoll, "c", 100));
    await Promise.all([erster.ende, zweiter.ende, dritter.ende]);
    const reihenfolge = ablauf(protokoll);
    expect(reihenfolge.slice(0, 2).sort()).toEqual(["beginn a", "beginn b"]);
    const beginnC = reihenfolge.indexOf("beginn c");
    expect(Math.min(reihenfolge.indexOf("ende a"), reihenfolge.indexOf("ende b"))).toBeLessThan(beginnC);
  });

  it("gibt Ausgabe und Exit-Code des Befehls weiter", async () => {
    const ort = eigenerOrt();
    const lauf = anstellen(ort, 1, [process.execPath, "-e", `console.log("hallo"); process.exit(3);`]);
    const { code, ausgabe } = await lauf.ende;
    expect(code).toBe(3);
    expect(ausgabe).toBe("hallo\n");
  });

  it("gibt den Platz frei, wenn ein Lauf ohne Aufräumen stirbt", async () => {
    const ort = eigenerOrt();
    const protokoll = join(ort, "protokoll");
    const abgestuerzt = anstellen(ort, 1, arbeit(protokoll, "a", 600_000));
    await bis(() => ablauf(protokoll).includes("beginn a"));
    const pidDerArbeit = Number(zeilen(protokoll)[0]?.split(" ")[2]);
    try {
      abgestuerzt.kind.kill("SIGKILL");
      await abgestuerzt.beendet;
      const naechster = anstellen(ort, 1, arbeit(protokoll, "b", 100));
      const { code } = await naechster.ende;
      expect(code).toBe(0);
      expect(ablauf(protokoll)).toEqual(["beginn a", "beginn b", "ende b"]);
    } finally {
      // Der Befehl des abgestürzten Laufs lebt weiter, wie nach einem echten Absturz. Hier beenden, sonst bleibt er zehn Minuten.
      process.kill(pidDerArbeit, "SIGKILL");
    }
  });

  it("nimmt innerhalb eines Platzes keinen zweiten: Ein Skript, das ein anderes aufruft, wartet nicht auf sich selbst", async () => {
    const ort = eigenerOrt();
    const protokoll = join(ort, "protokoll");
    const innen = [process.execPath, "scripts/prueflauf.ts", ...arbeit(protokoll, "innen", 100)];
    const { code, ausgabe } = await anstellen(ort, 1, innen).ende;
    expect(code).toBe(0);
    expect(ausgabe).toBe("");
    expect(ablauf(protokoll)).toEqual(["beginn innen", "ende innen"]);
  });

  it("erlaubt ohne Umgebungsvariable drei Läufe und folgt TURNED_PRUEFLAEUFE", () => {
    expect(plaetze({})).toBe(3);
    expect(plaetze({ TURNED_PRUEFLAEUFE: "4" })).toBe(4);
    expect(plaetze({ TURNED_PRUEFLAEUFE: "0" })).toBe(3);
    expect(plaetze({ TURNED_PRUEFLAEUFE: "viele" })).toBe(3);
  });

  it("begrenzt die Arbeitsprozesse von Vitest auf alle Kerne bis auf einen, den Postgres braucht", () => {
    expect(arbeiterJeLauf({}, 8)).toBe(7);
    expect(arbeiterJeLauf({}, 1)).toBe(1);
    expect(arbeiterJeLauf({ TURNED_ARBEITER: "5" }, 8)).toBe(5);
  });

  it("begrenzt die Arbeitsprozesse von Playwright auf die Hälfte der Kerne, weil jeder einen Browser startet", () => {
    expect(browserJeLauf({}, 8)).toBe(4);
    expect(browserJeLauf({}, 1)).toBe(1);
    expect(browserJeLauf({ TURNED_ARBEITER: "2" }, 8)).toBe(2);
  });
});

describe("Tests nur über npm run browser und npm run test", () => {
  it("meldet beim direkten Aufruf von Playwright den richtigen Befehl", () => {
    const meldung = direktaufrufMeldung("browser", {});
    expect(meldung).toContain("npm run browser -- <datei>");
  });

  it("meldet beim direkten Aufruf von Vitest den richtigen Befehl", () => {
    const meldung = direktaufrufMeldung("test", {});
    expect(meldung).toContain("npm run test -- <datei>");
  });

  it("lässt einen Lauf durch, der über scripts/prueflauf.ts gestartet wurde", () => {
    expect(direktaufrufMeldung("browser", { TURNED_IM_PRUEFLAUF: "1" })).toBeNull();
    expect(direktaufrufMeldung("test", { TURNED_IM_PRUEFLAUF: "1" })).toBeNull();
  });
});
