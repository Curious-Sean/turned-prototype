import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

// Authentifizierte Verschlüsselung für API-Schlüssel in der Datenbank: AES-256-GCM aus node:crypto, der Schlüssel dazu
// mit HKDF-SHA256 aus einem Geheimnis in `.env` abgeleitet. Genutzt für die eigenen Schlüssel der Personen (Ticket 51)
// und die Schlüssel von turned auf der Seite "Modelle" (Ticket 70). Jeder Zweck leitet einen eigenen Schlüssel ab.

const VERSION = "v1";

/**
 * Nimmt einen API-Schlüssel aus der Fehlermeldung eines Dienstes: Manche wiederholen ihn dort (Ticket 261). Vor jedem
 * Kürzen aufrufen, sonst bleibt ein angeschnittener Schlüssel stehen.
 */
export function schluesselSchwaerzen(text: string, schluessel: string): string {
  return schluessel === "" ? text : text.replaceAll(schluessel, "…");
}

/** Der gespeicherte Text lässt sich mit diesem Schlüssel nicht entschlüsseln, oder er hat ein unbekanntes Format. */
export class Unlesbar extends Error {}

/** 32 Byte für AES-256, abgeleitet aus `geheimnis` für `zweck`. So darf das Geheimnis beliebiger Text sein. */
export function schluesselAbleiten(geheimnis: string, zweck: string): Buffer {
  return Buffer.from(hkdfSync("sha256", geheimnis, "", zweck, 32));
}

/**
 * AES-256-GCM mit zufälligem IV. `bindung` ist zusätzliche Authentifizierung, etwa die Person oder der Anbieter: Ein
 * Schlüsseltext, den jemand in eine andere Zeile kopiert, lässt sich dort nicht entschlüsseln.
 */
export function verschluesseln(schluessel: Buffer, bindung: string, klartext: string): string {
  const iv = randomBytes(12);
  const chiffre = createCipheriv("aes-256-gcm", schluessel, iv);
  chiffre.setAAD(Buffer.from(bindung));
  const daten = Buffer.concat([chiffre.update(klartext, "utf8"), chiffre.final()]);
  return `${VERSION}.${Buffer.concat([iv, chiffre.getAuthTag(), daten]).toString("base64")}`;
}

/** Gegenstück zu `verschluesseln`. Wirft `Unlesbar`, wenn Schlüssel, Bindung oder Format nicht passen. */
export function entschluesseln(schluessel: Buffer, bindung: string, gespeichert: string): string {
  const [version, inhalt] = gespeichert.split(".");
  if (version !== VERSION || !inhalt) throw new Unlesbar("Gespeicherter Schlüssel in unbekanntem Format");
  const roh = Buffer.from(inhalt, "base64");
  const dechiffre = createDecipheriv("aes-256-gcm", schluessel, roh.subarray(0, 12));
  dechiffre.setAAD(Buffer.from(bindung));
  dechiffre.setAuthTag(roh.subarray(12, 28));
  try {
    return Buffer.concat([dechiffre.update(roh.subarray(28)), dechiffre.final()]).toString("utf8");
  } catch {
    throw new Unlesbar("Der gespeicherte Schlüssel lässt sich mit diesem Geheimnis nicht entschlüsseln");
  }
}
