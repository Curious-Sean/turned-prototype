import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { testordnerAnlegen } from "../scripts/testablage";
import { eingesperrtAusfuehren } from "../src/server/eingesperrt";
import { schaltplanZeichnen, schaltplanzeichnerErstellen } from "../src/server/schaltplan";

// Ticket 560: Der Quelltext eines Schaltplans kommt vom Modell und ist nicht vertrauenswürdig. Diese Tests prüfen, was
// das Programm, das ihn zeichnet, nicht darf. Ob das Bild im Gespräch steht, prüft browser/fachzeichen.spec.ts.

/** Ein Programm für die Tests, allein in seinem Ordner. */
function programm(code: string): string {
  const datei = join(testordnerAnlegen("turned-eingesperrt-"), "programm.mjs");
  writeFileSync(datei, code);
  return datei;
}

const GRENZEN = { zeitlimitMs: 20_000, speicherMb: 64, ausgabeMaxBytes: 1_000 };

describe("Eingesperrtes Programm", () => {
  test("sieht keine Umgebungsvariablen", async () => {
    process.env.TURNED_PROBE_SCHLUESSEL = "geheim";
    const skript = programm("process.stdout.write(JSON.stringify(Object.keys(process.env)));");
    expect(await eingesperrtAusfuehren({ skript, eingabe: "", ...GRENZEN })).toBe("[]");
    delete process.env.TURNED_PROBE_SCHLUESSEL;
  });

  test("liest keine Dateien von turned, schreibt nichts und startet nichts", async () => {
    const skript = programm(`
      import { readFileSync, writeFileSync } from "node:fs";
      import { spawnSync } from "node:child_process";
      import { Worker } from "node:worker_threads";
      const versuche = [
        () => readFileSync(${JSON.stringify(resolve("package.json"))}),
        () => readFileSync("/etc/passwd"),
        () => readFileSync("/proc/" + process.ppid + "/environ"),
        () => writeFileSync(import.meta.filename + ".neu", "x"),
        () => spawnSync(process.execPath, ["-v"]),
        () => new Worker("1", { eval: true }),
      ];
      process.stdout.write(versuche.map((v) => { try { v(); return "ging"; } catch (e) { return e.code; } }).join(" "));`);
    expect(await eingesperrtAusfuehren({ skript, eingabe: "", ...GRENZEN })).toBe(Array(6).fill("ERR_ACCESS_DENIED").join(" "));
  });

  test("endet am Zeitlimit, am Speicher und bei zu langer Ausgabe", async () => {
    const endlos = programm("for (;;);");
    await expect(eingesperrtAusfuehren({ skript: endlos, eingabe: "", ...GRENZEN, zeitlimitMs: 500 })).rejects.toThrow("Zeitlimit");
    const hungrig = programm("const a = []; for (;;) a.push(new Array(1e5).fill(1.5));");
    await expect(eingesperrtAusfuehren({ skript: hungrig, eingabe: "", ...GRENZEN })).rejects.toThrow("ohne Ergebnis");
    const geschwaetzig = programm('process.stdout.write("x".repeat(2000));');
    await expect(eingesperrtAusfuehren({ skript: geschwaetzig, eingabe: "", ...GRENZEN })).rejects.toThrow("Ausgabe");
  });
});

describe("Schaltplan zeichnen", () => {
  test("ein Stromkreis wird ein SVG mit eingebetteter Schrift, ohne Adresse nach aussen", async () => {
    const svg = await schaltplanZeichnen("\\draw (0,0) to[battery1, l=$U_0$] (0,2) to[R, l=10 kΩ] (3,2) to[C, l=für $5\\,µF$] (3,0) -- (0,0);");
    expect(svg).toMatch(/^<svg [^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    expect(svg).toContain('@font-face{font-family:cmmi10;src:url("data:font/ttf;base64,');
    expect(svg.replaceAll(/xmlns(:xlink)?="[^"]*"/g, "")).not.toContain("http");
  });

  test.each([
    ["ein unbekanntes Bauteil", "\\draw (0,0) to[Quatsch] (2,0);"],
    ["ein abgebrochener Quelltext", "\\draw (0,0) to[R"],
    ["ein Fehler trotz \\nonstopmode", "\\nonstopmode \\draw (0,0) to[R] (2,0); \\gibtesnicht"],
    ["gar keine Zeichnung", "\\relax"],
    ["\\input auf eine Datei des Servers", "\\input{/etc/passwd} \\draw (0,0) to[R] (2,0);"],
    ["\\openin auf eine Datei des Servers", `\\newread\\f \\openin\\f=${resolve("package.json")} \\ifeof\\f \\gibtesnicht \\fi \\draw (0,0) to[R] (2,0);`],
    ["endloses Schreiben", "\\newwrite\\f \\immediate\\openout\\f=x \\def\\a{\\immediate\\write\\f{aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa}\\a}\\a"],
  ])("%s ergibt keinen Schaltplan", async (_was, quelltext) => {
    await expect(schaltplanZeichnen(quelltext)).rejects.toThrow("ohne Ergebnis");
  });

  test("eine Endlosschleife in TeX endet am Zeitlimit", async () => {
    await expect(schaltplanZeichnen("\\def\\a{\\a}\\a", 6_000)).rejects.toThrow("Zeitlimit");
  });
});

test("Der gleiche Quelltext wird einmal gezeichnet, verschiedene höchstens zwei zugleich", async () => {
  let zugleich = 0;
  let hoechstens = 0;
  const gezeichnet: string[] = [];
  const zeichner = schaltplanzeichnerErstellen(async (quelltext) => {
    gezeichnet.push(quelltext);
    hoechstens = Math.max(hoechstens, ++zugleich);
    await new Promise((weiter) => setTimeout(weiter, 5));
    zugleich--;
    if (quelltext === "kaputt") throw new Error("ohne Ergebnis");
    return `<svg>${quelltext}</svg>`;
  });
  expect(await Promise.all(["a", "a", "b", "kaputt", "c"].map(zeichner))).toEqual(["<svg>a</svg>", "<svg>a</svg>", "<svg>b</svg>", null, "<svg>c</svg>"]);
  expect(await zeichner("a")).toBe("<svg>a</svg>");
  expect(await zeichner("kaputt")).toBeNull();
  expect(gezeichnet).toEqual(["a", "b", "kaputt", "c"]);
  expect(hoechstens).toBe(2);
});
