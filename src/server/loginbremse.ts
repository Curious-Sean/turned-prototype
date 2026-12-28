import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";
import { z } from "zod";
import { KONTO_GESPERRT, type Auth } from "./auth";
import type { Fehler } from "../shared/schemas";

// Ticket 523: eigene Bremse gegen das Ausprobieren von Passwörtern. Die von Better Auth ist aus: Sie glaubt der Adresse
// aus `x-forwarded-for`, die jeder selbst schreiben kann, und gilt nicht bei `npm run dev`. Diese zählt die Adresse der
// Verbindung, hinter einem vertrauten Vermittler die Adresse, die er nennt (Ticket 541). Sie liegt im Arbeitsspeicher, denn
// turned läuft als ein Prozess.

/**
 * Wie viele Fehlversuche frei sind und wie lange eine Pause danach höchstens dauert. Jede Pause ist doppelt so lang wie die
 * vorige, ab einer Sekunde. Nichts sperrt ein Konto: Gegen einen Angreifer von einer Adresse wirkt `adresseUndName`, die
 * Person selbst meldet sich von ihrer Adresse aus weiter an. `name` bremst, wer von vielen Adressen aus probiert,
 * `adresse`, wer viele Konten probiert. Beide haben kurze Pausen, weil sie auch Unbeteiligte treffen können.
 */
const STUFEN = {
  adresseUndName: { frei: 5, laengstePauseMs: 60_000 },
  name: { frei: 30, laengstePauseMs: 5_000 },
  adresse: { frei: 30, laengstePauseMs: 5_000 },
};
/** So lange nach dem letzten Fehlversuch zählt er noch. */
const VERGESSEN_MS = 15 * 60_000;
/** Mehr Einträge hält die Bremse nicht, sonst füllt ein Angreifer mit erfundenen Namen den Speicher. */
const HOECHSTENS = 10_000;

interface Stand {
  fehler: number;
  zuletzt: number;
  gesperrtBis: number;
}

export interface Loginbremse {
  /**
   * Meldet einen Versuch an, bevor das Passwort geprüft wird. So zählen auch viele gleichzeitige Versuche. `warteMs` über 0:
   * Der Versuch wird nicht geprüft. Sonst nimmt `gelungen` ihn nach einem richtigen Passwort zurück.
   */
  versuch: (adresse: string, name: string) => { warteMs: number; gelungen: () => void };
}

export function loginbremseErstellen(jetzt: () => Date = () => new Date()): Loginbremse {
  const staende = new Map<string, Stand>();

  function lesen(schluessel: string, zeit: number): Stand {
    const stand = staende.get(schluessel);
    return stand && zeit - stand.zuletzt < VERGESSEN_MS ? stand : { fehler: 0, zuletzt: zeit, gesperrtBis: 0 };
  }

  function schreiben(schluessel: string, stand: Stand): void {
    // Neu einreihen: Vorne in der Map steht so immer der älteste Eintrag.
    staende.delete(schluessel);
    if (stand.fehler > 0) staende.set(schluessel, stand);
    for (const [alt, { zuletzt }] of staende) {
      if (staende.size <= HOECHSTENS && stand.zuletzt - zuletzt < VERGESSEN_MS) break;
      staende.delete(alt);
    }
  }

  return {
    versuch: (adresse, name) => {
      const zeit = jetzt().getTime();
      const zaehler = [
        { schluessel: JSON.stringify([adresse, name]), ...STUFEN.adresseUndName },
        { schluessel: JSON.stringify(["name", name, null]), ...STUFEN.name },
        { schluessel: JSON.stringify(["adresse", adresse, null]), ...STUFEN.adresse },
      ];
      const warteMs = Math.max(...zaehler.map((z) => lesen(z.schluessel, zeit).gesperrtBis - zeit));
      if (warteMs > 0) return { warteMs, gelungen: () => undefined };
      for (const { schluessel, frei, laengstePauseMs } of zaehler) {
        const fehler = lesen(schluessel, zeit).fehler + 1;
        const pause = fehler < frei ? 0 : Math.min(1000 * 2 ** (fehler - frei), laengstePauseMs);
        schreiben(schluessel, { fehler, zuletzt: zeit, gesperrtBis: zeit + pause });
      }
      return {
        warteMs: 0,
        gelungen: () => {
          for (const [i, { schluessel }] of zaehler.entries()) {
            const stand = lesen(schluessel, zeit);
            // Von dieser Adresse aus kennt jemand das Passwort: Seine Tippfehler davor sind vergessen. Bei den anderen beiden
            // fällt nur dieser Versuch weg, sonst löschte ein eigenes Konto die Zählung eines Angreifers.
            schreiben(schluessel, { ...stand, fehler: i === 0 ? 0 : Math.max(0, stand.fehler - 1), gesperrtBis: 0 });
          }
        },
      };
    },
  };
}

/** Die Adresse der Verbindung. In Tests ohne echten Server gibt es keine. */
function verbindungsadresse(c: Context): string {
  try {
    return getConnInfo(c).remote.address ?? "";
  } catch {
    return "";
  }
}

/** Node schreibt eine IPv4-Adresse als `::ffff:192.0.2.1`, wenn der Server auch IPv6 annimmt. */
const ohneVorsatz = (adresse: string) => adresse.replace(/^::ffff:(?=\d+\.)/i, "");

/**
 * Die Adresse der Person (Ticket 541). `x-forwarded-for` zählt nur in Verbindungen von `vermittler`, einem Namen oder einer
 * Adresse, und davon nur der letzte Eintrag: Den schreibt der Vermittler, alles davor kann erfunden sein. Der Name wird
 * bei jeder Anmeldung nachgeschlagen, denn ein Container bekommt beim Neustart vielleicht eine andere Adresse.
 */
async function personenadresse(c: Context, vermittler: string | undefined): Promise<string> {
  const verbindung = ohneVorsatz(verbindungsadresse(c));
  if (!vermittler) return verbindung;
  const adressen = await lookup(vermittler, { all: true }).catch(() => []);
  if (!adressen.some((a) => a.address === verbindung)) return verbindung;
  const genannt = c.req.header("x-forwarded-for")?.split(",").at(-1)?.trim() ?? "";
  return isIP(genannt) ? genannt : verbindung;
}

const anmeldungSchema = z.object({ username: z.string().max(200), password: z.string().max(1000) });

/**
 * Meldet über Better Auth an, gebremst. Better Auth bekommt nur die zwei Felder, die hier gelesen wurden. Reichte der Server
 * die Anfrage unverändert weiter, könnte sie für die Bremse einen anderen Namen nennen als für Better Auth, etwa als
 * Formular statt als JSON.
 */
export async function gebremstAnmelden(c: Context, auth: Auth, bremse: Loginbremse, vermittler?: string): Promise<Response> {
  const eingabe = anmeldungSchema.safeParse(await c.req.json().catch(() => null));
  if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
  const versuch = bremse.versuch(await personenadresse(c, vermittler), eingabe.data.username.toLowerCase());
  if (versuch.warteMs > 0) {
    c.header("retry-after", String(Math.ceil(versuch.warteMs / 1000)));
    return c.json<Fehler>({ code: "zu_viele_versuche" }, 429);
  }
  const headers = new Headers(c.req.raw.headers);
  headers.delete("content-length");
  headers.set("content-type", "application/json");
  const antwort = await auth.handler(new Request(c.req.url, { method: "POST", headers, body: JSON.stringify(eingabe.data) }));
  if (antwort.ok) versuch.gelungen();
  if (antwort.status === 403) {
    const grund = z.object({ code: z.literal(KONTO_GESPERRT) }).safeParse(await antwort.clone().json().catch(() => null));
    if (grund.success) return c.json<Fehler>({ code: grund.data.code }, 403);
  }
  return antwort;
}
