import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { username } from "better-auth/plugins";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { poolOeffnen } from "./db/pool";
import * as schema from "./db/schema";

export interface AuthEinstellungen {
  secret: string;
  baseURL: string;
  /** Weitere Adressen, von denen der Browser Anfragen schicken darf, etwa der Vite-Server. */
  vertrauteUrspruenge: string[];
}

/** Code in der Antwort von Better Auth, wenn sich eine gesperrte Person anmeldet (Ticket 540). */
export const KONTO_GESPERRT = "konto_gesperrt";

function betterAuthBauen(pool: pg.Pool, einstellungen: AuthEinstellungen) {
  return betterAuth({
    secret: einstellungen.secret,
    baseURL: einstellungen.baseURL,
    basePath: "/api/auth",
    trustedOrigins: einstellungen.vertrauteUrspruenge,
    database: drizzleAdapter(drizzle(pool, { schema }), {
      provider: "pg",
      schema: {
        person: schema.person,
        sitzung: schema.sitzung,
        zugang: schema.zugang,
        verifikation: schema.verifikation,
      },
    }),
    user: {
      modelName: "person",
      // Nur damit `kostenlimitSetzen` und `administratorMachen` die Spalten über Better Auth schreiben können.
      // `input: false`: Kein Weg von Better Auth nimmt sie aus einer Anfrage an.
      additionalFields: {
        kostenlimitDollar: { type: "number", required: false, input: false },
        administrator: { type: "boolean", required: false, input: false, defaultValue: false },
        // Ticket 525: So steht in jeder Sitzung, ob noch das Startpasswort gilt.
        mussPasswortWechseln: { type: "boolean", required: false, input: false },
        // Ticket 540: Die Verwaltung schreibt beide. `gesperrt` steht so in jeder Sitzung.
        gesperrt: { type: "boolean", required: false, input: false, defaultValue: false },
        passwortZurueckgesetztAm: { type: "date", required: false, input: false },
      },
    },
    session: { modelName: "sitzung", fields: { userId: "personId" } },
    account: { modelName: "zugang", fields: { userId: "personId" } },
    verification: { modelName: "verifikation" },
    // Ticket 540: Ein gesperrtes Konto bekommt keine neue Sitzung. Better Auth prüft vorher das Passwort, so erfährt nur
    // davon, wer es kennt.
    databaseHooks: {
      session: {
        create: {
          before: async (sitzung, ctx) => {
            const p = await ctx?.context.adapter.findOne<{ gesperrt: boolean }>({ model: "user", where: [{ field: "id", value: sitzung.userId }] });
            if (p?.gesperrt) throw new APIError("FORBIDDEN", { code: KONTO_GESPERRT, message: "Konto gesperrt" });
          },
        },
      },
    },
    emailAndPassword: { enabled: true, disableSignUp: true },
    plugins: [username({ displayUsername: false })],
    // Die Bremse steht in loginbremse.ts (Ticket 523).
    rateLimit: { enabled: false },
    telemetry: { enabled: false },
  });
}

export type Auth = ReturnType<typeof betterAuthBauen>;

export interface Anmeldung {
  auth: Auth;
  schliessen: () => Promise<void>;
}

/**
 * Better Auth, beschränkt auf die Anmeldung mit Benutzername und Passwort.
 * Keine Registrierung, kein Login über fremde Anbieter. IP-Adresse und Browser speichert Better Auth in
 * seiner Voreinstellung, wie bei LLMTutor. Die Login-Bremse ist eine eigene (loginbremse.ts).
 * `authUrl` meldet sich als turned_auth an. Den Verbindungs-Pool dazu sieht nur Better Auth.
 */
export function authErstellen(authUrl: string, einstellungen: AuthEinstellungen): Anmeldung {
  const { pool, schliessen } = poolOeffnen(authUrl);
  return { auth: betterAuthBauen(pool, einstellungen), schliessen };
}
