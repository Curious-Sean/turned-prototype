import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import type { AppDb } from "./db/client";
import { lernziel, lernzielplan, thema } from "./db/schema";
import { aufloesen, type Gespeichert, type Pfeil } from "../shared/lernzielplan";
import type { Lernzielgruppe, Lernzielplan, LernzielplanSetzen } from "../shared/schemas";

// Ticket 218: der Plan der Lernziele eines Themas, ein gemeinsamer Plan von Person und Turny (entschieden am 16.12.2026
// vom Gründer, ersetzt den Entscheid vom 14.12.2026 aus Ticket 168). Einzige Quelle ist die Zeile in `lernzielplan`.
// Die Person setzt dort Pfeile und Schritte auf der Themenseite, Turny trägt neue Grundlagen und im Planmodus seine
// Reihenfolge ein, und `plan.ts` plant neue Sessions danach. Neben dem Plan steht Turnys letzter eigener Vorschlag:
// Jede Änderung durch Turny gilt für beide, eine Änderung der Person nur für den Plan. "Vorschlag von Turny" kopiert
// den Vorschlag in den Plan.

const LEER: Gespeichert = { schritte: null, pfeile: [], gruppen: [] };

/** Ob zwei aufgelöste Pläne gleich sind, unabhängig von der Reihenfolge der Pfeile. */
function gleich(a: Lernzielplan, b: Lernzielplan): boolean {
  const pfeile = (p: Pfeil[]) => p.map((x) => `${x.von}>${x.nach}`).sort().join(",");
  const ids = Object.keys(a.schritte);
  return (
    ids.length === Object.keys(b.schritte).length &&
    ids.every((id) => a.schritte[id] === b.schritte[id]) &&
    pfeile(a.pfeile) === pfeile(b.pfeile) &&
    JSON.stringify(a.gruppen) === JSON.stringify(b.gruppen)
  );
}

/**
 * Trägt neue Lernziele und Pfeile ein. Hat der Plan eine gesetzte Reihenfolge, kommt ein neues Lernziel direkt vor das
 * früheste Lernziel, das auf ihm aufbaut, die folgenden rücken um eins. Baut keines darauf auf, kommt es ans Ende.
 */
function einplanen(
  g: Gespeichert,
  neu: string[],
  pfeile: Pfeil[],
  gruppeVon: ReadonlyMap<string, string>,
  neueIds: Map<string, string>,
): Gespeichert {
  const alle = [...g.pfeile];
  for (const p of pfeile) if (!alle.some((x) => x.von === p.von && x.nach === p.nach)) alle.push(p);
  const gruppen = einordnen(g.gruppen, gruppeVon, neueIds);
  if (!g.schritte) return { schritte: null, pfeile: alle, gruppen };
  const schritte = { ...g.schritte };
  for (const id of neu) {
    if (id in schritte) continue;
    const davor = alle.flatMap((p) => (p.von === id ? [schritte[p.nach] ?? null] : [])).filter((s) => s !== null);
    if (davor.length === 0) {
      schritte[id] = Math.max(0, ...Object.values(schritte).filter((s) => s !== null)) + 1;
      continue;
    }
    const platz = Math.min(...davor);
    for (const [z, s] of Object.entries(schritte)) if (s !== null && s >= platz) schritte[z] = s + 1;
    schritte[id] = platz;
  }
  return { schritte, pfeile: alle, gruppen };
}

/**
 * Ticket 298: ordnet Lernziele ohne Gruppe in die Gruppe mit dem genannten Namen ein, ans Ende. Fehlt die Gruppe, kommt
 * sie neu ans Ende der Liste. Ein Lernziel mit Gruppe bleibt, wo es ist: Turny überschreibt keine Zuordnung.
 */
export function einordnen(
  gruppen: Lernzielgruppe[],
  gruppeVon: ReadonlyMap<string, string>,
  neueIds: Map<string, string> = new Map(),
): Lernzielgruppe[] {
  const neu = gruppen.map((g) => ({ ...g, lernziele: [...g.lernziele] }));
  const eingeteilt = new Set(neu.flatMap((g) => g.lernziele));
  for (const [id, name] of gruppeVon) {
    if (eingeteilt.has(id) || name.trim() === "") continue;
    let ziel = neu.find((g) => g.name === name.trim());
    if (!ziel) {
      // Plan und Vorschlag teilen sich über `neueIds` dieselbe ID für eine neue Gruppe.
      const id = neueIds.get(name.trim()) ?? randomUUID();
      neueIds.set(name.trim(), id);
      ziel = { id, name: name.trim(), lernziele: [] };
      neu.push(ziel);
    }
    ziel.lernziele.push(id);
    eingeteilt.add(id);
  }
  return neu;
}

/**
 * Übernimmt eine Reihenfolge von Lernzielen: Die genannten Lernziele mit Schritt tauschen ihre Plätze, sodass sie in der
 * genannten Reihenfolge stehen. Alle übrigen bleiben, wo sie sind. `ids` steht nach Kurznummer.
 */
function ordnen(ids: string[], g: Gespeichert, reihenfolge: string[]): Gespeichert {
  const { schritte } = aufloesen(ids, g);
  const genannt = [...new Set(reihenfolge)].filter((id) => (schritte[id] ?? null) !== null);
  const plaetze = genannt.map((id) => schritte[id] ?? 0).sort((a, b) => a - b);
  genannt.forEach((id, i) => {
    schritte[id] = plaetze[i] ?? null;
  });
  return { schritte, pfeile: g.pfeile, gruppen: g.gruppen };
}

/** Die Lernziel-IDs des Themas nach Kurznummer. */
async function idsLesen(tx: AppDb, themaId: string): Promise<string[]> {
  const zeilen = await tx.select({ id: lernziel.id }).from(lernziel).where(eq(lernziel.themaId, themaId)).orderBy(asc(lernziel.nr));
  return zeilen.map((z) => z.id);
}

async function zeileLesen(tx: AppDb, themaId: string): Promise<{ plan: Gespeichert; vorschlag: Gespeichert }> {
  const [z] = await tx.select().from(lernzielplan).where(eq(lernzielplan.themaId, themaId));
  if (!z) return { plan: LEER, vorschlag: LEER };
  return {
    plan: { schritte: z.schritte, pfeile: z.pfeile, gruppen: z.gruppen },
    vorschlag: { schritte: z.vorschlagSchritte, pfeile: z.vorschlagPfeile, gruppen: z.vorschlagGruppen },
  };
}

/** Sperrt das Thema, damit zwei Änderungen am Plan nacheinander laufen. */
async function sperren(tx: AppDb, themaId: string): Promise<void> {
  await tx.select({ id: thema.id }).from(thema).where(eq(thema.id, themaId)).for("update");
}

async function zeileSchreiben(tx: AppDb, personId: string, themaId: string, plan: Gespeichert, vorschlag: Gespeichert): Promise<void> {
  const werte = {
    schritte: plan.schritte,
    pfeile: plan.pfeile,
    vorschlagSchritte: vorschlag.schritte,
    vorschlagPfeile: vorschlag.pfeile,
    gruppen: plan.gruppen,
    vorschlagGruppen: vorschlag.gruppen,
    geaendertAm: new Date(),
  };
  await tx
    .insert(lernzielplan)
    .values({ personId, themaId, ...werte })
    .onConflictDoUpdate({ target: lernzielplan.themaId, set: werte });
}

/** Plan und Vorschlag, wie sie gespeichert sind. */
export type ThemenplanStand = { plan: Gespeichert; vorschlag: Gespeichert };

/** Ticket 554: Plan und Vorschlag des Themas vor und nach einer Änderung von Turny, für "Rückgängig". */
export async function themenplanStandLesen(tx: AppDb, themaId: string, gesperrt: boolean): Promise<ThemenplanStand> {
  if (gesperrt) await sperren(tx, themaId);
  return zeileLesen(tx, themaId);
}

/** Ticket 554: "Rückgängig" schreibt den Stand vor Turnys Änderung zurück. */
export async function themenplanZurueckstellen(tx: AppDb, personId: string, themaId: string, stand: ThemenplanStand): Promise<void> {
  await zeileSchreiben(tx, personId, themaId, stand.plan, stand.vorschlag);
}

/** Der Plan des Themas und ob er Turnys letztem eigenen Vorschlag gleicht. */
export interface Themenplan {
  plan: Lernzielplan;
  wieVorschlag: boolean;
}

export async function themenplanLesen(tx: AppDb, themaId: string): Promise<Themenplan> {
  const ids = await idsLesen(tx, themaId);
  const { plan, vorschlag } = await zeileLesen(tx, themaId);
  const aufgeloest = aufloesen(ids, plan);
  return { plan: aufgeloest, wieVorschlag: gleich(aufgeloest, aufloesen(ids, vorschlag)) };
}

/** Je Lernziel die IDs seiner Grundlagen im Plan, also der Lernziele mit einem Pfeil zu ihm. */
export function grundlagenIm(plan: Lernzielplan): Map<string, string[]> {
  const ergebnis = new Map<string, string[]>();
  for (const p of plan.pfeile) ergebnis.set(p.nach, [...(ergebnis.get(p.nach) ?? []), p.von]);
  return ergebnis;
}

/**
 * Turny legt Lernziele an oder setzt Pfeile, etwa beim Vorschlag der Lernziele oder mit neuen Grundlagen. Ticket 298:
 * `gruppeVon` nennt je Lernziel den Namen seiner Lernzielgruppe, siehe `einordnen`.
 */
export async function turnyPlantEin(
  tx: AppDb,
  personId: string,
  themaId: string,
  neu: string[],
  pfeile: Pfeil[],
  gruppeVon: ReadonlyMap<string, string> = new Map(),
): Promise<void> {
  await sperren(tx, themaId);
  const { plan, vorschlag } = await zeileLesen(tx, themaId);
  const neueIds = new Map<string, string>();
  await zeileSchreiben(
    tx,
    personId,
    themaId,
    einplanen(plan, neu, pfeile, gruppeVon, neueIds),
    einplanen(vorschlag, neu, pfeile, gruppeVon, neueIds),
  );
}

/** Entfernt zuerst, setzt dann. Pfeile auf sich selbst und doppelte fallen weg. */
export function pfeileGeaendert(bisher: readonly Pfeil[], setzen: readonly Pfeil[], entfernen: readonly Pfeil[]): Pfeil[] {
  const pfeile = bisher.filter((p) => !entfernen.some((x) => x.von === p.von && x.nach === p.nach));
  for (const p of setzen) if (p.von !== p.nach && !pfeile.some((x) => x.von === p.von && x.nach === p.nach)) pfeile.push(p);
  return pfeile;
}

/**
 * Ticket 378: Turny setzt und entfernt Pfeile zwischen Lernzielen, beim Planen einer Session und im Planmodus. Gilt im
 * Plan und im Vorschlag wie jede Änderung durch Turny. Die Reihenfolge bleibt. Aufrufer nehmen `turnySetztPfeile` aus
 * `pfeile.ts`.
 */
export async function turnySetztThemenpfeile(
  tx: AppDb,
  personId: string,
  themaId: string,
  setzen: Pfeil[],
  entfernen: Pfeil[],
): Promise<void> {
  await sperren(tx, themaId);
  const { plan, vorschlag } = await zeileLesen(tx, themaId);
  const neu = (g: Gespeichert): Gespeichert => ({ ...g, pfeile: pfeileGeaendert(g.pfeile, setzen, entfernen) });
  await zeileSchreiben(tx, personId, themaId, neu(plan), neu(vorschlag));
}

/**
 * Ticket 298: Turnys Schritte einer Session als Lernzielgruppen des Themas. Jedes Lernziel ohne Gruppe kommt in die Gruppe
 * mit dem Namen seines ersten Schritts. So bekommen neue Grundlagen und Pläne von vor den Gruppen eine Gruppe, ohne
 * eigenen Modellaufruf (KI-Entscheid von Fable, Ticket 298). `idVon` übersetzt Kurznummern in IDs.
 */
export async function gruppenAusSchritten(
  tx: AppDb,
  personId: string,
  themaId: string,
  schritte: { name: string; lernziele: string[] }[],
  idVon: ReadonlyMap<string, string>,
): Promise<void> {
  const gruppeVon = new Map<string, string>();
  for (const s of schritte) for (const k of s.lernziele) {
    const id = idVon.get(k);
    if (id !== undefined && !gruppeVon.has(id)) gruppeVon.set(id, s.name);
  }
  await turnyGruppiert(tx, personId, themaId, gruppeVon);
}

/**
 * Ticket 298: Turny teilt Lernziele ohne Gruppe in Gruppen ein, etwa beim Plan einer Session nach Plänen von vor den
 * Gruppen. Gilt im Plan und im Vorschlag, je nur für Lernziele, die dort noch keine Gruppe haben.
 */
export async function turnyGruppiert(tx: AppDb, personId: string, themaId: string, gruppeVon: ReadonlyMap<string, string>): Promise<void> {
  if (gruppeVon.size === 0) return;
  await sperren(tx, themaId);
  const { plan, vorschlag } = await zeileLesen(tx, themaId);
  const neueIds = new Map<string, string>();
  await zeileSchreiben(
    tx,
    personId,
    themaId,
    { ...plan, gruppen: einordnen(plan.gruppen, gruppeVon, neueIds) },
    { ...vorschlag, gruppen: einordnen(vorschlag.gruppen, gruppeVon, neueIds) },
  );
}

/** Turny ordnet Lernziele im Planmodus neu. Die Reihenfolge gilt im Plan und im Vorschlag. */
export async function turnyOrdnet(tx: AppDb, personId: string, themaId: string, reihenfolge: string[]): Promise<void> {
  await sperren(tx, themaId);
  const ids = await idsLesen(tx, themaId);
  const { plan, vorschlag } = await zeileLesen(tx, themaId);
  await zeileSchreiben(tx, personId, themaId, ordnen(ids, plan, reihenfolge), ordnen(ids, vorschlag, reihenfolge));
}

/** Die Person setzt den ganzen Plan auf der Themenseite. Turnys Vorschlag bleibt. Ohne Gruppen bleiben die Gruppen. */
export async function personSetzt(tx: AppDb, personId: string, themaId: string, neu: LernzielplanSetzen): Promise<void> {
  await sperren(tx, themaId);
  const { plan, vorschlag } = await zeileLesen(tx, themaId);
  await zeileSchreiben(tx, personId, themaId, { ...neu, gruppen: neu.gruppen ?? plan.gruppen }, vorschlag);
}

/**
 * Ticket 223: Die Person ändert in der Session Reihenfolge und Gruppen von Hand. Wie bei Turny im Planmodus tauschen die
 * genannten Lernziele ihre Plätze, die übrigen bleiben. `gruppeVon` nennt je Lernziel die ID seiner neuen Gruppe, es
 * kommt an ihr Ende. Gilt nur im Plan, Turnys Vorschlag bleibt, wie bei jeder Änderung der Person.
 */
export async function personOrdnet(
  tx: AppDb,
  personId: string,
  themaId: string,
  reihenfolge: string[],
  gruppeVon: ReadonlyMap<string, string>,
): Promise<void> {
  await sperren(tx, themaId);
  const ids = await idsLesen(tx, themaId);
  const { plan, vorschlag } = await zeileLesen(tx, themaId);
  const geordnet = ordnen(ids, plan, reihenfolge);
  const gruppen = geordnet.gruppen.map((g) => ({ ...g, lernziele: g.lernziele.filter((id) => !gruppeVon.has(id) || !gruppeIn(id)) }));
  function gruppeIn(id: string) {
    return geordnet.gruppen.some((g) => g.id === gruppeVon.get(id));
  }
  for (const [id, gruppeId] of gruppeVon) gruppen.find((g) => g.id === gruppeId)?.lernziele.push(id);
  await zeileSchreiben(tx, personId, themaId, { ...geordnet, gruppen }, vorschlag);
}

/** "Vorschlag von Turny": Der Plan wird wieder Turnys letzter eigener Vorschlag. */
export async function aufVorschlag(tx: AppDb, personId: string, themaId: string): Promise<void> {
  await sperren(tx, themaId);
  const { vorschlag } = await zeileLesen(tx, themaId);
  await zeileSchreiben(tx, personId, themaId, vorschlag, vorschlag);
}

/** Schritte ohne Lücken: die Plätze 1, 2, 3 in der bisherigen Reihenfolge, gleiche Schritte bleiben gleich. */
function verdichtet(schritte: Record<string, number | null>): Record<string, number | null> {
  const plaetze = [...new Set(Object.values(schritte).filter((s) => s !== null))].sort((a, b) => a - b);
  return Object.fromEntries(Object.entries(schritte).map(([id, s]) => [id, s === null ? null : plaetze.indexOf(s) + 1]));
}

/** Ein Plan ohne die Lernziele, die das Thema verlassen, und ohne ihre Pfeile. */
function ohne(g: Gespeichert, fort: ReadonlySet<string>): Gespeichert {
  return {
    schritte: g.schritte && verdichtet(Object.fromEntries(Object.entries(g.schritte).filter(([id]) => !fort.has(id)))),
    pfeile: g.pfeile.filter((p) => !fort.has(p.von) && !fort.has(p.nach)),
    gruppen: g.gruppen.map((gr) => ({ ...gr, lernziele: gr.lernziele.filter((id) => !fort.has(id)) })),
  };
}

/**
 * Ticket 268: Lernziele verlassen das Thema auf die oberste Ebene. Sie fallen mit ihren Pfeilen aus Plan und Vorschlag.
 * Ruf es auf, bevor die Lernziele das Thema verlassen, und halte das Thema gesperrt.
 */
export async function lernzieleEntfernen(tx: AppDb, personId: string, themaId: string, fort: ReadonlySet<string>): Promise<void> {
  if (fort.size === 0) return;
  const { plan, vorschlag } = await zeileLesen(tx, themaId);
  await zeileSchreiben(tx, personId, themaId, ohne(plan, fort), ohne(vorschlag, fort));
}

/**
 * Hängt die Lernziele aus einem anderen Plan an, mit den Pfeilen zwischen ihnen. Hat einer der Pläne eine gesetzte
 * Reihenfolge, kommen sie in ihrer bisherigen Reihenfolge ans Ende, aus der Zwischenablage in die Zwischenablage.
 */
function anhaengen(
  ids: string[],
  g: Gespeichert,
  altIds: string[],
  alt: Gespeichert,
  neueId: ReadonlyMap<string, string>,
  neueGruppen: Map<string, string>,
): Gespeichert {
  const pfeile = [...g.pfeile];
  for (const p of alt.pfeile) {
    const [von, nach] = [neueId.get(p.von), neueId.get(p.nach)];
    if (von !== undefined && nach !== undefined) pfeile.push({ von, nach });
  }
  // Ticket 298: Die umziehenden Lernziele bringen ihre Gruppe mit, als Gruppe gleichen Namens im neuen Thema.
  const gruppeVon = new Map<string, string>();
  for (const gr of alt.gruppen) for (const id of gr.lernziele) {
    const neu = neueId.get(id);
    if (neu !== undefined) gruppeVon.set(neu, gr.name);
  }
  const gruppen = einordnen(g.gruppen, gruppeVon, neueGruppen);
  if (!g.schritte && !alt.schritte) return { schritte: null, pfeile, gruppen };
  const { schritte } = aufloesen(ids, g);
  const ende = Math.max(0, ...Object.values(schritte).filter((s) => s !== null));
  const bisher = aufloesen(altIds, alt).schritte;
  const mit = verdichtet(Object.fromEntries([...neueId].map(([id, neu]) => [neu, bisher[id] ?? null])));
  for (const [id, s] of Object.entries(mit)) schritte[id] = s === null ? null : ende + s;
  return { schritte, pfeile, gruppen };
}

/**
 * Ticket 221: Lernziele ziehen von einem Thema in ein anderes. `neueId` nennt je Lernziel seine ID im neuen Thema, bei
 * einer Kopie eine andere. `fort` sind die, die das alte Thema verlassen. Ruf es auf, bevor die Lernziele das Thema
 * wechseln, und halte beide Themen gesperrt. Gilt für den Plan und für Turnys Vorschlag.
 */
export async function lernzieleUmziehen(
  tx: AppDb,
  personId: string,
  von: string,
  nach: string,
  neueId: ReadonlyMap<string, string>,
  fort: ReadonlySet<string>,
): Promise<void> {
  if (neueId.size === 0) return;
  const [altIds, ids] = [await idsLesen(tx, von), await idsLesen(tx, nach)];
  const [alt, neu] = [await zeileLesen(tx, von), await zeileLesen(tx, nach)];
  await zeileSchreiben(tx, personId, von, ohne(alt.plan, fort), ohne(alt.vorschlag, fort));
  const neueGruppen = new Map<string, string>();
  await zeileSchreiben(
    tx,
    personId,
    nach,
    anhaengen(ids, neu.plan, altIds, alt.plan, neueId, neueGruppen),
    anhaengen(ids, neu.vorschlag, altIds, alt.vorschlag, neueId, neueGruppen),
  );
}
