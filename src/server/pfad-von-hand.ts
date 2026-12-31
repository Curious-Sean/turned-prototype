// Ticket 223: Die Person ändert den Plan der Session von Hand, im Netz des aufgeklappten Plans (Ticket 302). Erledigte
// und ausgelassene Stücke bleiben, wie sie sind. Die offenen Stücke schneidet der Code ab dem laufenden neu, wie beim Plan
// einer Session (Ticket 299): aufeinanderfolgende Lernziele derselben Gruppe sind ein Stück. Das laufende Stück behält
// seine Nummer und seine Zeile, dort steht danach das Lernziel, das nachrückt (Entscheid des Nutzers vom 20.12.2026).
// Reihenfolge und Gruppen gelten auch im Plan des Themas (Entscheid des Nutzers vom 21.12.2026), Herausnehmen und
// Hinzuholen nur in der Session. `plan_stand` schützt vor Überschreiben zwischen Hand und Planmodus.
import { Hono } from "hono";
import { and, eq, inArray } from "drizzle-orm";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { session, sessionLernziel } from "./db/schema";
import { type Angemeldet, eingabeLesen, idPflicht } from "./http";
import { lageLesen, stueckeAusReihe, type Lage } from "./plan";
import { lernzieleLesen } from "./lernziele";
import { pfeileLesen } from "./pfeile";
import { neuNummerieren, planSchreiben } from "./plan-schreiben";
import { sessionLesen } from "./sessions";
import { personOrdnet, themenplanLesen } from "./themenplan";
import { pfadSetzenSchema, sessionPfeileSetzenSchema, type SessionPfeile, type Fehler, type Lernzielplan, type PfadSetzen, type PlanSchritt, type Session } from "../shared/schemas";

type Ergebnis = Session | "nicht_gefunden" | "bereits_erledigt" | "geaendert" | "ungueltig";

/** Ein Name für ein Lernziel ohne Gruppe, das neu in die Session kommt: die ersten sechs Wörter seines Wortlauts. */
const kurzName = (wortlaut: string) => wortlaut.split(/\s+/).slice(0, 6).join(" ");

async function pfadSetzen(tx: AppDb, personId: string, sessionId: string, eingabe: PfadSetzen): Promise<Ergebnis> {
  const [s] = await tx.select({ planStand: session.planStand }).from(session).where(eq(session.id, sessionId)).for("update");
  const lage = s && (await lageLesen(tx, personId, sessionId));
  if (!s || !lage) return "nicht_gefunden";
  const plan = lage.session.plan ?? [];
  if (lage.session.status !== "laeuft" || lage.abschliessenAm !== null || !plan.some((p) => p.status === "laeuft")) return "bereits_erledigt";
  if (s.planStand !== eingabe.stand) return "geaendert";

  const offen = plan.filter((p) => p.status === "laeuft" || p.status === "offen");
  const vorn = plan.filter((p) => p.status === "erledigt");
  const hinten = plan.filter((p) => p.status === "ausgelassen");
  const bisher = new Set(offen.flatMap((p) => p.lernziele.map((l) => l.id)));
  const imThema = new Map(lage.thema ? lage.lernziele.map((l) => [l.id, l]) : []);
  const fest = new Set([...vorn, ...hinten].flatMap((p) => p.lernziele.map((l) => l.id)));
  const { folge } = eingabe;
  if (new Set(folge).size !== folge.length) return "ungueltig";
  if (folge.some((id) => fest.has(id) || (!bisher.has(id) && !imThema.has(id)))) return "ungueltig";
  if (eingabe.gruppen && (!lage.thema || eingabe.gruppen.some((g) => !folge.includes(g.lernziel)))) return "ungueltig";
  if (eingabe.gruppen && lage.themenplan) {
    const da = new Set(lage.themenplan.gruppen.map((g) => g.id));
    if (eingabe.gruppen.some((g) => !da.has(g.gruppe))) return "ungueltig";
  }

  // Name je Lernziel, wo das Thema keine Gruppe kennt: der Name seines bisherigen Stücks.
  const ersatzName = new Map<string, string>();
  for (const p of offen) for (const l of p.lernziele) ersatzName.set(l.id, p.name);
  for (const id of folge) if (!ersatzName.has(id)) ersatzName.set(id, kurzName(imThema.get(id)?.wortlaut ?? ""));
  let gruppen: Lernzielplan["gruppen"] = [];
  if (lage.thema) {
    await personOrdnet(tx, personId, lage.thema.id, folge, new Map((eingabe.gruppen ?? []).map((g) => [g.lernziel, g.gruppe])));
    ({ gruppen } = (await themenplanLesen(tx, lage.thema.id)).plan);
  }
  const stuecke = stueckeAusReihe(folge, { gruppen, pfeile: lage.pfeile }, ersatzName);

  // Das laufende Stück behält seine Zeile, die Frage darin ist noch offen.
  const neu = planAusStuecken(lage, { vorn, hinten }, stuecke, lage.pfeile, (i) => (i === 0 ? "laeuft" : "offen"));
  const laufend = offen.find((p) => p.status === "laeuft")?.nr ?? null;
  const vergeben = new Set(laufend === null ? [] : [laufend]);
  await planSchreiben(tx, { personId, sessionId }, plan, [
    ...neu.vorn.map((p, i) => ({ schritt: p, alt: vorn[i]?.nr ?? null })),
    ...neu.mitte.map((p, i) => ({ schritt: p, alt: i === 0 ? laufend : zeileVon(p, offen, vergeben) })),
    ...neu.hinten.map((p, i) => ({ schritt: p, alt: hinten[i]?.nr ?? null })),
  ]);

  const heraus = [...bisher].filter((id) => !folge.includes(id));
  const hinzu = folge.filter((id) => !bisher.has(id));
  if (heraus.length > 0) await tx.delete(sessionLernziel).where(and(eq(sessionLernziel.sessionId, sessionId), inArray(sessionLernziel.lernzielId, heraus)));
  if (hinzu.length > 0) {
    await tx
      .insert(sessionLernziel)
      .values(hinzu.map((lernzielId) => ({ personId, sessionId, lernzielId })))
      .onConflictDoNothing();
  }
  await tx.update(session).set({ planStand: s.planStand + 1 }).where(eq(session.id, sessionId));
  return (await sessionLesen(tx, sessionId)) ?? "nicht_gefunden";
}

/**
 * Der Plan aus erledigten Stücken `vorn`, den neu geschnittenen `stuecke` und ausgelassenen `hinten`, neu nummeriert.
 * `status`: der Status des neuen Stücks an dieser Stelle.
 */
export function planAusStuecken(
  lage: Lage,
  { vorn, hinten }: { vorn: PlanSchritt[]; hinten: PlanSchritt[] },
  stuecke: ReturnType<typeof stueckeAusReihe>,
  pfeile: Lernzielplan["pfeile"],
  status: (stelle: number) => PlanSchritt["status"],
): { vorn: PlanSchritt[]; mitte: PlanSchritt[]; hinten: PlanSchritt[] } {
  const ziele = new Set(lage.session.lernzielIds);
  const lernziele = new Map((lage.session.plan ?? []).flatMap((p) => p.lernziele.map((l) => [l.id, l] as const)));
  for (const { id, kurznummer, wortlaut } of lage.lernziele) {
    if (!lernziele.has(id)) lernziele.set(id, { id, kurznummer, wortlaut, grundlage: !ziele.has(id) });
  }
  const neu = neuNummerieren(vorn, stuecke.map(() => null), hinten);
  const { ab } = neu;
  // Ein offenes Stück setzt auch ein erledigtes voraus, aus dem ein Pfeil zu einem seiner Lernziele führt.
  const vornVon = new Map(neu.vorn.flatMap((p) => p.lernziele.map((l) => [l.id, p.nr] as const)));
  const mitte = stuecke.map((st, i): PlanSchritt => {
    const ausVorn = pfeile.flatMap((p) => (st.lernziele.includes(p.nach) && vornVon.has(p.von) ? [vornVon.get(p.von) ?? 0] : []));
    return {
      nr: ab + i,
      name: st.name,
      status: status(i),
      voraussetzungen: [...new Set([...ausVorn, ...st.voraussetzungen.map((v) => v + ab - 1)])].sort((a, b) => a - b),
      gruppe: st.gruppe,
      lernziele: st.lernziele.flatMap((id) => lernziele.get(id) ?? []),
    };
  });
  return { vorn: neu.vorn, mitte, hinten: neu.hinten };
}

/**
 * Welche bisherige Zeile ein neues Stück weiterführt: die des Stücks, aus dem sein erstes Lernziel stammt, sofern sie noch
 * frei ist. `vergeben` nennt die schon vergebenen Nummern und wächst mit. So bleibt das Gespräch bei seinen Lernzielen.
 */
export function zeileVon(neu: PlanSchritt, offen: readonly PlanSchritt[], vergeben: Set<number>): number | null {
  const alt = offen.find((p) => p.lernziele.some((l) => l.id === neu.lernziele[0]?.id))?.nr;
  if (alt === undefined || vergeben.has(alt)) return null;
  vergeben.add(alt);
  return alt;
}

/** Ticket 377: Die Pfeile einer Session ohne Thema. `null`: Die Session fehlt oder hat ein Thema, dann gilt dessen Plan. */
async function sessionPfeile(tx: AppDb, sessionId: string): Promise<SessionPfeile | null> {
  const [s] = await tx.select({ themaId: session.themaId }).from(session).where(eq(session.id, sessionId));
  if (!s || s.themaId !== null) return null;
  const ziele = await lernzieleLesen(tx, { sessionId });
  return { pfeile: await pfeileLesen(tx, { sessionId }), ziele };
}

export function pfadRouten(db: Datenbank) {
  const routen = new Hono<Angemeldet>();
  routen.get("/sessions/:id/lernzielplan", async (c) => {
    const sessionId = idPflicht(c);
    const ergebnis = await alsPerson(db, c.var.personId, (tx) => sessionPfeile(tx, sessionId));
    return ergebnis ? c.json<SessionPfeile>(ergebnis) : c.json<Fehler>({ code: "nicht_gefunden" }, 404);
  });
  routen.put("/sessions/:id/lernzielplan", async (c) => {
    const { personId } = c.var;
    const sessionId = idPflicht(c);
    const { pfeile } = await eingabeLesen(c, sessionPfeileSetzenSchema);
    const ergebnis = await alsPerson(db, personId, async (tx) => {
      const da = await sessionPfeile(tx, sessionId);
      if (!da) return "nicht_gefunden" as const;
      const ids = new Set(da.ziele.map((z) => z.id));
      if (!pfeile.every((p) => ids.has(p.von) && ids.has(p.nach))) return "ungueltige_eingabe" as const;
      await tx.update(session).set({ lernzielPfeile: pfeile }).where(eq(session.id, sessionId));
      return { pfeile, ziele: da.ziele };
    });
    if (ergebnis === "nicht_gefunden") return c.json<Fehler>({ code: ergebnis }, 404);
    if (ergebnis === "ungueltige_eingabe") return c.json<Fehler>({ code: ergebnis }, 400);
    return c.json<SessionPfeile>(ergebnis);
  });
  routen.put("/sessions/:id/pfad", async (c) => {
    const sessionId = idPflicht(c);
    const eingabe = await eingabeLesen(c, pfadSetzenSchema);
    const ergebnis = await alsPerson(db, c.var.personId, (tx) => pfadSetzen(tx, c.var.personId, sessionId, eingabe));
    if (ergebnis === "nicht_gefunden") return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    if (ergebnis === "ungueltig") return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    if (ergebnis === "bereits_erledigt" || ergebnis === "geaendert") return c.json<Fehler>({ code: ergebnis }, 409);
    return c.json<Session>(ergebnis);
  });
  return routen;
}

