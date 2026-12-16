import { createServer, type Server } from "node:http";
import { rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { svgAlsPng } from "../src/server/svg-png";
import { pixelZaehlen, pngLesen } from "./png";
import { testordnerAnlegen } from "../scripts/testablage";

// Ticket 113: Der Server wandelt ein SVG aus einer eigenen Notiz in ein PNG. Das SVG stammt von der Person und kann
// bösartig sein, darum prüfen diese Tests, was beim Umwandeln nicht passieren darf.

const svg = (inhalt: string, masse = 'width="100" height="100"') =>
  new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ${masse}>${inhalt}</svg>`);

/** Kleinstes gültiges PNG: ein Pixel, nicht durchsichtig. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

async function umwandeln(daten: Uint8Array) {
  const ergebnis = await svgAlsPng(daten);
  if (!ergebnis.ok) throw new Error("nicht umgewandelt");
  return pngLesen(ergebnis.png);
}

const sichtbar = (_r: number, _g: number, _b: number, a: number) => a > 0;

describe("SVG umwandeln ohne Skripte und ohne fremde Adressen", () => {
  let ordner: string;
  let server: Server;
  let abrufe = 0;
  beforeAll(async () => {
    ordner = testordnerAnlegen("turned-svg-");
    await writeFile(join(ordner, "fremd.png"), PNG);
    // Gezählt werden nur Abrufe der Adresse aus dem SVG. Einmal kam neben notizen.test.ts ein fremder Abruf unbekannter
    // Herkunft an diesen Port.
    server = createServer((anfrage, antwort) => {
      if (anfrage.url === "/bild.png") abrufe++;
      antwort.writeHead(200, { "content-type": "image/png" }).end(PNG);
    });
    await new Promise<void>((bereit) => server.listen(0, "127.0.0.1", bereit));
  });
  afterAll(async () => {
    server.close();
    await rm(ordner, { recursive: true, force: true });
  });

  test("Bilder von einer Adresse im Netz lädt der Server nicht", async () => {
    const { port } = server.address() as AddressInfo;
    const adresse = `http://127.0.0.1:${port}/bild.png`;

    const bild = await umwandeln(
      svg(`<image href="${adresse}" width="100" height="100"/><image xlink:href="${adresse}" width="100" height="100"/>
        <style>@import url("${adresse}"); @font-face { font-family: Fern; src: url("${adresse}"); }</style>
        <text font-family="Fern" y="50">Netz</text>`),
    );

    expect(abrufe).toBe(0);
    expect(pixelZaehlen(bild, sichtbar)).toBeGreaterThan(0);
  });

  test("Dateien auf dem Server liest das Umwandeln nicht, auch nicht über einen Pfad im SVG", async () => {
    const pfad = join(ordner, "fremd.png");

    const bild = await umwandeln(
      svg(`<image href="${pfad}" width="100" height="100"/><image href="file://${pfad}" width="100" height="100"/>`),
    );

    expect(pixelZaehlen(bild, sichtbar)).toBe(0);
  });

  test("Skripte und Ereignisse im SVG ändern nichts, das PNG zeigt nur die Form", async () => {
    const mitSkript = await umwandeln(
      svg(`<script>document.querySelector("rect").setAttribute("fill", "#00f")</script>
        <rect width="100" height="100" fill="#c00" onload="this.setAttribute('fill', '#00f')"/>`),
    );

    expect(pixelZaehlen(mitSkript, (r, g, b) => r > 180 && g < 40 && b < 40)).toBe(mitSkript.breite * mitSkript.hoehe);
  });
});

describe("Beschriftungen im SVG", () => {
  test.each(["Arial", "Times New Roman", "serif", "monospace", "Eine Schrift, die es nicht gibt"])(
    "Text in %s erscheint im PNG, mit der Schrift, die turned mitbringt",
    async (schrift) => {
      const leer = await umwandeln(svg(`<text font-family="${schrift}" x="5" y="60" font-size="40"></text>`));
      const beschriftet = await umwandeln(svg(`<text font-family="${schrift}" x="5" y="60" font-size="40">Herz</text>`));

      expect(pixelZaehlen(leer, sichtbar)).toBe(0);
      // "Herz" in 40 px auf 100 px Breite, gerendert auf 2000 px: die Buchstaben bedecken Zehntausende Pixel.
      expect(pixelZaehlen(beschriftet, sichtbar)).toBeGreaterThan(20_000);
    },
  );
});

describe("Grösse des PNG", () => {
  // Die Notiz ist höchstens etwa 1000 CSS-Pixel breit, bei doppelter Pixeldichte braucht ein Bild in voller Breite 2000
  // Pixel. Die längste Seite bleibt bei höchstens 4000 Pixeln, auch wenn das SVG riesig ist.
  test.each([
    ["klein und quer", 'width="100" height="50"', [2000, 1000]],
    ["nur viewBox", 'viewBox="0 0 30 20"', [2000, 1333]],
    ["riesig", 'width="100000" height="100000"', [2000, 2000]],
    ["hoch und schmal", 'width="100" height="1000"', [400, 4000]],
  ] as const)("%s", async (_name, masse, [breite, hoehe]) => {
    const bild = await umwandeln(svg('<rect width="100%" height="100%" fill="#000"/>', masse));

    expect([bild.breite, bild.hoehe]).toEqual([breite, hoehe]);
  });

  test("ein Streifen, der weniger als ein Pixel hoch würde, gilt als nicht umwandelbar statt abzustürzen", async () => {
    const ergebnis = await svgAlsPng(svg('<rect width="100%" height="100%" fill="#000"/>', 'width="100000" height="1"'));

    expect(ergebnis).toEqual({ ok: false });
  });
});

describe("Kaputte und bösartige SVGs", () => {
  // Jede dieser Dateien ergibt `{ ok: false }`, der Server bleibt stehen und wandelt danach das nächste SVG wieder um.
  const lachen = Array.from({ length: 9 }, (_, i) => `<!ENTITY l${String(i + 1)} "${`&l${String(i)};`.repeat(10)}">`).join("");
  test.each([
    ["abgeschnittenes XML", new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect')],
    [
      "Entity-Bombe, die sich auf eine Milliarde Zeichen aufbläht",
      new TextEncoder().encode(
        `<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY l0 "ha">${lachen}]><svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><text y="9">&l9;</text></svg>`,
      ),
    ],
  ] as const)("%s", async (_name, daten) => {
    expect(await svgAlsPng(daten)).toEqual({ ok: false });
    await expect(umwandeln(svg('<rect width="100" height="100"/>'))).resolves.toMatchObject({ breite: 2000 });
  });

  test("ein SVG, das zu lange rechnet, bricht nach der Frist ab", async () => {
    const unschaerfe = Array.from({ length: 200 }, (_, i) => `<feGaussianBlur stdDeviation="${String(50 + i)}"/>`).join("");
    const teuer = svg(`<filter id="f">${unschaerfe}</filter><rect width="100" height="100" filter="url(#f)"/>`);

    const beginn = Date.now();
    const ergebnis = await svgAlsPng(teuer, { zeitLimitMs: 500 });

    expect(ergebnis).toEqual({ ok: false });
    expect(Date.now() - beginn).toBeLessThan(2000);
  });
});
