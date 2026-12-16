import { crc32 } from "node:zlib";

/** Eine Datei im ZIP. `pfad` mit "/" zwischen Ordnern, ohne "/" am Anfang. */
export interface ZipEintrag {
  pfad: string;
  daten: Uint8Array;
}

/**
 * Packt Dateien in ein ZIP nach APPNOTE.TXT von PKWARE, ungepackt ("stored"). Die Dateien des Exports sind PNGs und
 * kurze Texte, PNGs sind schon gepackt, darum lohnt Deflate kaum. Eigener Code statt einer Bibliothek, weil das Format
 * dafür klein ist. Namen in UTF-8 (Bit 11), ohne ZIP64, also höchstens 65535 Dateien und 4 GB.
 */
export function zipPacken(eintraege: readonly ZipEintrag[], zeit = new Date()): Uint8Array<ArrayBuffer> {
  const kodierer = new TextEncoder();
  const dosZeit = (zeit.getHours() << 11) | (zeit.getMinutes() << 5) | Math.floor(zeit.getSeconds() / 2);
  const dosDatum = ((Math.max(zeit.getFullYear(), 1980) - 1980) << 9) | ((zeit.getMonth() + 1) << 5) | zeit.getDate();
  const teile: Uint8Array[] = [];
  const verzeichnis: Uint8Array[] = [];
  let stelle = 0;
  for (const { pfad, daten } of eintraege) {
    const name = kodierer.encode(pfad);
    const pruefsumme = crc32(daten);
    const lokal = new Uint8Array(30 + name.length);
    const l = new DataView(lokal.buffer);
    l.setUint32(0, 0x04034b50, true);
    l.setUint16(4, 20, true); // Version 2.0 zum Entpacken
    l.setUint16(6, 0x0800, true); // Name in UTF-8
    l.setUint16(8, 0, true); // ungepackt
    l.setUint16(10, dosZeit, true);
    l.setUint16(12, dosDatum, true);
    l.setUint32(14, pruefsumme, true);
    l.setUint32(18, daten.length, true);
    l.setUint32(22, daten.length, true);
    l.setUint16(26, name.length, true);
    lokal.set(name, 30);

    const zentral = new Uint8Array(46 + name.length);
    const z = new DataView(zentral.buffer);
    z.setUint32(0, 0x02014b50, true);
    z.setUint16(4, 20, true);
    z.setUint16(6, 20, true);
    z.setUint16(8, 0x0800, true);
    z.setUint16(10, 0, true);
    z.setUint16(12, dosZeit, true);
    z.setUint16(14, dosDatum, true);
    z.setUint32(16, pruefsumme, true);
    z.setUint32(20, daten.length, true);
    z.setUint32(24, daten.length, true);
    z.setUint16(28, name.length, true);
    z.setUint32(42, stelle, true);
    zentral.set(name, 46);

    teile.push(lokal, daten);
    verzeichnis.push(zentral);
    stelle += lokal.length + daten.length;
  }
  const groesse = verzeichnis.reduce((summe, v) => summe + v.length, 0);
  const ende = new Uint8Array(22);
  const e = new DataView(ende.buffer);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, eintraege.length, true);
  e.setUint16(10, eintraege.length, true);
  e.setUint32(12, groesse, true);
  e.setUint32(16, stelle, true);

  const alle = [...teile, ...verzeichnis, ende];
  const zip = new Uint8Array(alle.reduce((summe, t) => summe + t.length, 0));
  let pos = 0;
  for (const t of alle) {
    zip.set(t, pos);
    pos += t.length;
  }
  return zip;
}
