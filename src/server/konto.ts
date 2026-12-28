import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import { benutzernameSchema, passwortSchema, type TurnedZuruecksetzen } from "../shared/schemas";
import { alsPerson, type Datenbank } from "./db/client";
import type { Ablage } from "./dokumente/ablage";
import { dateienLoeschen } from "./dokumente/dateisperre";
import type { Warteschlange } from "./dokumente/warteschlange";
import type { Auth } from "./auth";

/**
 * Better Auth verlangt eine eindeutige E-Mail-Adresse und einen Namen.
 * turned setzt beide aus dem Benutzernamen. Die Domain `.invalid` ist nach RFC 2606
 * reserviert und kann nie Post erhalten.
 */
export function ersatzEmail(benutzername: string): string {
  return `${benutzername}@benutzername.turned.invalid`;
}

/** Ein zufälliges Startpasswort mit 16 Zeichen. Es gilt nur bis zum nächsten Login (Ticket 525). */
export function startpasswortErzeugen(): string {
  return randomBytes(12).toString("base64url");
}

/**
 * Legt ein Konto an, für das Skript `konto:anlegen` und die Verwaltung (Ticket 540). Mit `administrator` hat das Konto die Rolle
 * Administrator (ADR 0007, Ticket 50).
 */
export async function kontoAnlegen(
  auth: Auth,
  eingabe: { benutzername: string; startpasswort: string; administrator?: boolean },
): Promise<{ personId: string }> {
  // Wie das Username-Plugin: Benutzernamen gelten ohne Rücksicht auf Gross- und Kleinschreibung.
  const benutzername = benutzernameSchema.parse(eingabe.benutzername.trim().toLowerCase());
  const startpasswort = passwortSchema.parse(eingabe.startpasswort);
  const ctx = await auth.$context;
  const person = await ctx.internalAdapter.createUser(
    {
      username: benutzername,
      name: benutzername,
      email: ersatzEmail(benutzername),
      emailVerified: false,
      administrator: eingabe.administrator ?? false,
    },
    { method: "admin" },
  );
  await ctx.internalAdapter.linkAccount({
    userId: person.id,
    providerId: "credential",
    accountId: person.id,
    password: await ctx.password.hash(startpasswort),
  });
  return { personId: person.id };
}

/**
 * Setzt das Kostenlimit einer Person in Dollar pro Woche. `null` heisst: wieder der Startwert aus der Konfiguration.
 * Nur für den Gründer, über das Skript `kostenlimit:setzen`. Wirft, wenn es den Benutzernamen nicht gibt.
 */
export async function kostenlimitSetzen(auth: Auth, benutzername: string, dollar: number | null): Promise<void> {
  if (dollar !== null && !(Number.isFinite(dollar) && dollar >= 0)) {
    throw new Error(`Kostenlimit muss eine Zahl ab 0 sein, nicht ${String(dollar)}`);
  }
  const name = benutzernameSchema.parse(benutzername.trim().toLowerCase());
  const ctx = await auth.$context;
  const geaendert = await ctx.adapter.update({
    model: "user",
    where: [{ field: "username", value: name }],
    update: { kostenlimitDollar: dollar, updatedAt: new Date() },
  });
  if (!geaendert) throw new Error(`Kein Konto mit Benutzername ${name}`);
}

/**
 * Gibt einem bestehenden Konto die Rolle Administrator (ADR 0007, Ticket 50). Nur für den Gründer, über das Skript
 * `konto:anlegen`. Wirft, wenn es den Benutzernamen nicht gibt.
 */
export async function administratorMachen(auth: Auth, benutzername: string): Promise<void> {
  const name = benutzernameSchema.parse(benutzername.trim().toLowerCase());
  const ctx = await auth.$context;
  const geaendert = await ctx.adapter.update({
    model: "user",
    where: [{ field: "username", value: name }],
    update: { administrator: true, updatedAt: new Date() },
  });
  if (!geaendert) throw new Error(`Kein Konto mit Benutzername ${name}`);
}

/**
 * Setzt das Passwort zurück, wenn die Person es vergessen hat (Ticket 538). Das neue Startpasswort gibt es nur in dieser
 * Antwort. Die Person ist danach überall abgemeldet und wählt beim nächsten Login ein eigenes Passwort. Zuerst kommt die
 * Pflicht dazu: Bricht der Ablauf danach ab, gilt höchstens das alte Passwort, aber nur noch zum Wechseln.
 * `durchAdministrator`: wann ein Administrator es in der Verwaltung tat (Ticket 540), die Person sieht den Zeitpunkt.
 * Wirft, wenn es den Benutzernamen nicht gibt.
 */
export async function passwortZuruecksetzen(
  auth: Auth,
  benutzername: string,
  durchAdministrator: Date | null = null,
): Promise<{ name: string; startpasswort: string }> {
  const name = benutzernameSchema.parse(benutzername.trim().toLowerCase());
  const ctx = await auth.$context;
  const person = await ctx.adapter.update<{ id: string }>({
    model: "user",
    where: [{ field: "username", value: name }],
    update: { mussPasswortWechseln: true, passwortZurueckgesetztAm: durchAdministrator, updatedAt: new Date() },
  });
  if (!person) throw new Error(`Kein Konto mit Benutzername ${name}`);
  const startpasswort = startpasswortErzeugen();
  await ctx.internalAdapter.updatePassword(person.id, await ctx.password.hash(startpasswort));
  await ctx.internalAdapter.deleteUserSessions(person.id);
  return { name, startpasswort };
}

/** Was "Konto löschen" und "Turned zurücksetzen" ausser der Datenbank brauchen. */
interface Loeschdienste {
  ablage: Ablage;
  warteschlange: Warteschlange;
}

/**
 * Der gemeinsame Ablauf von "Konto löschen" (Ticket 40) und "Turned zurücksetzen" (Ticket 623): sofort und endgültig, ohne
 * Papierkorb (02-datenmodell.md, "Papierkorb"). Nur mit dem richtigen Passwort der Person (Ticket 165, 04-oberflaeche.md,
 * "Einstellungen"); Better Auth prüft es gegen den gespeicherten Hash, wie beim Anmelden. `zeilenLoeschen` leert die
 * Datenbank. Erst danach fallen die Dateien: Bricht das ab, bleiben Dateien ohne Zeile zurück, aber keine Zeile ohne ihre
 * Datei.
 */
async function mitPasswortLoeschen(
  auth: Auth,
  { ablage, warteschlange }: Loeschdienste,
  personId: string,
  passwort: string,
  zeilenLoeschen: () => Promise<void>,
): Promise<"geloescht" | "falsches_passwort"> {
  const ctx = await auth.$context;
  const zugang = await ctx.internalAdapter.findCredentialAccount(personId);
  if (!zugang?.password || !(await ctx.password.verify({ hash: zugang.password, password: passwort }))) {
    return "falsches_passwort";
  }
  // Erst die Aufträge der Warteschlange (Ticket 166): Ein wartender startet so nicht mehr. Ein laufender rechnet zu Ende,
  // aber jede Zeile, die er danach schreibt, scheitert am Fremdschlüssel auf Person oder Dokument. Ein Upload in einem
  // zweiten Tab ist entweder vorher samt Datei und Auftrag fertig oder beginnt erst danach (Ticket 636, dateisperre.ts).
  // Nach dem Löschen nochmals, für einen Auftrag, den eine Stelle ohne diese Sperre inzwischen eingereiht hat.
  await dateienLoeschen(personId, async () => {
    await warteschlange.personEntfernen(personId);
    await zeilenLoeschen();
    await warteschlange.personEntfernen(personId);
    await ablage.allesLoeschen(personId);
  });
  return "geloescht";
}

/**
 * "Konto löschen" (Ticket 40, 05-transparenz-datenschutz.md, "Löschung"). Better Auth löscht die Zeile in `person` als
 * turned_auth; jede Tabelle mit Daten der Person hängt mit "on delete cascade" daran, auch Sitzungen und Zugang, so ist die
 * Person überall abgemeldet.
 */
export async function kontoLoeschen(auth: Auth, dienste: Loeschdienste, personId: string, passwort: string): Promise<"geloescht" | "falsches_passwort"> {
  const ctx = await auth.$context;
  return mitPasswortLoeschen(auth, dienste, personId, passwort, () => ctx.internalAdapter.deleteUser(personId));
}

/**
 * "Turned zurücksetzen" (Ticket 623, entschieden am 28.12.2026 vom Gründer): Die Inhalte gehen immer, die Einstellungen samt
 * eigenen Schlüsseln und Verbindungen nur mit `einstellungen`. Benutzername, Passwort und Rolle bleiben. Was bleibt, legt
 * die Funktion `person_zuruecksetzen` in der Migration dieses Tickets fest.
 */
export async function turnedZuruecksetzen(
  auth: Auth,
  dienste: Loeschdienste & { db: Datenbank },
  personId: string,
  { passwort, einstellungen }: TurnedZuruecksetzen,
): Promise<"geloescht" | "falsches_passwort"> {
  return mitPasswortLoeschen(auth, dienste, personId, passwort, async () => {
    await alsPerson(dienste.db, personId, (tx) => tx.execute(sql`SELECT person_zuruecksetzen(${einstellungen})`));
  });
}
