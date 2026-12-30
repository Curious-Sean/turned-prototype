// Ticket 659: Die Unterschrift über die Angaben zu einer neuen Version (Ed25519). Ohne Electron und ohne Pakete, denn auch
// die Skripte zum Bauen und Unterschreiben nutzen es direkt mit Node.
import { createPublicKey, sign, verify, type KeyObject } from "node:crypto";
import oeffentliche from "./oeffentliche-schluessel.json" with { type: "json" };

export type System = "windows" | "mac-arm64" | "mac-x64" | "linux";
export const systemName = (system: "windows" | "mac" | "linux", prozessor: string): System => (system !== "mac" ? system : prozessor === "arm64" ? "mac-arm64" : "mac-x64");
/** Name der Datei mit den Angaben, je Installationsdatei eine. */
export const angabenDatei = (system: System) => `turned-${system}.json`;
/** So heissen die Angaben nach dem Bauen. Erst das Unterschreiben erzeugt die Datei, die zu GitHub gehört. */
export const unsignierteDatei = (system: System) => `turned-${system}.nicht-unterschrieben.json`;

export interface Angaben {
  system: System;
  version: string;
  datei: string;
  bytes: number;
  sha512: string;
}

const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const DATEI = /^Turned-[A-Za-z0-9.-]+\.(exe|zip|deb)$/;
/** Mehr nimmt Turned nie an, die grösste Installationsdatei hat rund 340 MB. */
const BYTES_MAX = 1024 ** 3;

/** Die Angaben für genau dieses System. Wirft, wenn etwas fehlt oder nicht passt. */
export function angabenLesen(wert: unknown, erwartet: System): Angaben {
  const { system, version, datei, bytes, sha512 } = (typeof wert === "object" && wert !== null ? wert : {}) as Record<string, unknown>;
  if (system !== erwartet || typeof version !== "string" || !VERSION.test(version) || typeof datei !== "string" || !DATEI.test(datei) || typeof bytes !== "number" || !Number.isInteger(bytes) || !(bytes > 0 && bytes <= BYTES_MAX) || typeof sha512 !== "string" || !/^[0-9a-f]{128}$/.test(sha512))
    throw new Error("Die Angaben zur neusten Version sind unlesbar.");
  return { system: erwartet, version, datei, bytes, sha512 };
}

/** Der unterschriebene Text. Die Reihenfolge ist fest: Eine Änderung macht jede ältere Unterschrift ungültig. */
const text = (a: Angaben) => Buffer.from(JSON.stringify(["Turned-Version-1", a.system, a.version, a.datei, a.bytes, a.sha512]));

export const unterschreiben = (a: Angaben, geheim: KeyObject): string => sign(null, text(a), geheim).toString("base64");

/** Die Angaben sind nicht vom Gründer unterschrieben oder danach verändert worden. */
export class UnterschriftFehler extends Error {}

/** Liest die Angaben für genau dieses System und prüft ihre Unterschrift. Wirft, wenn eines davon nicht stimmt. */
export function unterschriebeneLesen(wert: unknown, system: System, schluessel: readonly KeyObject[]): Angaben {
  const unterschrift = typeof wert === "object" && wert !== null && "unterschrift" in wert ? wert.unterschrift : null;
  if (typeof unterschrift !== "string") throw new UnterschriftFehler("Der neusten Version fehlt die Unterschrift.");
  const angaben = angabenLesen(wert, system);
  if (!schluessel.some((k) => verify(null, text(angaben), k, Buffer.from(unterschrift, "base64")))) throw new UnterschriftFehler("Die Unterschrift der neusten Version ist falsch.");
  return angaben;
}

/** Der Schlüssel, wie er in oeffentliche-schluessel.json steht: SPKI in Base64. */
export function oeffentlicherSchluessel(base64: string): KeyObject {
  const schluessel = createPublicKey({ key: Buffer.from(base64, "base64"), format: "der", type: "spki" });
  if (schluessel.asymmetricKeyType !== "ed25519") throw new Error("Der öffentliche Schlüssel ist kein Ed25519-Schlüssel.");
  return schluessel;
}

export interface Oeffentliche {
  haupt: string | null;
  reserve: string | null;
}
/** Die beiden Schlüssel des Gründers, fest im Code. Null, bis er sie mit desktop/schluessel-erzeugen.ts erzeugt hat. */
export const OEFFENTLICHE: Oeffentliche = oeffentliche;
/** Turned nimmt beide an. Ohne Schlüssel nimmt es keine neue Version an. */
export const SCHLUESSEL: readonly KeyObject[] = [OEFFENTLICHE.haupt, OEFFENTLICHE.reserve].filter((k) => k !== null).map(oeffentlicherSchluessel);

/**
 * Wirft ohne Hauptschlüssel und wenn beide gleich sind. Fehlt nur die Reserve, gibt die Funktion einen Hinweis für das
 * Terminal zurück (Ticket 672, entschieden am 29.12.2026 vom Gründer).
 */
export function schluesselVerlangen({ haupt, reserve }: Oeffentliche): string | null {
  if (haupt === null)
    throw new Error('Turned baut keine Installationsdatei: In desktop/fenster/oeffentliche-schluessel.json fehlt der öffentliche Teil des Hauptschlüssels. Der Gründer erzeugt ihn selbst, siehe docs/release.md, "Creating the signing keys".');
  oeffentlicherSchluessel(haupt);
  if (reserve === null) return "Achtung: Der Reserveschlüssel fehlt. Geht der Hauptschlüssel verloren, müssen alle die nächste Version von Hand installieren. Anleitung: docs/release.md";
  if (haupt === reserve) throw new Error("Turned baut keine Installationsdatei: Hauptschlüssel und Reserveschlüssel sind gleich.");
  oeffentlicherSchluessel(reserve);
  return null;
}
