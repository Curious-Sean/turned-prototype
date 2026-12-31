// Ticket 553: "Als Nächstes lernen" an einem Lernziel im Plan der Session. Ticket 593, entschieden am 27.12.2026 vom
// Gründer: Turny wechselt sofort dorthin (`zugZumGewaehlten`), die laufende Frage geht verloren. Der Plan ordnet sich mit
// Turnys Antwort neu: das gewählte Lernziel zuerst, danach das unterbrochene und der Rest in der bisherigen Reihenfolge.
// Alles geschieht erst, wenn Turnys Antwort da ist. Scheitert er, steht die alte Frage noch offen.
import { and, eq, isNull, notInArray, sql } from "drizzle-orm";
import type { AppDb } from "./db/client";
import { schritt, session, versuch } from "./db/schema";
import { abweichungBeenden } from "./lernhandlung";
import { mitPapierkorb } from "./papierkorb";
import { planAusStuecken, zeileVon } from "./pfad-von-hand";
import { planSchreiben, type Planzeile } from "./plan-schreiben";
import { lageLesen, stueckeAusReihe, type Lage } from "./plan";
import { anstehendesLernziel } from "./steuerung";
import { personOrdnet } from "./themenplan";
import { ARTEN_IM_SEITENZWEIG, versucheIn, type Versuch } from "./versuch";
import type { PlanSchritt } from "../shared/schemas";

/** Der Plan, sobald Turny zum gewählten Lernziel wechselt. */
export interface Umbau {
  lernziel: string;
  kurznummer: string;
  plan: PlanSchritt[];
  /** Das Stück mit dem gewählten Lernziel, es läuft. */
  ziel: PlanSchritt;
  /** Das gewählte Lernziel liegt in einer anderen Lernzielgruppe als das laufende Stück. */
  wechsel: boolean;
  /** Der offene Rest des bisher laufenden Stücks. null: Es ist erledigt, oder es läuft mit dem gewählten Lernziel weiter. */
  unterbrochen: PlanSchritt | null;
  zeilen: Planzeile[];
  /** Die Lernziele der offenen Stücke in der neuen Reihenfolge. */
  folge: string[];
}

/** null: Das Lernziel steht nicht offen im Plan oder ist schon an der Reihe. */
export function umbauen(lage: Lage, wahl: string, versuche: Versuch[]): Umbau | null {
  const plan = lage.session.plan ?? [];
  const laufend = plan.find((p) => p.status === "laeuft");
  if (!laufend || lage.abschliessenAm !== null) return null;
  const offen = [laufend, ...plan.filter((p) => p.status === "offen")];
  const nachId = new Map(lage.lernziele.map((l) => [l.id, l]));
  const zuLernen = (id: string) => {
    const l = nachId.get(id);
    return l !== undefined && !l.ausKontextEntfernt && anstehendesLernziel([l], versuche) !== null;
  };
  const gewaehlt = nachId.get(wahl);
  if (!gewaehlt || !zuLernen(wahl) || !offen.some((p) => p.lernziele.some((l) => l.id === wahl))) return null;
  const imLaufenden = laufend.lernziele.map((l) => l.id);
  if (imLaufenden.find(zuLernen) === wahl) return null;

  const fertig = imLaufenden.filter((id) => !zuLernen(id));
  const rest = imLaufenden.filter((id) => id !== wahl && zuLernen(id));
  const spaeter = offen.slice(1).flatMap((p) => p.lernziele.map((l) => l.id).filter((id) => id !== wahl));
  const folge = [...fertig, wahl, ...rest, ...spaeter];

  const gruppen = lage.themenplan?.gruppen ?? [];
  const ersatzName = new Map(offen.flatMap((p) => p.lernziele.map((l) => [l.id, p.name] as const)));
  const gruppeVon = (id: string) => gruppen.find((g) => g.lernziele.includes(id))?.id ?? ersatzName.get(id);
  const wechsel = !imLaufenden.some((id) => gruppeVon(id) === gruppeVon(wahl));
  const stuecke = stueckeAusReihe(folge, { gruppen, pfeile: lage.pfeile }, ersatzName);
  const k = stuecke.findIndex((s) => s.lernziele.includes(wahl));
  const vorn = plan.filter((p) => p.status === "erledigt");
  const hinten = plan.filter((p) => p.status === "ausgelassen");
  const neu = planAusStuecken(lage, { vorn, hinten }, stuecke, lage.pfeile, (i) => (i < k ? "erledigt" : i === k ? "laeuft" : "offen"));
  const ziel = neu.mitte[k];
  if (!ziel) return null;

  // Die Zeile des laufenden Stücks trägt die offene Frage und das Gespräch. Sie bleibt bei seinem Rest, ohne Rest bei den
  // erledigten Lernzielen. In derselben Lernzielgruppe läuft sie weiter.
  const erstesVomRest = rest[0];
  const restStelle = erstesVomRest === undefined ? -1 : neu.mitte.findIndex((p) => p.lernziele.some((l) => l.id === erstesVomRest));
  const behaelt = !wechsel ? k : restStelle >= 0 ? restStelle : k - 1;
  const vergeben = new Set([laufend.nr]);
  const mitte = neu.mitte.map((p, i): Planzeile => {
    if (i === behaelt) return { schritt: p, alt: laufend.nr };
    if (i < k) return { schritt: p, alt: null, einschaetzungVon: laufend.nr };
    return { schritt: p, alt: zeileVon(p, offen, vergeben) };
  });
  return {
    lernziel: wahl,
    kurznummer: gewaehlt.kurznummer,
    plan: [...neu.vorn, ...neu.mitte, ...neu.hinten],
    ziel,
    wechsel,
    unterbrochen: wechsel && restStelle >= 0 ? (neu.mitte[restStelle] ?? null) : null,
    zeilen: [
      ...neu.vorn.map((p, i) => ({ schritt: p, alt: vorn[i]?.nr ?? null })),
      ...mitte,
      ...neu.hinten.map((p, i) => ({ schritt: p, alt: hinten[i]?.nr ?? null })),
    ],
    folge,
  };
}

/**
 * Ticket 593: Die laufende Frage geht verloren. Sie zählt weder als Versuch noch als Fehler, darum verschwindet ihr
 * Versuch. Endgültig löschen darf die App nur, was im Papierkorb liegt (Migration 0097). Ohne `geloescht_mit` holt ihn
 * nichts zurück, er geht mit der Session. Beantwortete Fragen derselben Kette oder Aufgabe bleiben.
 */
async function offeneFrageVerwerfen(tx: AppDb, sessionId: string): Promise<void> {
  await mitPapierkorb(tx, () =>
    tx
      .update(versuch)
      .set({ geloeschtAm: sql`now()` })
      .where(and(eq(versuch.sessionId, sessionId), isNull(versuch.beantwortetAm), isNull(versuch.geloeschtAm), notInArray(versuch.art, [...ARTEN_IM_SEITENZWEIG]))),
  );
}

/**
 * Verwirft die offene Frage und ordnet den Plan um, in derselben Transaktion, die Turnys Antwort speichert. Zurück kommt der Schritt, zu dem sie gehört.
 * null: Die Person hat den Plan inzwischen so geändert, dass es nichts mehr zu wechseln gibt. `einschaetzung`: die
 * Antwort auf die Einstiegsfrage, die für das neue Stück schon gilt.
 */
export async function alsNaechstesAnwenden(
  tx: AppDb,
  ort: { personId: string; sessionId: string },
  wahl: string,
  einschaetzung: string | null,
): Promise<string | null> {
  const { personId, sessionId } = ort;
  await tx.select({ id: session.id }).from(session).where(eq(session.id, sessionId)).for("update");
  const lage = await lageLesen(tx, personId, sessionId);
  const umbau = lage && umbauen(lage, wahl, await versucheIn(tx, sessionId));
  if (!umbau) return null;
  await offeneFrageVerwerfen(tx, sessionId);
  // Der Sprung führt auch aus dem Gespräch zur Abweichung und aus dem Planmodus zurück ins Lernen.
  await abweichungBeenden(tx, sessionId);
  // Wie jede Reihenfolge von Hand gilt sie auch im Plan des Themas (Entscheid des Nutzers vom 21.12.2026).
  if (lage.thema) await personOrdnet(tx, personId, lage.thema.id, umbau.folge, new Map());
  await planSchreiben(tx, ort, lage.session.plan ?? [], umbau.zeilen);
  await tx.update(session).set({ planStand: sql`${session.planStand} + 1`, planmodus: false }).where(eq(session.id, sessionId));
  const [neu] = await tx
    .update(schritt)
    .set({ status: "laeuft", ...(einschaetzung === null ? {} : { einschaetzung }) })
    .where(and(eq(schritt.sessionId, sessionId), eq(schritt.nr, umbau.ziel.nr)))
    .returning({ id: schritt.id });
  return neu?.id ?? null;
}
