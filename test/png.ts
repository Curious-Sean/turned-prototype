import { crc32, deflateSync, inflateSync } from "node:zlib";

/** Ein PNG als Pixel, je vier Bytes RGBA. Nur für Tests, nur 8 Bit RGBA ohne Zeilensprung, wie resvg es schreibt. */
export interface Pixelbild {
  breite: number;
  hoehe: number;
  pixel: Uint8Array;
}

const SIGNATUR = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function istPng(daten: Uint8Array): boolean {
  return SIGNATUR.every((b, i) => daten[i] === b);
}

/** Liest ein PNG mit 8 Bit RGBA (Farbtyp 6). Andere Arten wirft es ab, statt sie falsch zu lesen. */
export function pngLesen(daten: Uint8Array): Pixelbild {
  if (!istPng(daten)) throw new Error("Kein PNG");
  const sicht = new DataView(daten.buffer, daten.byteOffset, daten.byteLength);
  let breite = 0;
  let hoehe = 0;
  const idat: Uint8Array[] = [];
  for (let stelle = 8; stelle < daten.length; ) {
    const laenge = sicht.getUint32(stelle);
    const typ = String.fromCharCode(...daten.subarray(stelle + 4, stelle + 8));
    const inhalt = daten.subarray(stelle + 8, stelle + 8 + laenge);
    if (typ === "IHDR") {
      breite = sicht.getUint32(stelle + 8);
      hoehe = sicht.getUint32(stelle + 12);
      if (inhalt[8] !== 8 || inhalt[9] !== 6 || inhalt[12] !== 0) throw new Error("Nur 8 Bit RGBA ohne Zeilensprung");
    }
    if (typ === "IDAT") idat.push(inhalt);
    stelle += 12 + laenge;
  }
  const roh = inflateSync(Buffer.concat(idat));
  const zeile = breite * 4;
  const pixel = new Uint8Array(zeile * hoehe);
  for (let y = 0; y < hoehe; y++) {
    const filter = roh[y * (zeile + 1)];
    for (let x = 0; x < zeile; x++) {
      const wert = roh[y * (zeile + 1) + 1 + x] ?? 0;
      const links = x >= 4 ? (pixel[y * zeile + x - 4] ?? 0) : 0;
      const oben = y > 0 ? (pixel[(y - 1) * zeile + x] ?? 0) : 0;
      const obenLinks = x >= 4 && y > 0 ? (pixel[(y - 1) * zeile + x - 4] ?? 0) : 0;
      let vorhersage = 0;
      if (filter === 1) vorhersage = links;
      else if (filter === 2) vorhersage = oben;
      else if (filter === 3) vorhersage = Math.floor((links + oben) / 2);
      else if (filter === 4) {
        const p = links + oben - obenLinks;
        const [pa, pb, pc] = [Math.abs(p - links), Math.abs(p - oben), Math.abs(p - obenLinks)];
        vorhersage = pa <= pb && pa <= pc ? links : pb <= pc ? oben : obenLinks;
      }
      pixel[y * zeile + x] = (wert + vorhersage) & 0xff;
    }
  }
  return { breite, hoehe, pixel };
}

/** Zählt die Pixel, für die `passt(r, g, b, a)` gilt. */
export function pixelZaehlen(bild: Pixelbild, passt: (r: number, g: number, b: number, a: number) => boolean): number {
  let anzahl = 0;
  const p = bild.pixel;
  for (let i = 0; i < p.length; i += 4) if (passt(p[i] ?? 0, p[i + 1] ?? 0, p[i + 2] ?? 0, p[i + 3] ?? 0)) anzahl++;
  return anzahl;
}

/** Ein einfarbiges PNG mit 8 Bit RGBA in der verlangten Grösse. */
export function pngBauen(breite: number, hoehe: number): Uint8Array<ArrayBuffer> {
  const stueck = (typ: string, inhalt: Uint8Array) => {
    const kopf = Buffer.alloc(8);
    kopf.writeUInt32BE(inhalt.length, 0);
    kopf.write(typ, 4, "ascii");
    const pruefsumme = Buffer.alloc(4);
    pruefsumme.writeUInt32BE(crc32(Buffer.concat([kopf.subarray(4), inhalt])), 0);
    return Buffer.concat([kopf, inhalt, pruefsumme]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(breite, 0);
  ihdr.writeUInt32BE(hoehe, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const zeilen = Buffer.alloc((breite * 4 + 1) * hoehe, 0xff);
  for (let y = 0; y < hoehe; y++) zeilen[y * (breite * 4 + 1)] = 0;
  const png = Buffer.concat([Buffer.from(SIGNATUR), stueck("IHDR", ihdr), stueck("IDAT", deflateSync(zeilen)), stueck("IEND", new Uint8Array())]);
  return new Uint8Array(png);
}
