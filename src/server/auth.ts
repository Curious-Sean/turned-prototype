import { betterAuth } from "better-auth";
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
      },
    },
    session: { modelName: "sitzung", fields: { userId: "personId" } },
    account: { modelName: "zugang", fields: { userId: "personId" } },
    verification: { modelName: "verifikation" },
    emailAndPassword: { enabled: true, disableSignUp: true },
    plugins: [username({ displayUsername: false })],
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
 * Keine Registrierung, kein Login über fremde Anbieter. IP-Adresse, Browser und Login-Bremse bleiben
 * in der Voreinstellung von Better Auth, wie bei LLMTutor.
 * `authUrl` meldet sich als turned_auth an. Den Verbindungs-Pool dazu sieht nur Better Auth.
 */
export function authErstellen(authUrl: string, einstellungen: AuthEinstellungen): Anmeldung {
  const { pool, schliessen } = poolOeffnen(authUrl);
  return { auth: betterAuthBauen(pool, einstellungen), schliessen };
}
