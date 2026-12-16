import { crc32, inflateRawSync } from "node:zlib";

/**
 * Liest ein ZIP nach der Beschreibung von PKWARE (APPNOTE.TXT): Ende des Verzeichnisses, zentrales Verzeichnis, dann
 * jede Datei über ihren lokalen Kopf. Nur für Tests. Prüft die Prüfsumme jeder Datei und gibt Pfad und Inhalt zurück,
 * in der Reihenfolge des Verzeichnisses. Ohne ZIP64 und ohne Verschlüsselung, beides wirft.
 */
export function zipLesen(daten: Uint8Array): Map<string, Uint8Array> {
  const sicht = new DataView(daten.buffer, daten.byteOffset, daten.byteLength);
  let ende = -1;
  for (let i = daten.length - 22; i >= 0; i--) {
    if (sicht.getUint32(i, true) === 0x06054b50) {
      ende = i;
      break;
    }
  }
  if (ende < 0) throw new Error("Kein ZIP: Ende des Verzeichnisses fehlt");
  const anzahl = sicht.getUint16(ende + 10, true);
  let stelle = sicht.getUint32(ende + 16, true);
  const dateien = new Map<string, Uint8Array>();
  for (let n = 0; n < anzahl; n++) {
    if (sicht.getUint32(stelle, true) !== 0x02014b50) throw new Error("Zentrales Verzeichnis kaputt");
    const flags = sicht.getUint16(stelle + 8, true);
    const methode = sicht.getUint16(stelle + 10, true);
    const pruefsumme = sicht.getUint32(stelle + 16, true);
    const gepackt = sicht.getUint32(stelle + 20, true);
    const namenslaenge = sicht.getUint16(stelle + 28, true);
    const extra = sicht.getUint16(stelle + 30, true);
    const kommentar = sicht.getUint16(stelle + 32, true);
    const kopf = sicht.getUint32(stelle + 42, true);
    if (flags & 1) throw new Error("Verschlüsselt");
    const name = new TextDecoder("utf-8", { fatal: true }).decode(daten.subarray(stelle + 46, stelle + 46 + namenslaenge));
    if (sicht.getUint32(kopf, true) !== 0x04034b50) throw new Error(`Lokaler Kopf von ${name} kaputt`);
    const anfang = kopf + 30 + sicht.getUint16(kopf + 26, true) + sicht.getUint16(kopf + 28, true);
    const roh = daten.subarray(anfang, anfang + gepackt);
    const inhalt = methode === 0 ? roh : methode === 8 ? new Uint8Array(inflateRawSync(roh)) : null;
    if (!inhalt) throw new Error(`Methode ${String(methode)} unbekannt`);
    if (crc32(inhalt) !== pruefsumme) throw new Error(`Prüfsumme von ${name} falsch`);
    dateien.set(name, new Uint8Array(inhalt));
    stelle += 46 + namenslaenge + extra + kommentar;
  }
  return dateien;
}
