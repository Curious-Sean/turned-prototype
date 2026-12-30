import { createHmac } from "node:crypto";
import pg from "pg";

/**
 * Die beiden Datenbank-Rollen, mit denen der Server arbeitet. Die Migrationen legen sie an.
 * `auth`: legt die Person an, öffnet und löscht sie (konto.ts), sieht nur die Tabelle `person`.
 * `app`: alle übrigen Abfragen, unter Row-Level Security pro Person.
 * Keine der beiden ist Superuser oder hat BYPASSRLS. Der Superuser spielt nur Migrationen ein
 * und schaltet die Rollen frei.
 */
export const ROLLE = { app: "turned_app", auth: "turned_auth" } as const;
export type Rolle = (typeof ROLLE)[keyof typeof ROLLE];

/** Verbindungsadressen, unter denen sich der Server als die beiden Rollen anmeldet. */
export interface Verbindungen {
  app: string;
  auth: string;
}

/**
 * Passwort einer Rolle, abgeleitet aus dem Geheimnis des Servers (HMAC-SHA256).
 * So braucht es keine weitere Einstellung, und jeder Prozess mit demselben Geheimnis
 * (Server, Skripte) kommt auf dasselbe Passwort.
 */
function rollenPasswort(geheimnis: string, rolle: Rolle): string {
  return createHmac("sha256", geheimnis).update(`datenbank-rolle:${rolle}`).digest("hex");
}

function alsRolle(adminUrl: string, rolle: Rolle, geheimnis: string): string {
  const url = new URL(adminUrl);
  url.username = rolle;
  url.password = rollenPasswort(geheimnis, rolle);
  return url.toString();
}

/** Adressen der beiden Rollen zur Datenbank in `adminUrl`. Fragt die Datenbank nicht. */
export function verbindungenAbleiten(adminUrl: string, geheimnis: string): Verbindungen {
  return { app: alsRolle(adminUrl, ROLLE.app, geheimnis), auth: alsRolle(adminUrl, ROLLE.auth, geheimnis) };
}

/**
 * Erlaubt beiden Rollen das Anmelden mit ihrem Passwort. Läuft als Superuser nach den Migrationen.
 * Die Rollen gelten für den ganzen Postgres-Server, nicht nur für eine Datenbank.
 */
export async function rollenFreischalten(adminUrl: string, geheimnis: string): Promise<Verbindungen> {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    for (const rolle of Object.values(ROLLE)) {
      // ALTER ROLE nimmt keine Parameter. Rolle ist eine Konstante, das Passwort besteht nur aus Hex-Zeichen.
      await client.query(`ALTER ROLE ${rolle} WITH LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '${rollenPasswort(geheimnis, rolle)}'`);
    }
  } finally {
    await client.end();
  }
  return verbindungenAbleiten(adminUrl, geheimnis);
}
