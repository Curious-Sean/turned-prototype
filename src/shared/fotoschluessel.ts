import { gcm } from "@noble/ciphers/aes.js";

// Ticket 508: Das Handy verschlüsselt jedes Foto, bevor es den Weg über Cloudflare oder das WLAN nimmt. Der Schlüssel
// steht nur im QR-Code. Das Paket statt der Web Crypto API, weil Browser diese über http im WLAN nicht freigeben.

const NONCE_BYTES = 12;

/** Vorn die einmalige Zufallszahl (Nonce), dahinter das Foto mit AES-256-GCM. */
export function fotoVerschluesseln(schluessel: Uint8Array, foto: Uint8Array): Uint8Array<ArrayBuffer> {
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
  const geheim = gcm(schluessel, nonce).encrypt(foto);
  const paket = new Uint8Array(NONCE_BYTES + geheim.length);
  paket.set(nonce);
  paket.set(geheim, NONCE_BYTES);
  return paket;
}

/** null: mit einem andern Schlüssel verschlüsselt, unterwegs verändert oder gar nicht verschlüsselt. */
export function fotoEntschluesseln(schluessel: Uint8Array, paket: Uint8Array): Uint8Array | null {
  try {
    return gcm(schluessel, paket.subarray(0, NONCE_BYTES)).decrypt(paket.subarray(NONCE_BYTES));
  } catch {
    return null;
  }
}
