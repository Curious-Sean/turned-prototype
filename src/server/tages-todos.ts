import { and, eq, inArray, isNotNull, isNull, lt, ne, sql } from "drizzle-orm";
import type { AppDb } from "./db/client";
import type { Auftrag } from "./gateway";
import { REGELN_FUER_ALLE } from "./turny";
import { person, todo } from "./db/schema";
import { inPapierkorbLegen, mitPapierkorb } from "./papierkorb";
import { AUFTEILEN_PFLICHT_AB } from "../shared/todos";

/**
 * Tages-Todos, Ticket 359 (04-oberflaeche.md, "Tages-Todos", entschieden am 22.12.2026 vom Gründer). Ein Tages-Todo trägt
 * in `todo.tag` den Tag der Person, für den es gilt. Ist der Tag vorbei, gilt:
 * - erledigt: Es steht in keiner Liste mehr, auch nicht auf der Seite "Todos" (Ticket 368, bestätigt am 22.12.2026 vom
 *   Gründer). Die Zeile bleibt mit `tag` und Zustand erledigt stehen und zählt weiter zum Erledigten.
 * - nicht erledigt: Es steht grau, bis die Person es zurückholt. Das erste Öffnen von mindestens einer Minute an einem
 *   späteren Tag bietet es an (`angebotenAm`). Endet dieser Tag, ohne dass die Person es zurückholte, geht es in den
 *   Papierkorb. Wer es wiederherstellt, sieht es wieder grau, bis zum nächsten Öffnen.
 * Es gibt keinen Auftrag zur Mitternacht: Jeder Weg, der Tages-Todos liest oder ändert, räumt vorher mit `aufraeumen` auf.
 */

/** Die Uhr des Servers und die Zeitzone, in der Tage enden. Tests stellen `jetzt`. */
export interface Tagesuhr {
  zeitzone: string;
  jetzt: () => Date;
}

const TAG_MS = 86_400_000;

/**
 * Der Tag der Person als JJJJ-MM-TT, wenn ihr Tag um `tagEndetUm` (hh:mm Ortszeit) endet. Endet er vor 12:00, reicht er
 * über Mitternacht und heisst nach dem Tag, an dem er begann: um 02:00 mit Ende 03:00 ist noch gestern. Endet er ab 12:00,
 * heisst er nach dem Tag, an dem er endet: um 23:00 mit Ende 22:00 ist schon morgen.
 */
export function tagDerPerson(jetzt: Date, zeitzone: string, tagEndetUm: string): string {
  const teile = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: zeitzone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(jetzt)
      .map((t) => [t.type, t.value]),
  );
  const minute = Number(teile.hour) * 60 + Number(teile.minute);
  const [h = 0, m = 0] = tagEndetUm.split(":").map(Number);
  const ende = h * 60 + m;
  const kalendertag = Date.UTC(Number(teile.year), Number(teile.month) - 1, Number(teile.day));
  const verschiebung = ende === 0 ? 0 : ende < 12 * 60 ? (minute < ende ? -1 : 0) : minute >= ende ? 1 : 0;
  return new Date(kalendertag + verschiebung * TAG_MS).toISOString().slice(0, 10);
}

/** Heute für die Person in `tx`, nach ihrer Einstellung "Tag endet um". */
export async function heuteDerPerson(tx: AppDb, personId: string, uhr: Tagesuhr): Promise<string> {
  const [p] = await tx.select({ tagEndetUm: person.tagEndetUm }).from(person).where(eq(person.id, personId));
  return tagDerPerson(uhr.jetzt(), uhr.zeitzone, (p?.tagEndetUm ?? "00:00").slice(0, 5));
}

/** Setzt durch, was seit dem letzten Aufruf bei Tagesende geschah, siehe oben. Gibt heute zurück. */
export async function aufraeumen(tx: AppDb, personId: string, uhr: Tagesuhr): Promise<string> {
  const heute = await heuteDerPerson(tx, personId, uhr);
  // Das Setzen braucht den sichtbaren Papierkorb, wie in `inPapierkorbLegen`.
  await mitPapierkorb(tx, () =>
    tx
      .update(todo)
      .set({ geloeschtAm: sql`now()`, angebotenAm: null })
      .where(and(isNotNull(todo.tag), ne(todo.zustand, "erledigt"), lt(todo.angebotenAm, heute), isNull(todo.geloeschtAm))),
  );
  return heute;
}

/** Ein Öffnen von mindestens einer Minute: bietet die grauen Tages-Todos an, die noch nie angeboten waren. */
export async function geoeffnet(tx: AppDb, personId: string, uhr: Tagesuhr): Promise<void> {
  const heute = await aufraeumen(tx, personId, uhr);
  await tx
    .update(todo)
    .set({ angebotenAm: heute })
    .where(and(lt(todo.tag, heute), ne(todo.zustand, "erledigt"), isNull(todo.angebotenAm)));
}

/**
 * Holt graue Tages-Todos unter `ids` zu heute zurück und zählt mit. Andere bleiben, wie sie sind. Ticket 360: Das sechste
 * Zurückholen geht nur über `aufteilen`, solche bleiben grau.
 */
export async function zurueckholen(tx: AppDb, personId: string, uhr: Tagesuhr, ids: string[]): Promise<void> {
  const heute = await aufraeumen(tx, personId, uhr);
  await tx
    .update(todo)
    .set({ tag: heute, angebotenAm: null, zurueckholungen: sql`${todo.zurueckholungen} + 1` })
    .where(and(inArray(todo.id, ids), lt(todo.tag, heute), ne(todo.zustand, "erledigt"), lt(todo.zurueckholungen, AUFTEILEN_PFLICHT_AB - 1)));
}

/**
 * Ticket 360: teilt das Tages-Todo `id` in die `schritte` auf. Sie gelten für heute, beginnen beim Zähler null und
 * übernehmen Todo-Priorität und Ort. Das ursprüngliche geht in den Papierkorb, so lässt sich ein Fehlgriff zurücknehmen.
 * Falsch, wenn es kein Tages-Todo `id` gibt.
 */
export async function aufteilen(tx: AppDb, personId: string, uhr: Tagesuhr, id: string, schritte: string[]): Promise<boolean> {
  const heute = await aufraeumen(tx, personId, uhr);
  const [alt] = await tx
    .select({ todoPrioritaet: todo.todoPrioritaet, themaId: todo.themaId, ordnerId: todo.ordnerId })
    .from(todo)
    .where(and(eq(todo.id, id), isNotNull(todo.tag)));
  if (!alt) return false;
  // Eine Transaktion hat ein einziges now(). Die Millisekunden halten die Schritte in der Reihenfolge der Eingabe.
  await tx.insert(todo).values(
    schritte.map((titel, i) => ({
      personId,
      titel,
      ...alt,
      tag: heute,
      angelegtAm: sql`now() + ${i}::int * interval '1 millisecond'`,
    })),
  );
  return inPapierkorbLegen(tx, "todo", id);
}

/** Ticket 360: Auftrag an das günstige Modell für "Turny schlägt Schritte vor". */
const SCHRITTE_REGELN = `Auftrag: Schritte für ein Tages-Todo vorschlagen.
Wozu: Die Person hat sich dieses Tages-Todo an mehreren Tagen vorgenommen und es jedes Mal liegen lassen. Jetzt teilt sie es in kleinere Tages-Todos auf. Deine Schritte erscheinen als Vorschlag in ihren Eingabefeldern; sie ändert sie, bevor sie aufteilt.

Schreib zwei bis vier Schritte, die zusammen das Tages-Todo ergeben, in der Reihenfolge, in der sie die Person erledigt.
Jeder Schritt ist eine einzelne Handlung, die heute in einer Sitzung fertig wird, mit höchstens acht Wörtern.
Der erste Schritt ist der kleinste: Die Person beginnt ihn ohne Vorbereitung.
Fertig ist der Vorschlag, wenn sich jeder Schritt für sich abhaken lässt und jeder kleiner ist als das Tages-Todo.

Schreib in der Sprache des Tages-Todos.`;

export function schritteAuftrag(personId: string, titel: string, ort: string): Auftrag {
  return {
    personId,
    zweck: "tagesschritte",
    regeln: `${REGELN_FUER_ALLE}\n\n${SCHRITTE_REGELN}`,
    rahmen: "",
    verlauf: [{ rolle: "person", text: ort === "" ? `Tages-Todo: ${titel}` : `Tages-Todo: ${titel}\nGehört zu: ${ort}` }],
  };
}
