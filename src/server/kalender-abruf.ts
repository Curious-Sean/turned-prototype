import { lookup as dnsLookup, type LookupAddress, type LookupAllOptions, type LookupOptions } from "node:dns";
import { get as httpsGet } from "node:https";
import { BlockList, isIP } from "node:net";

/**
 * Ticket 393: Adressbereiche, die der Server für einen iCal-Link oder eine Seite aus dem Web nie erreicht (Schutz vor SSRF): eigenes Netz,
 * Loopback, Link-Local samt Metadaten-Dienst der Cloud (169.254.169.254), Carrier-Grade NAT, Doku- und Testnetze,
 * Multicast und Reserviertes. Bei IPv6 dazu die Formen, die eine IPv4-Adresse einbetten (mapped, NAT64, 6to4, Teredo):
 * Über sie liesse sich eine interne IPv4-Adresse erreichen. Quelle der Bereiche: IANA Special-Purpose Address Registry.
 */
const INTERN_V4 = new BlockList();
for (const [netz, laenge] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  INTERN_V4.addSubnet(netz, laenge, "ipv4");
}
// Eigene Liste: Eine BlockList prüft IPv4-Adressen auch gegen ::ffff:0:0/96.
const INTERN_V6 = new BlockList();
for (const [netz, laenge] of [
  ["::ffff:0:0", 96],
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
] as const) {
  INTERN_V6.addSubnet(netz, laenge, "ipv6");
}
/** Bei IPv6 gilt nur Global Unicast (2000::/3) als öffentlich, abzüglich der Bereiche oben. */
const GLOBAL_UNICAST = new BlockList();
GLOBAL_UNICAST.addSubnet("2000::", 3, "ipv6");

/** Ob `ip` eine öffentliche IP-Adresse ist, die der Server abrufen darf. */
export function adresseOeffentlich(ip: string): boolean {
  const art = isIP(ip);
  if (art === 4) return !INTERN_V4.check(ip, "ipv4");
  if (art === 6) return GLOBAL_UNICAST.check(ip, "ipv6") && !INTERN_V6.check(ip, "ipv6");
  return false;
}

/** Warum ein iCal-Link nicht gelesen wurde. Die Meldung des Fehlers nennt nur den Grund, nie den Link. */
export type AbrufGrund = "ungueltig" | "intern" | "nicht_erreichbar" | "zu_gross" | "zeitlimit";

export class KalenderAbrufFehler extends Error {
  override name = "KalenderAbrufFehler";
  /** `weg`: Der Server kennt die Seite nicht (404, 410) oder es gibt ihn nicht. */
  constructor(
    readonly grund: AbrufGrund,
    readonly weg = false,
  ) {
    super(`iCal-Link nicht gelesen: ${grund}`);
  }
}

export interface AbrufOptionen {
  /** DNS-Auflösung wie `dns.lookup` mit `all: true`. Tests lösen damit eigene Namen auf. */
  lookup?: (name: string, optionen: LookupAllOptions, fertig: (fehler: NodeJS.ErrnoException | null, adressen: LookupAddress[]) => void) => void;
  /** Zusätzlich vertrautes Zertifikat, nur für Tests. */
  ca?: string;
  /** Welche IP-Adressen erreichbar sind. Ohne Angabe nur öffentliche, siehe `adresseOeffentlich`. */
  erlaubt?: (ip: string) => boolean;
  zeitlimitMs?: number;
  hoechstBytes?: number;
}

/** Ticket 708: womit sich der Server ausweist und welche Formate er möchte. */
interface Kopf {
  accept: string;
  "user-agent": string;
}
const KALENDER_KOPF: Kopf = { accept: "text/calendar, */*;q=0.5", "user-agent": "Turned-Kalender" };

/** Was hinter einer Adresse liegt. `typ`: die Kopfzeile Content-Type, leer ohne Angabe. */
export interface Abruf {
  daten: Buffer;
  typ: string;
}

/** Zeitlimit für den ganzen Abruf samt Weiterleitungen. */
const ZEITLIMIT_MS = 10_000;
/** Grössenlimit der Antwort. Ein Stundenplan über ein Jahr hat wenige hundert Kilobyte. */
const HOECHST_BYTES = 5 * 1024 * 1024;
const HOECHST_WEITERLEITUNGEN = 3;

/**
 * Der Link als https-Adresse, oder null. Erlaubt sind https und webcal; webcal ist dieselbe Adresse über https, so geben
 * Apple und Outlook den Link oft aus. Ein Link mit Benutzername oder Passwort ist ungültig.
 */
export function linkLesen(text: string): URL | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  if (url.protocol === "webcal:") url = new URL(`https:${url.href.slice("webcal:".length)}`);
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "" || url.hostname === "") return null;
  return url;
}

/** Ticket 393: liest einen iCal-Link als Text. Jeder Fehler wird zu `KalenderAbrufFehler` ohne Link, denn der Link ist ein Geheimnis der Person. */
export async function kalenderAbrufen(link: string, o: AbrufOptionen = {}): Promise<string> {
  return (await oeffentlichAbrufen(link, KALENDER_KOPF, o)).daten.toString("utf8");
}

/**
 * Liest eine Adresse, nur von öffentlichen Servern (Schutz vor SSRF). Geprüft wird die Adresse,
 * mit der sich der Server tatsächlich verbindet: Die Prüfung sitzt in der DNS-Auflösung der Verbindung, so hilft kein
 * Name, der beim zweiten Auflösen auf eine andere Adresse zeigt (DNS-Rebinding). Eine IP-Adresse im Link löst Node nicht
 * auf, sie wird vorher geprüft. Jede Weiterleitung geht durch dieselbe Prüfung. Zeitlimit und Grössenlimit gelten für den
 * ganzen Abruf. Wirft `KalenderAbrufFehler`.
 */
export async function oeffentlichAbrufen(link: string, kopf: Kopf, o: AbrufOptionen = {}): Promise<Abruf> {
  const erlaubt = o.erlaubt ?? adresseOeffentlich;
  const ende = Date.now() + (o.zeitlimitMs ?? ZEITLIMIT_MS);
  let url = linkLesen(link);
  for (let schritt = 0; schritt <= HOECHST_WEITERLEITUNGEN; schritt++) {
    if (!url) throw new KalenderAbrufFehler("ungueltig");
    const antwort = await einmalAbrufen(url, { ...o, kopf, erlaubt, ende, hoechstBytes: o.hoechstBytes ?? HOECHST_BYTES });
    if (antwort.art === "inhalt") return antwort;
    url = URL.canParse(antwort.ziel, url) ? linkLesen(new URL(antwort.ziel, url).href) : null;
  }
  throw new KalenderAbrufFehler("nicht_erreichbar");
}

type Antwort = ({ art: "inhalt" } & Abruf) | { art: "weiter"; ziel: string };

function einmalAbrufen(
  url: URL,
  o: AbrufOptionen & { kopf: Kopf; erlaubt: (ip: string) => boolean; ende: number; hoechstBytes: number },
): Promise<Antwort> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) !== 0 && !o.erlaubt(host)) return Promise.reject(new KalenderAbrufFehler("intern"));
  const aufloesen = o.lookup ?? dnsLookup;
  let intern = false;
  return new Promise<Antwort>((fertig, abbruch) => {
    let erledigt = false;
    const beenden = (ergebnis: Antwort | KalenderAbrufFehler) => {
      if (erledigt) return;
      erledigt = true;
      clearTimeout(uhr);
      anfrage.destroy();
      if (ergebnis instanceof KalenderAbrufFehler) abbruch(ergebnis);
      else fertig(ergebnis);
    };
    const uhr = setTimeout(() => {
      beenden(new KalenderAbrufFehler("zeitlimit"));
    }, Math.max(0, o.ende - Date.now()));
    const anfrage = httpsGet(
      url,
      {
        ...(o.ca === undefined ? {} : { ca: o.ca }),
        // Jede Anfrage auf einer neuen Verbindung: Eine wiederverwendete überspränge die Prüfung in `lookup`.
        agent: false,
        headers: { ...o.kopf },
        // Die Verbindung geht nur an Adressen, die diese Auflösung durchlässt.
        lookup: (name: string, optionen: LookupOptions, zurueck: (f: NodeJS.ErrnoException | null, a: string | LookupAddress[], fam?: number) => void) => {
          aufloesen(name, { ...optionen, all: true }, (fehler, adressen) => {
            if (fehler) {
              zurueck(fehler, []);
              return;
            }
            if (adressen.length === 0 || adressen.some((a) => !o.erlaubt(a.address))) {
              intern = true;
              zurueck(Object.assign(new Error("Adresse nicht öffentlich"), { code: "EINTERN" }), []);
              return;
            }
            if (optionen.all) zurueck(null, adressen);
            else zurueck(null, adressen[0]?.address ?? "", adressen[0]?.family);
          });
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if ([301, 302, 303, 307, 308].includes(status)) {
          const ziel = res.headers.location;
          beenden(ziel ? { art: "weiter", ziel } : new KalenderAbrufFehler("nicht_erreichbar"));
          return;
        }
        if (status !== 200) {
          beenden(new KalenderAbrufFehler("nicht_erreichbar", status === 404 || status === 410));
          return;
        }
        if (Number(res.headers["content-length"] ?? 0) > o.hoechstBytes) {
          beenden(new KalenderAbrufFehler("zu_gross"));
          return;
        }
        const teile: Buffer[] = [];
        let laenge = 0;
        res.on("data", (teil: Buffer) => {
          laenge += teil.length;
          if (laenge > o.hoechstBytes) beenden(new KalenderAbrufFehler("zu_gross"));
          else teile.push(teil);
        });
        res.on("end", () => {
          beenden({ art: "inhalt", daten: Buffer.concat(teile), typ: res.headers["content-type"] ?? "" });
        });
        res.on("error", () => {
          beenden(new KalenderAbrufFehler("nicht_erreichbar"));
        });
      },
    );
    anfrage.on("error", (fehler: NodeJS.ErrnoException) => {
      beenden(new KalenderAbrufFehler(intern ? "intern" : "nicht_erreichbar", fehler.code === "ENOTFOUND"));
    });
  });
}
