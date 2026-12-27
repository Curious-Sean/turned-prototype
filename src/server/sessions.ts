import { Hono } from "hono";
import { and, asc, count, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { anweisungenLesen } from "./anweisungen";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import {
  aktivitaet,
  lernziel,
  dokument,
  nacherzaehlung,
  ordner,
  schritt,
  schrittLernziel,
  session,
  sessionDokument,
  sessionLernziel,
  thema,
} from "./db/schema";
import { sessionHerausziehen, sessionInsThema, sessionUmziehen, umzugLesen } from "./session-umzug";
import { insThemaUebergeben, materialGeben, waehlbareDokumente } from "./dokumente/besitz";
import { idAusPfad, type Angemeldet, eingabeLesen, idPflicht } from "./http";
import { sessionInPapierkorbLegen, sessionUmfang } from "./papierkorb";
import { startlage } from "../shared/einlesestand";
import {
  sessionAnpassenSchema,
  sessionLoeschenWahlSchema,
  sessionOffen,
  sessionStartenSchema,
  sessionUmbenennenSchema,
  sessionZuordnenSchema,
  startregler,
  type Fehler,
  type FuerThema,
  type Materialtreue,
  type PlanSchritt,
  type Session,
  type SessionKurz,
  type SessionUmfang,
  type SessionUmzug,
  type Stand,
  type ThemenSession,
} from "../shared/schemas";

/** Die drei Felder, die eine Session dem Thema als Startwert gibt (Ticket 87). */
const STARTWERTE = ["weglassen", "tiefenfilter", "materialtreue"] as const;
type Startwerte = Partial<{ weglassen: string; tiefenfilter: string; materialtreue: Materialtreue }>;

// "Session starten", siehe 03-lernablauf.md: Die Person wählt Thema, Material, Lernziele und Einstellungen. Der Server
// speichert sie als Session. Den Plan schneidet Turny danach, siehe plan.ts.

/** Name der Session wie im Mockup: der Schwerpunkt, sonst das erste Lernziel, mit grossem Anfangsbuchstaben. */
function sessionName(schwerpunkt: string, ersterWortlaut: string | undefined): string {
  const name = schwerpunkt || ersterWortlaut || "";
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** Der Plan einer Session aus ihren Schritten, oder null, solange Turny ihn nicht geschnitten hat. */
async function planLesen(tx: AppDb, sessionId: string, zielIds: Set<string>): Promise<PlanSchritt[] | null> {
  const schritte = await tx.select().from(schritt).where(eq(schritt.sessionId, sessionId)).orderBy(asc(schritt.nr));
  if (schritte.length === 0) return null;
  const zuordnung = await tx
    .select({ schrittId: schrittLernziel.schrittId, id: lernziel.id, nr: lernziel.nr, wortlaut: lernziel.wortlaut })
    .from(schrittLernziel)
    .innerJoin(lernziel, eq(lernziel.id, schrittLernziel.lernzielId))
    .where(
      inArray(
        schrittLernziel.schrittId,
        schritte.map((s) => s.id),
      ),
    )
    .orderBy(asc(schrittLernziel.stelle), asc(lernziel.nr));
  return schritte.map((s) => ({
    nr: s.nr,
    name: s.name,
    status: s.status,
    voraussetzungen: s.voraussetzungen,
    gruppe: s.gruppeId,
    lernziele: zuordnung
      .filter((z) => z.schrittId === s.id)
      .map((z) => ({ id: z.id, kurznummer: `L${String(z.nr)}`, wortlaut: z.wortlaut, grundlage: !zielIds.has(z.id) })),
  }));
}

/** Eine Session, wie `tx` sie sieht, oder null. */
export async function sessionLesen(tx: AppDb, sessionId: string): Promise<Session | null> {
  const [s] = await tx.select().from(session).where(eq(session.id, sessionId));
  if (!s) return null;
  const ziele = await tx
    .select({ id: sessionLernziel.lernzielId, wortlaut: lernziel.wortlaut })
    .from(sessionLernziel)
    .innerJoin(lernziel, eq(lernziel.id, sessionLernziel.lernzielId))
    .where(eq(sessionLernziel.sessionId, sessionId))
    .orderBy(asc(lernziel.nr));
  const dokumente = await tx
    .select({ id: sessionDokument.dokumentId })
    .from(sessionDokument)
    .where(eq(sessionDokument.sessionId, sessionId));
  const material = (
    await tx
      .select({ dateiname: dokument.dateiname })
      .from(sessionDokument)
      .innerJoin(dokument, eq(dokument.id, sessionDokument.dokumentId))
      .where(and(eq(sessionDokument.sessionId, sessionId), ne(sessionDokument.zustand, "entfernt"), isNull(dokument.geloeschtAm)))
      .orderBy(asc(sessionDokument.nr))
  ).map((d) => d.dateiname);
  const lernzielIds = ziele.map((z) => z.id);
  return {
    id: s.id,
    themaId: s.themaId,
    name: s.name,
    dokumentIds: dokumente.map((d) => d.id),
    lernzielIds,
    schwerpunkt: s.schwerpunkt,
    vorwissen: s.vorwissen,
    fokus: s.fokus,
    tiefe: s.tiefe,
    abfrageAbstand: s.abfrageAbstand,
    weglassen: s.weglassen,
    tiefenfilter: s.tiefenfilter,
    materialtreue: s.materialtreue,
    regler: s.regler,
    status: s.status,
    plan: await planLesen(tx, sessionId, new Set(lernzielIds)),
    planmodus: s.planmodus,
    planStand: s.planStand,
    planAn: s.planAn,
    abrufMaterial: material.length === 0 ? null : { titel: (material[0] as string).replace(/\.[^./]+$/, ""), weitere: material.length - 1 },
  };
}

/**
 * Ticket 87: Die Werte mit Häkchen "Für alle Sessions dieses Themas" werden Startwerte des Themas. Laufende und frühere
 * Sessions behalten ihre eigenen Werte, denn jede Session speichert sie selbst.
 */
async function startwerteSetzen(tx: AppDb, themaId: string, werte: Startwerte, fuerThema: FuerThema): Promise<void> {
  const aenderung = Object.fromEntries(STARTWERTE.filter((feld) => fuerThema[feld] && werte[feld] !== undefined).map((feld) => [feld, werte[feld]]));
  if (Object.keys(aenderung).length > 0) await tx.update(thema).set(aenderung).where(eq(thema.id, themaId));
}

/**
 * Ticket 167: die Sessions eines Themas für die Themenseite, älteste zuerst wie im Mockup, oder null, wenn `tx` das Thema
 * nicht sieht. Die Stände sind die heutigen Stände der Lernziele, die die Person für die Session gewählt hat.
 */
async function themenSessionsLesen(tx: AppDb, themaId: string): Promise<ThemenSession[] | null> {
  const [t] = await tx.select({ id: thema.id }).from(thema).where(eq(thema.id, themaId));
  if (!t) return null;
  const sessions = await tx
    .select({
      id: session.id,
      name: session.name,
      status: session.status,
      datum: sql<string>`to_char(${session.angelegtAm}, 'YYYY-MM-DD')`,
    })
    .from(session)
    .where(eq(session.themaId, themaId))
    .orderBy(asc(session.angelegtAm), asc(session.id));
  const ergebnis: ThemenSession[] = [];
  for (const s of sessions) {
    const [minuten] = await tx.select({ n: count() }).from(aktivitaet).where(eq(aktivitaet.sessionId, s.id));
    const schritte = await tx
      .select({ name: schritt.name, status: schritt.status })
      .from(schritt)
      .where(eq(schritt.sessionId, s.id))
      .orderBy(asc(schritt.nr));
    const ziele = await tx
      .select({ stand: lernziel.stand })
      .from(sessionLernziel)
      .innerJoin(lernziel, eq(lernziel.id, sessionLernziel.lernzielId))
      .where(eq(sessionLernziel.sessionId, s.id));
    const staende: Partial<Record<Stand, number>> = {};
    for (const z of ziele) staende[z.stand] = (staende[z.stand] ?? 0) + 1;
    const offen = sessionOffen(s.status);
    const [n] = offen
      ? []
      : await tx
          .select({ text: nacherzaehlung.text, skizzeId: nacherzaehlung.skizzeId })
          .from(nacherzaehlung)
          .where(eq(nacherzaehlung.sessionId, s.id))
          .orderBy(desc(nacherzaehlung.zeitpunkt))
          .limit(1);
    ergebnis.push({
      id: s.id,
      name: s.name,
      datum: s.datum,
      minuten: minuten?.n ?? 0,
      schritteErledigt: schritte.filter((x) => x.status === "erledigt").length,
      schritte: schritte.map((x) => x.name),
      staende,
      offen,
      // Wie beim Wiederholen: offen, solange keine Nacherzählung mit Text oder Skizze vorliegt.
      nacherzaehlungOffen: !offen && (!n || (n.text === null && n.skizzeId === null)),
    });
  }
  return ergebnis;
}

/** HTTP-Status der Fehler beim Start. Alle anderen sind 400. */
const FEHLERSTATUS: Partial<Record<Fehler["code"], 404 | 409 | 422>> = {
  nicht_gefunden: 404,
  material_wird_eingelesen: 409,
  bereits_erledigt: 409,
  zu_viele_seiten: 422,
};

/** Wege zu den Sessions einer Person. */
export function sessionRouten({ db }: { db: Datenbank }) {
  const routen = new Hono<Angemeldet>();

  // Speichert die Felder von "Neue Session". Lernziele und Dokumente müssen zum gewählten Thema gehören, die Dokumente
  // eingelesen sein (Ticket 67) und zusammen höchstens 200 Seiten haben (Ticket 74). Ohne Thema nimmt die Session
  // Dokumente unter "Nicht zugeordnet" oder direkt in einem Ordner, die danach ihr gehören (Tickets 68, 81 und 191), und
  // eigene Lernziele (Ticket 294).
  routen.post("/sessions", async (c) => {
    const { personId } = c.var;
    const eingabe = await eingabeLesen(c, sessionStartenSchema);
    const e = eingabe;
    const lernzielIds = [...new Set(e.lernzielIds)];
    const dokumentIds = [...new Set(e.dokumentIds)];
    const ergebnis = await alsPerson(db, personId, async (tx): Promise<Session | Fehler> => {
      const [t] = e.themaId === null ? [] : await tx.select().from(thema).where(eq(thema.id, e.themaId));
      if (e.themaId !== null && !t) return { code: "nicht_gefunden" };
      const ziele = t
        ? await tx
            .select({ id: lernziel.id, wortlaut: lernziel.wortlaut })
            .from(lernziel)
            .where(and(eq(lernziel.themaId, t.id), inArray(lernziel.id, lernzielIds)))
            .orderBy(asc(lernziel.nr))
        : [];
      const dokumente = await waehlbareDokumente(tx, e.themaId, dokumentIds);
      if (ziele.length !== lernzielIds.length || dokumente.length !== dokumentIds.length) {
        return { code: "ungueltige_eingabe" };
      }
      const lage = startlage(dokumente);
      if (lage.gescheitert.length > 0) return { code: "ungueltige_eingabe" };
      if (lage.wartet.length > 0) return { code: "material_wird_eingelesen" };
      if (lage.zuVieleSeiten) return { code: "zu_viele_seiten" };
      // Ohne Material erklärt Turny aus allgemeinem Wissen, die Materialtreue ist dann flexibel und keine Wahl der
      // Person. Mit Material gilt die gewählte, sonst die des Themas, sonst der Standard "strikt" (Glossar, Materialtreue).
      const mitMaterial = dokumente.length > 0;
      const werte: { weglassen: string; tiefenfilter: string; materialtreue: Materialtreue } = {
        weglassen: e.weglassen ?? t?.weglassen ?? "",
        tiefenfilter: e.tiefenfilter ?? t?.tiefenfilter ?? "",
        materialtreue: mitMaterial ? (e.materialtreue ?? t?.materialtreue ?? "strikt") : "flexibel",
      };
      const fuerThema = { ...e.fuerThema, materialtreue: e.fuerThema.materialtreue && mitMaterial };
      if (t) await startwerteSetzen(tx, t.id, werte, fuerThema);
      const [neu] = await tx
        .insert(session)
        .values({
          personId,
          themaId: e.themaId,
          name: sessionName(e.schwerpunkt, ziele[0]?.wortlaut ?? e.neueLernziele[0]?.wortlaut),
          schwerpunkt: e.schwerpunkt,
          vorwissen: e.vorwissen,
          fokus: e.fokus,
          tiefe: e.tiefe,
          abfrageAbstand: e.abfrageAbstand,
          ...werte,
          ...(t ? {} : { exaktWerte: e.exaktWerte, exaktVorschlaege: e.exaktVorschlaege }),
          fuerThema,
          regler: e.regler ?? startregler(e.fokus),
          // Ticket 531: Eine Änderung an Turnys Anweisungen gilt ab der nächsten Session.
          anweisungen: await anweisungenLesen(tx),
        })
        .returning({ id: session.id });
      if (!neu) throw new Error("Session nicht angelegt");
      // Ticket 294, ADR 0011: Ohne Thema gehören die neuen Lernziele der Session, L1 bis Ln, und sind ihre Ziele. Ticket
      // 401: Ihre Grundlagen werden Pfeile im Plan der Session (Ticket 377).
      const angelegt =
        e.neueLernziele.length === 0
          ? []
          : await tx
              .insert(lernziel)
              .values(
                e.neueLernziele.map((l, stelle) => ({
                  personId,
                  sessionId: neu.id,
                  nr: stelle + 1,
                  wortlaut: l.wortlaut,
                  denkstufe: l.denkstufe,
                  erkennbarAn: l.erkennbarAn,
                  ...(l.prioritaet ? { prioritaet: l.prioritaet } : {}),
                  ...(l.aufgabe === undefined ? {} : { aufgabe: l.aufgabe }),
                })),
              )
              .returning({ id: lernziel.id, nr: lernziel.nr });
      // Die Stelle in `neueLernziele` ist die Kurznummer minus 1.
      const idVon = new Map(angelegt.map((l) => [l.nr - 1, l.id]));
      const pfeile = e.neueLernziele.flatMap((l, stelle) =>
        l.grundlagen.flatMap((g) => {
          const [von, nach] = [idVon.get(g), idVon.get(stelle)];
          return von !== undefined && nach !== undefined && von !== nach ? [{ von, nach }] : [];
        }),
      );
      if (pfeile.length > 0) await tx.update(session).set({ lernzielPfeile: pfeile }).where(eq(session.id, neu.id));
      const zielIds = [...lernzielIds, ...angelegt.map((l) => l.id)];
      if (zielIds.length > 0) {
        await tx.insert(sessionLernziel).values(zielIds.map((lernzielId) => ({ personId, sessionId: neu.id, lernzielId })));
      }
      await materialGeben(tx, personId, neu.id, e.themaId, dokumentIds);
      const gelesen = await sessionLesen(tx, neu.id);
      if (!gelesen) throw new Error("Session nicht lesbar");
      return gelesen;
    });
    if ("code" in ergebnis) return c.json<Fehler>(ergebnis, FEHLERSTATUS[ergebnis.code] ?? 400);
    return c.json<Session>(ergebnis, 201);
  });

  // Ordnet eine Session ohne Thema einem Thema zu, siehe 02-datenmodell.md, "Ordnung". Ihre Dokumente gehen samt
  // Markierungen und Notizen in das Thema über (Ticket 68), ihre Werte mit Häkchen in leere Startwerte (Ticket 87).
  // Eine Session mit Thema zieht nur mit `bestaetigt` um, siehe `session-umzug.ts` (Ticket 221).
  routen.patch("/sessions/:id", async (c) => {
    const sessionId = idPflicht(c);
    const { themaId, ordnerId, bestaetigt } = await eingabeLesen(c, sessionZuordnenSchema);
    const ergebnis = await alsPerson(db, c.var.personId, async (tx): Promise<Session | Fehler> => {
      const [s] = await tx.select().from(session).where(eq(session.id, sessionId)).for("update");
      // Ticket 268: `themaId` null zieht die Session auf die oberste Ebene, ihre Lernziele gehören danach ihr.
      // Ticket 340: mit `ordnerId` in diesen Ordner. Eine Session mit Thema verlässt es dabei, nur nach Bestätigung.
      if (themaId === null) {
        if (!s) return { code: "nicht_gefunden" };
        if (s.themaId === null) {
          if (s.ordnerId === ordnerId) return { code: "bereits_erledigt" };
          if (ordnerId !== null && (await tx.select({ id: ordner.id }).from(ordner).where(eq(ordner.id, ordnerId))).length === 0)
            return { code: "nicht_gefunden" };
          await tx.update(session).set({ ordnerId }).where(eq(session.id, sessionId));
          return (await sessionLesen(tx, sessionId)) ?? { code: "nicht_gefunden" };
        }
        if (!bestaetigt) return { code: "bereits_erledigt" };
        if (ordnerId !== null && (await tx.select({ id: ordner.id }).from(ordner).where(eq(ordner.id, ordnerId))).length === 0)
          return { code: "nicht_gefunden" };
        await sessionHerausziehen(tx, c.var.personId, { id: s.id, themaId: s.themaId });
        await tx.update(session).set({ ordnerId }).where(eq(session.id, sessionId));
        return (await sessionLesen(tx, sessionId)) ?? { code: "nicht_gefunden" };
      }
      if (s?.themaId && s.themaId !== themaId && bestaetigt) {
        if (!(await sessionUmziehen(tx, c.var.personId, { id: s.id, themaId: s.themaId }, themaId))) return { code: "nicht_gefunden" };
        return (await sessionLesen(tx, sessionId)) ?? { code: "nicht_gefunden" };
      }
      const [t] = await tx.select().from(thema).where(eq(thema.id, themaId)).for("update");
      if (!s || !t) return { code: "nicht_gefunden" };
      if (s.themaId !== null) return { code: "bereits_erledigt" };
      // Ticket 340: In ein Thema verlässt die Session ihren Ordner.
      await tx.update(session).set({ themaId, ordnerId: null }).where(eq(session.id, sessionId));
      // Ticket 87: Werte mit Häkchen gehen ans Thema, aber nur in Felder, für die es noch keinen Wert hat.
      const leer = { weglassen: t.weglassen === "", tiefenfilter: t.tiefenfilter === "", materialtreue: t.materialtreue === null };
      await startwerteSetzen(tx, themaId, s, {
        weglassen: s.fuerThema.weglassen && leer.weglassen,
        tiefenfilter: s.fuerThema.tiefenfilter && leer.tiefenfilter,
        materialtreue: s.fuerThema.materialtreue && leer.materialtreue,
      });
      await insThemaUebergeben(tx, sessionId, themaId);
      await sessionInsThema(tx, c.var.personId, sessionId, themaId);
      const gelesen = await sessionLesen(tx, sessionId);
      if (!gelesen) throw new Error("Session nicht lesbar");
      return gelesen;
    });
    if ("code" in ergebnis) return c.json<Fehler>(ergebnis, FEHLERSTATUS[ergebnis.code] ?? 400);
    return c.json<Session>(ergebnis);
  });

  // Ticket 407: Die Person benennt die Session von Hand um. Der Name gilt danach als gesetzt, Turnys kurzer Name aus dem
  // Plan (Ticket 404) überschreibt ihn nie.
  routen.patch("/sessions/:id/name", async (c) => {
    const sessionId = idPflicht(c);
    const eingabe = await eingabeLesen(c, sessionUmbenennenSchema);
    const ergebnis = await alsPerson(db, c.var.personId, async (tx): Promise<Session | Fehler> => {
      const [s] = await tx.select({ id: session.id }).from(session).where(eq(session.id, sessionId)).for("update");
      if (!s) return { code: "nicht_gefunden" };
      await tx.update(session).set({ name: eingabe.name, nameVonHand: true }).where(eq(session.id, sessionId));
      return (await sessionLesen(tx, sessionId)) ?? { code: "nicht_gefunden" };
    });
    if ("code" in ergebnis) return c.json<Fehler>(ergebnis, FEHLERSTATUS[ergebnis.code] ?? 400);
    return c.json<Session>(ergebnis);
  });

  // "Anpassen" während der Session: Fokus, Tiefe, Abfrage-Abstand, Regler, Materialtreue, Weglassen und Tiefenfilter,
  // die letzten drei mit Häkchen "Für alle Sessions dieses Themas" (Ticket 87). Turny liest sie bei jedem Turn neu. Ohne Material erklärt Turny aus Modellwissen, die Materialtreue bleibt dann flexibel (03-lernablauf.md).
  routen.patch("/sessions/:id/einstellungen", async (c) => {
    const sessionId = idPflicht(c);
    const { fuerThema: haekchen, ...werte } = await eingabeLesen(c, sessionAnpassenSchema);
    const neu = await alsPerson(db, c.var.personId, async (tx): Promise<Session | Fehler> => {
      const vorher = await sessionLesen(tx, sessionId);
      if (!vorher) return { code: "nicht_gefunden" };
      const mitMaterial = vorher.dokumentIds.length > 0;
      if (werte.materialtreue && werte.materialtreue !== "flexibel" && !mitMaterial) return { code: "ungueltige_eingabe" };
      // Ohne Material ist die Materialtreue keine Wahl der Person und geht nicht ans Thema.
      const fuerThema = { ...haekchen, materialtreue: haekchen.materialtreue && mitMaterial };
      if (vorher.themaId) {
        // Nur was die Person hier ändert, wird Startwert: Ein unveränderter Wert soll keinen Startwert überschreiben,
        // den eine spätere Session gesetzt hat.
        const geaendert = Object.fromEntries(STARTWERTE.filter((feld) => werte[feld] !== undefined && werte[feld] !== vorher[feld]).map((feld) => [feld, werte[feld]]));
        await startwerteSetzen(tx, vorher.themaId, geaendert, fuerThema);
      }
      await tx.update(session).set({ ...werte, fuerThema }).where(eq(session.id, sessionId));
      return (await sessionLesen(tx, sessionId)) ?? { code: "nicht_gefunden" };
    });
    if ("code" in neu) return c.json<Fehler>(neu, neu.code === "nicht_gefunden" ? 404 : 400);
    return c.json<Session>(neu);
  });

  // Ticket 27: Unterbrechen und Weitermachen (03-lernablauf.md, "Ablauf einer Session" Punkt 5). Die Session bleibt offen,
  // ihr Plan und die offene Frage bleiben, wie sie sind. Eine abgeschlossene Session geht nicht mehr weiter.
  for (const [weg, von, nach] of [
    ["unterbrechen", "laeuft", "unterbrochen"],
    ["weitermachen", "unterbrochen", "laeuft"],
  ] as const) {
    routen.post(`/sessions/:id/${weg}`, async (c) => {
      const sessionId = idPflicht(c);
      const ergebnis = await alsPerson(db, c.var.personId, async (tx): Promise<Fehler | null> => {
        const [s] = await tx.select({ status: session.status }).from(session).where(eq(session.id, sessionId)).for("update");
        if (!s) return { code: "nicht_gefunden" };
        if (s.status === nach) return null;
        if (s.status !== von) return { code: "bereits_erledigt" };
        await tx.update(session).set({ status: nach }).where(eq(session.id, sessionId));
        return null;
      });
      if (ergebnis) return c.json<Fehler>(ergebnis, FEHLERSTATUS[ergebnis.code] ?? 400);
      return c.body(null, 204);
    });
  }

  // Die offenen Sessions der Person, neueste zuerst. Ihnen gibt die Person Material unter "Nicht zugeordnet" (Ticket 81).
  // Ticket 27: Mit Status, die unterbrochenen stehen auf Heute unter "Weitermachen".
  routen.get("/sessions", async (c) => {
    const alle = await alsPerson(db, c.var.personId, (tx) =>
      tx
        .select({ id: session.id, themaId: session.themaId, name: session.name, status: session.status })
        .from(session)
        .orderBy(desc(session.angelegtAm), desc(session.id)),
    );
    return c.json<SessionKurz[]>(alle.filter((s) => sessionOffen(s.status)).map(({ id, themaId, name, status }) => ({ id, themaId, name, status })));
  });

  routen.get("/themen/:id/sessions", async (c) => {
    const themaId = idAusPfad(c);
    const liste = themaId === null ? null : await alsPerson(db, c.var.personId, (tx) => themenSessionsLesen(tx, themaId));
    return liste ? c.json<ThemenSession[]>(liste) : c.json<Fehler>({ code: "nicht_gefunden" }, 404);
  });

  routen.get("/sessions/:id", async (c) => {
    const sessionId = idPflicht(c);
    const s = await alsPerson(db, c.var.personId, (tx) => sessionLesen(tx, sessionId));
    if (!s) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Session>(s);
  });

  // Ticket 198: legt die Session mit dem Gewählten in den Papierkorb. Die Warnung mit Abbrechen zeigt die Oberfläche vorher.
  routen.delete("/sessions/:id", async (c) => {
    const id = idAusPfad(c);
    const wahl = sessionLoeschenWahlSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!wahl.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const gelegt = id !== null && (await alsPerson(db, c.var.personId, (tx) => sessionInPapierkorbLegen(tx, id, wahl.data)));
    return gelegt ? c.body(null, 204) : c.json<Fehler>({ code: "nicht_gefunden" }, 404);
  });

  // Ticket 221: was beim Verschieben in ein anderes Thema mitgeht, für die Meldung davor. Mit `?nach=oben` für die
  // oberste Ebene (Ticket 268).
  routen.get("/sessions/:id/umzug", async (c) => {
    const id = idAusPfad(c);
    const nachOben = c.req.query("nach") === "oben";
    const umzug = id === null ? null : await alsPerson(db, c.var.personId, (tx) => umzugLesen(tx, id, nachOben));
    return umzug ? c.json<SessionUmzug>(umzug) : c.json<Fehler>({ code: "nicht_gefunden" }, 404);
  });

  routen.get("/sessions/:id/umfang", async (c) => {
    const id = idAusPfad(c);
    const umfang = id === null ? null : await alsPerson(db, c.var.personId, (tx) => sessionUmfang(tx, id));
    return umfang ? c.json<SessionUmfang>(umfang) : c.json<Fehler>({ code: "nicht_gefunden" }, 404);
  });

  return routen;
}
