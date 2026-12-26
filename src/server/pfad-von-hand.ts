// Ticket 223: Die Person ändert den Plan der Session von Hand, im Netz des aufgeklappten Plans (Ticket 302). Erledigte
// und ausgelassene Stücke bleiben, wie sie sind. Die offenen Stücke schneidet der Code ab dem laufenden neu, wie beim Plan
// einer Session (Ticket 299): aufeinanderfolgende Lernziele derselben Gruppe sind ein Stück. Das laufende Stück behält
// seine Nummer und seine Zeile, dort steht danach das Lernziel, das nachrückt (Entscheid des Nutzers vom 20.12.2026).
// Reihenfolge und Gruppen gelten auch im Plan des Themas (Entscheid des Nutzers vom 21.12.2026), Herausnehmen und
// Hinzuholen nur in der Session. `plan_stand` schützt vor Überschreiben zwischen Hand und Planmodus.
import { Hono } from "hono";
import { and, eq, inArray, sql } from "drizzle-orm";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { schritt, schrittLernziel, session, sessionLernziel } from "./db/schema";
import { type Angemeldet, eingabeLesen, idPflicht } from "./http";
import { lageLesen, stueckeAusReihe } from "./plan";
import { lernzieleLesen } from "./lernziele";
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
  let themenplan: Lernzielplan = { schritte: {}, pfeile: [], gruppen: [] };
  if (lage.thema) {
    await personOrdnet(tx, personId, lage.thema.id, folge, new Map((eingabe.gruppen ?? []).map((g) => [g.lernziel, g.gruppe])));
    themenplan = (await themenplanLesen(tx, lage.thema.id)).plan;
  }
  const stuecke = stueckeAusReihe(folge, themenplan, ersatzName);

  await schritteSchreiben(tx, { personId, sessionId }, { vorn, offen, hinten }, stuecke, themenplan);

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
 * Schreibt die Stücke: erledigte vorn, die neuen offenen, ausgelassene hinten, wie im Planmodus. Die offenen Zeilen werden
 * der Reihe nach wiederverwendet, die laufende zuerst, so behalten Versuche und Gespräch ihren Schritt.
 */
async function schritteSchreiben(
  tx: AppDb,
  ort: { personId: string; sessionId: string },
  alt: { vorn: PlanSchritt[]; offen: PlanSchritt[]; hinten: PlanSchritt[] },
  stuecke: ReturnType<typeof stueckeAusReihe>,
  themenplan: Lernzielplan,
): Promise<void> {
  const { personId, sessionId } = ort;
  const zeilen = await tx.select({ id: schritt.id, nr: schritt.nr }).from(schritt).where(eq(schritt.sessionId, sessionId));
  const idVonNr = new Map(zeilen.map((z) => [z.nr, z.id]));
  await tx.update(schritt).set({ nr: sql`-${schritt.nr}` }).where(eq(schritt.sessionId, sessionId));

  const neuNr = new Map<number, number>();
  alt.vorn.forEach((p, i) => neuNr.set(p.nr, i + 1));
  const ab = alt.vorn.length + 1;
  alt.hinten.forEach((p, i) => neuNr.set(p.nr, ab + stuecke.length + i));
  for (const p of [...alt.vorn, ...alt.hinten]) {
    const nr = neuNr.get(p.nr) ?? 0;
    const voraussetzungen = p.voraussetzungen.flatMap((v) => {
      const n = neuNr.get(v);
      return n !== undefined && n < nr ? [n] : [];
    });
    await tx.update(schritt).set({ nr, voraussetzungen }).where(eq(schritt.id, idVonNr.get(p.nr) ?? ""));
  }

  // Ein offenes Stück setzt auch ein erledigtes voraus, aus dem ein Pfeil zu einem seiner Lernziele führt.
  const vornVon = new Map(alt.vorn.flatMap((p) => p.lernziele.map((l) => [l.id, neuNr.get(p.nr) ?? 0] as const)));
  const wiederverwendet = [...alt.offen].sort((a, b) => (a.status === "laeuft" ? -1 : b.status === "laeuft" ? 1 : a.nr - b.nr));
  for (const [i, st] of stuecke.entries()) {
    const nr = ab + i;
    const ausVorn = themenplan.pfeile.flatMap((p) => (st.lernziele.includes(p.nach) && vornVon.has(p.von) ? [vornVon.get(p.von) ?? 0] : []));
    const werte = {
      nr,
      name: st.name,
      status: i === 0 ? ("laeuft" as const) : ("offen" as const),
      voraussetzungen: [...new Set([...ausVorn, ...st.voraussetzungen.map((v) => v + ab - 1)])].sort((a, b) => a - b),
      gruppeId: st.gruppe,
    };
    const zeile = wiederverwendet[i];
    let id = zeile ? (idVonNr.get(zeile.nr) ?? "") : "";
    if (zeile) {
      await tx.update(schritt).set(werte).where(eq(schritt.id, id));
      await tx.delete(schrittLernziel).where(eq(schrittLernziel.schrittId, id));
    } else {
      const [neu] = await tx.insert(schritt).values({ personId, sessionId, ...werte }).returning({ id: schritt.id });
      if (!neu) throw new Error("Schritt nicht gespeichert");
      id = neu.id;
    }
    await tx.insert(schrittLernziel).values(st.lernziele.map((lernzielId, stelle) => ({ personId, schrittId: id, lernzielId, stelle })));
  }
  const uebrig = wiederverwendet.slice(stuecke.length).map((p) => idVonNr.get(p.nr) ?? "");
  if (uebrig.length > 0) await tx.delete(schritt).where(inArray(schritt.id, uebrig));
}

/** Ticket 377: Die Pfeile einer Session ohne Thema. `null`: Die Session fehlt oder hat ein Thema, dann gilt dessen Plan. */
async function sessionPfeile(tx: AppDb, sessionId: string): Promise<SessionPfeile | null> {
  const [s] = await tx.select({ themaId: session.themaId, pfeile: session.lernzielPfeile }).from(session).where(eq(session.id, sessionId));
  if (!s || s.themaId !== null) return null;
  const ziele = await lernzieleLesen(tx, { sessionId });
  const da = new Set(ziele.map((z) => z.id));
  return { pfeile: s.pfeile.filter((p) => da.has(p.von) && da.has(p.nach)), ziele };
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

