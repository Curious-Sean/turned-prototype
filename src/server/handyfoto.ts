import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { eq } from "drizzle-orm";
import { alsPerson, type Datenbank } from "./db/client";
import { session } from "./db/schema";
import { eingabeLesen, idPflicht, type Angemeldet } from "./http";
import { fotoEntschluesseln } from "../shared/fotoschluessel";
import type { Wlanweg } from "./wlan-weg";
import { HANDYFOTOS_JE_CODE, handyfotoAbholenSchema, type Fehler, type Handyfoto, type Handykanal } from "../shared/schemas";

// Ticket 505, entschieden am 25.12.2026 vom Gründer: ein Foto vom Handy per QR-Code ins Eingabefeld am Computer. Der
// Computer öffnet einen Kanal und zeigt dessen Token im QR-Code. Das Handy lädt damit ohne Anmeldung hoch, der Computer
// holt ab. Kanäle und Fotos liegen nur im Arbeitsspeicher dieses Prozesses, nie in der Datenbank oder auf der Platte:
// Ein Neustart verwirft sie, und die Person öffnet einen neuen QR-Code.

/**
 * Ticket 702: So lange gilt ein QR-Code weiter, wenn der Computer nicht mehr nach Fotos fragt, etwa im Schlafzustand. Sonst
 * gilt er, bis die Session pausiert oder die Person sie verlässt, entschieden am 30.12.2026 vom Gründer.
 */
export const GILT_MINUTEN = 10;
/** Auch abgelehnte Fotos zählen als Versuch. Startwert ohne Evidenz. */
export const HOECHSTENS_VERSUCHE = 70;
/** Die Handyseite verkleinert vor dem Hochladen auf 1568 Pixel, solche Fotos bleiben unter 2 MB. */
export const GROESSTES_FOTO_BYTES = 5 * 1024 * 1024;
/** Zwei Tabs stören sich so nicht, und eine Person belegt nur begrenzt Speicher. Der älteste Kanal weicht. */
const KANAELE_JE_PERSON = 3;

interface Kanal {
  id: string;
  personId: string;
  tokenHash: string;
  /** Ticket 508: Damit verschlüsselt das Handy. Er steht im QR-Code und geht nie über das Netz des Handys. */
  schluessel: Buffer;
  laeuftAb: number;
  uhr?: NodeJS.Timeout;
  versuche: number;
  angenommen: number;
  wartend: Handyfoto[];
  /** Ticket 761: schliesst den Port im WLAN, den nur dieser QR-Code braucht. Fehlt beim Weg über Cloudflare. */
  portSchliessen?: () => void;
}

export type Handyfotos = ReturnType<typeof handyfotosErstellen>;

const hashen = (token: string) => createHash("sha256").update(token).digest("hex");

/** Wie das Handy den Server erreicht. `adresse` null: nicht eingestellt. */
export interface Handyadresse {
  adresse: string | null;
  ueberCloudflare: boolean;
}
/** null: Der Tunnel kam nicht zustande. "verbindet": Er entsteht noch, der Dialog fragt gleich noch einmal. */
export type Handyweg = () => Promise<Handyadresse | "verbindet" | null>;

/** Die offenen Kanäle. Das Token steht nur in der Antwort von `oeffnen`, der Speicher kennt nur seinen Hash. */
export function handyfotosErstellen(jetzt: () => Date = () => new Date()) {
  const kanaele = new Map<string, Kanal>();

  function entfernen(kanal: Kanal) {
    clearTimeout(kanal.uhr);
    if (kanaele.delete(kanal.id)) kanal.portSchliessen?.();
  }
  function abgelaufeneEntfernen() {
    for (const k of kanaele.values()) if (k.laeuftAb <= jetzt().getTime()) entfernen(k);
  }
  function eigener(personId: string, id: string): Kanal | null {
    abgelaufeneEntfernen();
    const kanal = kanaele.get(id);
    return kanal?.personId === personId ? kanal : null;
  }

  function fristSetzen(kanal: Kanal) {
    const dauer = GILT_MINUTEN * 60_000;
    kanal.laeuftAb = jetzt().getTime() + dauer;
    // Löscht Fotos auch dann bei Ablauf, wenn niemand mehr anfragt.
    clearTimeout(kanal.uhr);
    kanal.uhr = setTimeout(() => { entfernen(kanal); }, dauer).unref();
  }

  return {
    oeffnen(personId: string, portSchliessen?: () => void): { id: string; token: string; schluessel: string } {
      abgelaufeneEntfernen();
      const eigene = [...kanaele.values()].filter((k) => k.personId === personId);
      const id = randomUUID();
      const token = randomBytes(32).toString("base64url");
      const schluessel = randomBytes(32);
      const kanal: Kanal = { id, personId, tokenHash: hashen(token), schluessel, laeuftAb: 0, versuche: 0, angenommen: 0, wartend: [], ...(portSchliessen ? { portSchliessen } : {}) };
      for (const k of eigene.slice(0, Math.max(0, eigene.length - KANAELE_JE_PERSON + 1))) entfernen(k);
      kanaele.set(id, kanal);
      fristSetzen(kanal);
      return { id, token, schluessel: schluessel.toString("base64url") };
    },
    /** Der Kanal zu einem Token, solange es gilt. */
    zuToken(token: string): Kanal | null {
      abgelaufeneEntfernen();
      const hash = hashen(token);
      return [...kanaele.values()].find((k) => k.tokenHash === hash) ?? null;
    },
    /** Die wartenden Fotos ohne die `erhalten`, die der Computer schon hat und die damit gelöscht sind. */
    abholen(personId: string, id: string, erhalten: string[]): Handyfoto[] | null {
      const kanal = eigener(personId, id);
      if (!kanal) return null;
      fristSetzen(kanal);
      kanal.wartend = kanal.wartend.filter((f) => !erhalten.includes(f.id));
      return kanal.wartend;
    },
    schliessen(personId: string, id: string) {
      const kanal = eigener(personId, id);
      if (kanal) entfernen(kanal);
    },
    /** Ticket 694: Der Tunnel ist weg. QR-Codes im WLAN gelten weiter. */
    tunnelVerwerfen() {
      for (const k of kanaele.values()) if (!k.portSchliessen) entfernen(k);
    },
    /** Beim Abmelden und beim Löschen des Kontos. */
    alleSchliessen(personId: string) {
      for (const k of kanaele.values()) if (k.personId === personId) entfernen(k);
    },
  };
}

/**
 * Das JPEG ohne die Abschnitte APP1 bis APP15 und Kommentare, also ohne EXIF mit Aufnahmeort und Gerät, und ohne alles
 * nach dem Bildende. null: kein lesbares JPEG. Die Handyseite zeichnet das Foto schon neu und schickt keine solchen
 * Angaben. Hier entfernt der Server sie auch dann, wenn jemand ohne die Seite hochlädt.
 */
export function jpegOhneAngaben(daten: Uint8Array): Uint8Array<ArrayBuffer> | null {
  if (daten[0] !== 0xff || daten[1] !== 0xd8) return null;
  const teile: Uint8Array[] = [daten.subarray(0, 2)];
  let stelle = 2;
  let bilddaten = false;
  while (stelle + 1 < daten.length) {
    if (daten[stelle] !== 0xff) return null;
    const marke = daten[stelle + 1] ?? 0;
    if (marke === 0xff) {
      stelle += 1;
      continue;
    }
    if (marke === 0xd9) {
      teile.push(daten.subarray(stelle, stelle + 2));
      return bilddaten ? new Uint8Array(Buffer.concat(teile)) : null;
    }
    const laenge = ((daten[stelle + 2] ?? 0) << 8) | (daten[stelle + 3] ?? 0);
    let ende = stelle + 2 + laenge;
    if (laenge < 2 || ende > daten.length) return null;
    if (marke === 0xda) {
      bilddaten = true;
      // Nach dem Kopf folgen die Bilddaten bis zur nächsten Marke. FF 00 und FF D0 bis D7 gehören zu den Bilddaten.
      while (ende + 1 < daten.length) {
        const naechstes = daten[ende + 1] ?? 0;
        if (daten[ende] === 0xff && naechstes !== 0 && !(naechstes >= 0xd0 && naechstes <= 0xd7)) break;
        ende += 1;
      }
    }
    const angabe = (marke >= 0xe1 && marke <= 0xef) || marke === 0xfe;
    if (!angabe) teile.push(daten.subarray(stelle, ende));
    stelle = ende;
  }
  return null;
}

/** Die Wege des Computers, hinter der Anmeldung. */
export function handykanalRouten({ db, fotos, weg, wlan }: { db: Datenbank; fotos: Handyfotos; weg: Handyweg; wlan: Wlanweg }) {
  const routen = new Hono<Angemeldet>();

  const sessionFehlt = async (personId: string, sessionId: string) =>
    (await alsPerson(db, personId, (tx) => tx.select({ id: session.id }).from(session).where(eq(session.id, sessionId)))).length === 0;

  routen.post("/sessions/:id/handykanal", async (c) => {
    const { personId } = c.var;
    if (await sessionFehlt(personId, idPflicht(c))) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const erreichbar = await weg();
    if (erreichbar === null) return c.json<Fehler>({ code: "tunnel_nicht_bereit" }, 503);
    if (erreichbar === "verbindet") return c.json<Fehler>({ code: "tunnel_verbindet" }, 503);
    const kanal = fotos.oeffnen(personId);
    c.header("cache-control", "no-store");
    return c.json<Handykanal>({ ...kanal, ...erreichbar }, 201);
  });

  // Ticket 761: der Weg über das WLAN, bis Cloudflare bereit ist.
  routen.post("/sessions/:id/handykanal/wlan", async (c) => {
    const { personId } = c.var;
    if (await sessionFehlt(personId, idPflicht(c))) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const port = await wlan();
    if (!port) return c.json<Fehler>({ code: "wlan_fehlt" }, 503);
    c.header("cache-control", "no-store");
    return c.json<Handykanal>({ ...fotos.oeffnen(personId, port.schliessen), adresse: port.adresse, ueberCloudflare: false }, 201);
  });

  routen.post("/handykanal/:id/abholen", async (c) => {
    const id = idPflicht(c);
    const { erhalten } = await eingabeLesen(c, handyfotoAbholenSchema);
    const wartend = fotos.abholen(c.var.personId, id, erhalten);
    if (!wartend) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    c.header("cache-control", "no-store");
    return c.json<Handyfoto[]>(wartend);
  });

  routen.delete("/handykanal/:id", (c) => {
    fotos.schliessen(c.var.personId, idPflicht(c));
    return c.body(null, 204);
  });

  return routen;
}

/** Der Weg des Handys. Er steht ausserhalb der Anmeldung und verlangt das Token im Kopf `Authorization`. */
const HANDYFOTO_WEG = "/api/handyfoto";

export function handyfotoRouten(fotos: Handyfotos) {
  const abgelaufen = (c: Context) => c.json<Fehler>({ code: "nicht_gefunden" }, 404);
  const kanalAus = (c: Context) => fotos.zuToken(/^Bearer (\S+)$/.exec(c.req.header("authorization") ?? "")?.[1] ?? "");

  return new Hono().post(
    HANDYFOTO_WEG,
    // Prüft das Token, bevor der Server das Foto liest.
    async (c, next) => {
      const kanal = kanalAus(c);
      if (!kanal) return abgelaufen(c);
      kanal.versuche += 1;
      if (kanal.versuche > HOECHSTENS_VERSUCHE || kanal.angenommen >= HANDYFOTOS_JE_CODE) return c.json<Fehler>({ code: "zu_viele_fotos" }, 429);
      return next();
    },
    bodyLimit({ maxSize: GROESSTES_FOTO_BYTES, onError: (c) => c.json<Fehler>({ code: "datei_zu_gross" }, 413) }),
    async (c) => {
      const paket = new Uint8Array(await c.req.arrayBuffer());
      // Während des Hochladens kann der QR-Code ablaufen oder ein anderes Foto den letzten Platz nehmen.
      const kanal = kanalAus(c);
      if (!kanal) return abgelaufen(c);
      const foto = fotoEntschluesseln(kanal.schluessel, paket);
      const jpeg = foto && jpegOhneAngaben(foto);
      if (!jpeg) return c.json<Fehler>({ code: "format_unbekannt" }, 400);
      if (kanal.angenommen >= HANDYFOTOS_JE_CODE) return c.json<Fehler>({ code: "zu_viele_fotos" }, 429);
      kanal.angenommen += 1;
      kanal.wartend.push({ id: randomUUID(), jpeg: Buffer.from(jpeg).toString("base64") });
      return c.body(null, 204);
    },
  );
}
