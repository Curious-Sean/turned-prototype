import { Hono } from "hono";
import { and, asc, eq, isNotNull, max } from "drizzle-orm";
import { z } from "zod";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { konzept, lernziel, person, schritt, schrittLernziel, session, thema, versuch } from "./db/schema";
import { KeinSchluessel, KostenlimitErreicht, type Auftrag, type Gateway } from "./gateway";
import { fehlvorstellungZuerst } from "./hinweise";
import { idAusPfad, type Angemeldet } from "./http";
import { rahmenZumThema } from "./lernziele";
import { grundlagenIm, themenplanLesen, turnyPlantEin } from "./themenplan";
import { sessionLesen } from "./sessions";
import { ART_SPALTEN, REGELN_FUER_ALLE, rahmenDerPerson, SACHLICH, type TurnysArt } from "./turny";
import { denkstufeSchema, type Fehler, type Lernziel, type Lernzielplan, type Session, type Sprache, type Stand } from "../shared/schemas";

// Schritt 1 einer Session, siehe 03-lernablauf.md, "Ablauf einer Session": Turny schneidet die Lernziele in Schritte
// und ordnet sie nach Voraussetzungen. Fehlt eine Voraussetzung, nimmt Turny sie als Grundlage auf. Der Code prüft
// die Form, speichert neue Grundlagen als Lernziele des Themas und den Plan als Schritte.

/** Ohne Hilfe später gekonnt: Ein Lernziel mit diesem Stand braucht keine Wiederholung als Grundlage. Ticket 84: "Ohne Hilfe sofort" sitzt nicht. */
const SITZT: Stand[] = ["unaided", "selbst"];

/** Regeln für den Plan. Stehen mit den Regeln für alle im ersten Block, gleich für alle Personen. */
const PLAN_REGELN = `Auftrag: Plan der Session.
Wozu: Turny lehrt die Session Schritt für Schritt entlang deines Plans und fragt nach den Schritten ab. Die Person sieht den Plan als Graph: ein Kasten pro Schritt mit Name und Kurznummern, ein Pfeil von jeder Voraussetzung zum Schritt, der auf ihr aufbaut.

Ein Schritt ist eine Einheit, die die Person am Stück lernt. Seine Felder:
- "name": worum es im Schritt geht, höchstens 6 Wörter, etwa "Wie ACE-Hemmer wirken".
- "lernziele": die Kurznummern, die der Schritt trägt, etwa ["L2","G1"].
- "voraussetzungen": die Nummern früherer Schritte, auf denen dieser aufbaut, gezählt ab 1.

Eine Grundlage ist ein Lernziel, das kein Ziel der Session ist, das die Ziele aber voraussetzen. Grundlagen kommen aus zwei Quellen:
- Die Nachricht nennt unter "Grundlagen, die noch nicht sitzen" Lernziele des Themas. Jede davon gehört in den Plan.
- Setzt ein Ziel etwas voraus, das kein Lernziel des Themas abdeckt und das die Person laut Hintergrund noch nicht sicher kann, legst du es unter "neueGrundlagen" an: Kurznummer "kurz" als G1, G2 und so weiter, "wortlaut", "denkstufe" und "erkennbarAn" wie bei einem Lernziel, und unter "fuer" die Kurznummern, die es voraussetzen.

Die Einstellungen der Session stehen in der Nachricht:
- Schwerpunkt: was die Person in dieser Session besonders will. Richte Namen und Reihenfolge daran aus.
- Tiefe: Überblick heisst wenige grosse Schritte, Detail feinere Schritte.
- Weglassen: was nicht drankommt. Daraus wird kein Schritt.
- Tiefenfilter: eine Frage, an der du jedes Detail prüfst. Ein Detail, bei dem die Antwort nein ist, bekommt keinen eigenen Schritt.
Ohne Thema gibt es keine Lernziele. Dann schneidest du den Schwerpunkt in Schritte, "lernziele" und "neueGrundlagen" bleiben leer.

Die Person und du teilt euch einen Plan des Themas. Seine Reihenfolge steht in der Nachricht unter "Reihenfolge im Plan des Themas", seine Grundlagen stehen bei jedem Lernziel unter "baut auf".

So gehst du vor:
1. Ordne Ziele und Grundlagen in der Reihenfolge des Plans des Themas. Eine neue Grundlage steht vor dem Schritt, der auf ihr aufbaut.
2. Fasse Lernziele, die im Plan des Themas nebeneinander stehen und denselben Zusammenhang behandeln, zu einem Schritt zusammen.
3. Gib jedem Schritt die Nummern der früheren Schritte, die er voraussetzt.

Fertig ist der Plan, wenn jedes Ziel der Session, jede genannte Grundlage und jede neue Grundlage in genau einem Schritt steht und jeder Schritt nur auf frühere Schritte aufbaut.

Der Code liest deine Antwort als JSON. Antworte nur mit JSON ohne Codeblock, in dieser Form:
{"neueGrundlagen":[{"kurz":"G1","wortlaut":"...","denkstufe":"understand","erkennbarAn":"...","fuer":["L2"]}],"schritte":[{"name":"...","lernziele":["G1","L2"],"voraussetzungen":[1]}]}`;

export const TIEFE_TEXT: Record<Session["tiefe"], string> = { ueberblick: "Überblick", standard: "Standard", detail: "Detail" };
export const VORWISSEN_TEXT: Record<Session["vorwissen"], string> = {
  erstes_lernen: "erstes Lernen",
  wiederholen: "Wiederholen",
  vor_pruefung: "kurz vor der Prüfung",
};
export const FOKUS_TEXT: Record<Session["fokus"], string> = { verstehen: "Verstehen", anwenden: "Anwenden" };

/** Was der Plan und der Ablauf eines Schritts über die Session wissen. */
export interface Lage {
  session: Session;
  sprache: Sprache;
  hintergrundPerson: string;
  /** Ticket 90: Turnys Art aus den Einstellungen, Teil des Rahmens der Person. */
  art: TurnysArt;
  thema: typeof thema.$inferSelect | null;
  /** Alle Lernziele des Themas, leer ohne Thema. */
  lernziele: Lernziel[];
  /** Ticket 218: der gemeinsame Plan des Themas, `null` ohne Thema. Die Grundlagen der Lernziele stammen daraus. */
  themenplan: Lernzielplan | null;
  /** Ticket 27: wann die Person "Abschliessen" bestätigte oder der letzte Schritt endete. null davor. */
  abschliessenAm: Date | null;
}

export async function lageLesen(tx: AppDb, personId: string, sessionId: string): Promise<Lage | null> {
  const s = await sessionLesen(tx, sessionId);
  if (!s) return null;
  const [p] = await tx
    .select({ sprache: person.sprache, hintergrund: person.hintergrund, ...ART_SPALTEN })
    .from(person)
    .where(eq(person.id, personId));
  const [t] =
    s.themaId === null
      ? []
      : await tx.select().from(thema).where(eq(thema.id, s.themaId));
  const [ab] = await tx
    .select({ am: session.abschliessenAm })
    .from(session)
    .where(eq(session.id, sessionId));
  const zeilen = t
    ? await tx
        .select()
        .from(lernziel)
        .where(eq(lernziel.themaId, t.id))
        .orderBy(asc(lernziel.nr))
    : [];
  const themenplan = t ? (await themenplanLesen(tx, t.id)).plan : null;
  const grundlagen = themenplan ? grundlagenIm(themenplan) : new Map<string, string[]>();
  const nrVon = new Map(zeilen.map((z) => [z.id, z.nr]));
  return {
    session: s,
    sprache: p?.sprache ?? "de",
    hintergrundPerson: p?.hintergrund ?? "",
    art: p ?? SACHLICH,
    abschliessenAm: ab?.am ?? null,
    thema: t ?? null,
    themenplan,
    lernziele: zeilen.map((z) => ({
      id: z.id,
      kurznummer: `L${String(z.nr)}`,
      wortlaut: z.wortlaut,
      denkstufe: z.denkstufe,
      erkennbarAn: z.erkennbarAn,
      prioritaet: z.prioritaet,
      stand: z.stand,
      ausKontextEntfernt: z.ausKontextEntfernt,
      aufgabe: z.aufgabe,
      grundlagen: [...(grundlagen.get(z.id) ?? [])].sort((a, b) => (nrVon.get(a) ?? 0) - (nrVon.get(b) ?? 0)),
    })),
  };
}

/** Die Grundlagen der Ziele, auch über mehrere Stufen, die noch nicht ohne Hilfe sitzen. In Reihenfolge der Kurznummer. */
function offeneGrundlagen(lage: Lage): Lernziel[] {
  const nachId = new Map(lage.lernziele.map((l) => [l.id, l]));
  const ziele = new Set(lage.session.lernzielIds);
  const gefunden = new Set<string>();
  const offen = [...ziele];
  for (let id = offen.pop(); id !== undefined; id = offen.pop()) {
    for (const g of nachId.get(id)?.grundlagen ?? []) {
      if (ziele.has(g) || gefunden.has(g)) continue;
      gefunden.add(g);
      offen.push(g);
    }
  }
  return lage.lernziele.filter((l) => gefunden.has(l.id) && !SITZT.includes(l.stand));
}

/** Ein Lernziel als Zeile für die Nachricht. */
function zeile(l: Lernziel, kurznummerVon: Map<string, string>): string {
  const grundlagen = l.grundlagen.map((g) => kurznummerVon.get(g)).filter((k) => k !== undefined);
  return `${l.kurznummer} (${l.denkstufe}, Stand ${l.stand}${grundlagen.length > 0 ? `, baut auf ${grundlagen.join(" ")}` : ""}): ${l.wortlaut}`;
}

/**
 * Rahmen der Person mit dem Rahmen des Themas. Ohne Thema nur Sprache, Hintergrund und die Werte der Session.
 * Weglassen, Tiefenfilter und Materialtreue sind die der Session: Die Person ändert sie unter "Anpassen" (Tickets 18
 * und 87).
 */
export function rahmenDerSession(lage: Lage): string {
  const { weglassen, tiefenfilter, materialtreue } = lage.session;
  const leerOder = (text: string) => (text === "" ? "(leer)" : text);
  return lage.thema
    ? rahmenZumThema(lage.sprache, lage.hintergrundPerson, lage.art, lage.thema, { weglassen, tiefenfilter, materialtreue })
    : [
        rahmenDerPerson(lage.sprache, lage.art),
        `Hintergrund der Person: ${leerOder(lage.hintergrundPerson)}`,
        "Thema: (ohne Thema)",
        `Weglassen: ${leerOder(weglassen)}`,
        `Tiefenfilter: ${leerOder(tiefenfilter)}`,
        `Materialtreue: ${materialtreue}`,
      ].join("\n");
}

/**
 * Ticket 218: Die Lernziele mit Schritt im Plan des Themas, in dessen Reihenfolge. Lernziele in der Zwischenablage
 * fehlen, sie haben keinen Platz.
 */
export function reihenfolgeZeile(lage: Lage): string {
  const schritte = lage.themenplan?.schritte ?? {};
  const geplant = lage.lernziele
    .filter((l) => !l.ausKontextEntfernt && (schritte[l.id] ?? null) !== null)
    .sort((a, b) => (schritte[a.id] ?? 0) - (schritte[b.id] ?? 0));
  return `Reihenfolge im Plan des Themas: ${geplant.length === 0 ? "(keine)" : geplant.map((l) => l.kurznummer).join(", ")}`;
}

function planAuftrag(personId: string, lage: Lage, pflicht: Lernziel[]): Auftrag {
  const { session: s } = lage;
  const kurznummerVon = new Map(lage.lernziele.map((l) => [l.id, l.kurznummer]));
  const ziele = lage.lernziele.filter((l) => s.lernzielIds.includes(l.id));
  const uebrige = lage.lernziele.filter((l) => !s.lernzielIds.includes(l.id));
  const liste = (l: Lernziel[]) => (l.length === 0 ? "(keine)" : l.map((x) => zeile(x, kurznummerVon)).join("\n"));
  const rahmen = rahmenDerSession(lage);
  const leerOder = (text: string) => (text === "" ? "(leer)" : text);
  const text = [
    "Einstellungen der Session:",
    `- Schwerpunkt: ${leerOder(s.schwerpunkt)}`,
    `- Vorwissen: ${VORWISSEN_TEXT[s.vorwissen]}`,
    `- Fokus: ${FOKUS_TEXT[s.fokus]}`,
    `- Tiefe: ${TIEFE_TEXT[s.tiefe]}`,
    `- Weglassen: ${leerOder(s.weglassen)}`,
    `- Tiefenfilter: ${leerOder(s.tiefenfilter)}`,
    "",
    `Ziele der Session:\n${liste(ziele)}`,
    "",
    `Grundlagen, die noch nicht sitzen:\n${liste(pflicht)}`,
    "",
    `Weitere Lernziele des Themas:\n${liste(uebrige.filter((l) => !pflicht.includes(l)))}`,
    "",
    ...(lage.themenplan ? [reihenfolgeZeile(lage), ""] : []),
    "Schneide den Plan.",
  ].join("\n");
  return {
    personId,
    zweck: "plan",
    regeln: `${REGELN_FUER_ALLE}\n\n${PLAN_REGELN}`,
    rahmen,
    verlauf: [{ rolle: "person", text }],
  };
}

/** Eine Grundlage, die Turny für den Plan neu anlegt. Auch im Planmodus (Ticket 83). */
export const neueGrundlageSchema = z.object({
  kurz: z.string().regex(/^G\d+$/),
  wortlaut: z.string().trim().min(1).max(300),
  denkstufe: denkstufeSchema,
  erkennbarAn: z.string().trim().min(1).max(500),
  fuer: z.array(z.string()).max(20),
});
export type NeueGrundlage = z.infer<typeof neueGrundlageSchema>;

/**
 * Was das Modell für den Plan liefern muss. Der Code prüft zusätzlich, dass jede Kurznummer bekannt ist, jedes Ziel
 * und jede offene Grundlage genau einmal vorkommt und ohne Thema keine Lernziele. Bei falscher Form fordert das
 * Gateway einmal neu an.
 */
function planAntwortSchema(lage: Lage, pflicht: Lernziel[]) {
  const mitThema = lage.thema !== null;
  const bekannt = new Set(lage.lernziele.map((l) => l.kurznummer));
  const gefordert = [
    ...lage.lernziele.filter((l) => lage.session.lernzielIds.includes(l.id)).map((l) => l.kurznummer),
    ...pflicht.map((l) => l.kurznummer),
  ];
  return z
    .object({
      neueGrundlagen: z.array(neueGrundlageSchema).max(mitThema ? 10 : 0),
      schritte: z
        .array(
          z.object({
            name: z.string().trim().min(1).max(120),
            lernziele: z.array(z.string()).max(20),
            voraussetzungen: z.array(z.number().int()),
          }),
        )
        .min(1)
        .max(20),
    })
    .superRefine((antwort, ctx) => {
      const neu = new Set(antwort.neueGrundlagen.map((g) => g.kurz));
      const alle = new Set([...bekannt, ...neu]);
      const imPlan = antwort.schritte.flatMap((s) => s.lernziele);
      const fehler = (message: string) => {
        ctx.addIssue({ code: "custom", message });
      };
      for (const k of imPlan) if (!alle.has(k)) fehler(`${k} ist weder ein Lernziel des Themas noch eine neue Grundlage.`);
      for (const g of antwort.neueGrundlagen) {
        for (const f of g.fuer) if (!alle.has(f)) fehler(`${g.kurz}: "fuer" nennt ${f}, das es nicht gibt.`);
      }
      for (const k of new Set(imPlan)) {
        if (imPlan.filter((x) => x === k).length > 1) fehler(`${k} steht in mehr als einem Schritt.`);
      }
      for (const k of [...gefordert, ...neu]) if (!imPlan.includes(k)) fehler(`${k} fehlt im Plan.`);
      if (mitThema) {
        antwort.schritte.forEach((s, i) => {
          if (s.lernziele.length === 0) fehler(`Schritt ${String(i + 1)} trägt kein Lernziel.`);
        });
      } else if (imPlan.length > 0) {
        fehler("Ohne Thema tragen die Schritte keine Lernziele.");
      }
    });
}

type PlanAntwort = z.infer<ReturnType<typeof planAntwortSchema>>;

/** Die Kurznummern der Lernziele des Themas, an deren Konzepten eine Fehlvorstellung hängt. */
async function mitFehlvorstellung(tx: AppDb, lage: Lage): Promise<Set<string>> {
  if (!lage.thema) return new Set();
  const zeilen = await tx
    .selectDistinct({ lernzielId: versuch.lernzielId })
    .from(konzept)
    .innerJoin(versuch, eq(versuch.id, konzept.fehlvorstellungVersuchId))
    .where(and(eq(konzept.themaId, lage.thema.id), isNotNull(versuch.lernzielId)));
  const ids = new Set(zeilen.map((z) => z.lernzielId));
  return new Set(lage.lernziele.filter((l) => ids.has(l.id)).map((l) => l.kurznummer));
}

/**
 * Legt neue Grundlagen als Lernziele des Themas an, mit Kanten zu den Lernzielen, die sie voraussetzen. Gibt die ID jeder
 * Kurznummer zurück, der bisherigen und der neuen. Ohne Thema legt es nichts an.
 */
export async function grundlagenAnlegen(
  tx: AppDb,
  personId: string,
  lage: Lage,
  neueGrundlagen: NeueGrundlage[],
): Promise<Map<string, string>> {
  const idVon = new Map(lage.lernziele.map((l) => [l.kurznummer, l.id]));
  if (!lage.thema || neueGrundlagen.length === 0) return idVon;
  const themaId = lage.thema.id;
  // Sperrt das Thema: Gleichzeitiges Speichern vergibt die Kurznummern nacheinander.
  await tx.select({ id: thema.id }).from(thema).where(eq(thema.id, themaId)).for("update");
  const [hoechste] = await tx.select({ nr: max(lernziel.nr) }).from(lernziel).where(eq(lernziel.themaId, themaId));
  const erste = (hoechste?.nr ?? 0) + 1;
  const angelegt = await tx
    .insert(lernziel)
    .values(
      neueGrundlagen.map((g, stelle) => ({
        personId,
        themaId,
        nr: erste + stelle,
        wortlaut: g.wortlaut,
        denkstufe: g.denkstufe,
        erkennbarAn: g.erkennbarAn,
      })),
    )
    .returning({ id: lernziel.id, nr: lernziel.nr });
  for (const a of angelegt) idVon.set(neueGrundlagen[a.nr - erste]?.kurz ?? "", a.id);
  const pfeile = neueGrundlagen.flatMap((g) => g.fuer.map((f) => ({ von: idVon.get(g.kurz) ?? "", nach: idVon.get(f) ?? "" })));
  // Ticket 218: Die neuen Grundlagen kommen in den gemeinsamen Plan des Themas, die Person sieht sie dort.
  await turnyPlantEin(
    tx,
    personId,
    themaId,
    [...angelegt].sort((a, b) => a.nr - b.nr).map((a) => a.id),
    pfeile.filter((p) => p.nach !== "" && p.nach !== p.von),
  );
  return idVon;
}

/**
 * Ticket 218: ordnet Turnys Schritte nach dem Plan des Themas. Ein Schritt steht beim frühesten Platz seiner Lernziele.
 * Ein Schritt ohne Platz, etwa mit einer neuen Grundlage, bleibt direkt vor dem nächsten Schritt mit Platz in Turnys
 * Reihenfolge. Voraussetzungen zählen danach in der neuen Reihenfolge.
 */
function nachThemenplan<S extends { lernziele: string[]; voraussetzungen: number[] }>(schritte: S[], lage: Lage): S[] {
  const platzVon = new Map(lage.lernziele.map((l) => [l.kurznummer, lage.themenplan?.schritte[l.id] ?? null]));
  const eigen = schritte.map((s) => {
    const plaetze = s.lernziele.map((k) => platzVon.get(k) ?? null).filter((p) => p !== null);
    return plaetze.length === 0 ? null : Math.min(...plaetze);
  });
  const platz = eigen.map((p, i) => p ?? eigen.slice(i + 1).find((x) => x !== null) ?? Infinity);
  const reihe = schritte.map((_, i) => i).sort((a, b) => (platz[a] ?? 0) - (platz[b] ?? 0) || a - b);
  return reihe.map((alt) => {
    const s = schritte[alt] as S;
    return { ...s, voraussetzungen: s.voraussetzungen.map((v) => reihe.indexOf(v - 1) + 1).filter((v) => v >= 1) };
  });
}

/**
 * Speichert neue Grundlagen als Lernziele des Themas und den Plan als Schritte. Der erste Schritt läuft.
 * Voraussetzungen auf spätere Schritte fallen weg, wie Grundlagen weiter unten beim Vorschlag der Lernziele. Schritte
 * mit einer Fehlvorstellung rücken nach vorn (Ticket 17).
 */
async function planSpeichern(tx: AppDb, personId: string, lage: Lage, roh: PlanAntwort): Promise<void> {
  const geordnet = nachThemenplan(roh.schritte, lage).map((s, i) => ({
    ...s,
    voraussetzungen: [...new Set(s.voraussetzungen)].filter((v) => v >= 1 && v <= i).sort((a, b) => a - b),
  }));
  const antwort = { ...roh, schritte: fehlvorstellungZuerst(geordnet, await mitFehlvorstellung(tx, lage)) };
  const sessionId = lage.session.id;
  const idVon = await grundlagenAnlegen(tx, personId, lage, antwort.neueGrundlagen);
  const schritte = await tx
    .insert(schritt)
    .values(
      antwort.schritte.map((s, i) => ({
        personId,
        sessionId,
        nr: i + 1,
        name: s.name,
        status: i === 0 ? ("laeuft" as const) : ("offen" as const),
        voraussetzungen: s.voraussetzungen,
      })),
    )
    .returning({ id: schritt.id, nr: schritt.nr });
  const zuordnung = schritte.flatMap((s) =>
    (antwort.schritte[s.nr - 1]?.lernziele ?? []).map((k) => ({ personId, schrittId: s.id, lernzielId: idVon.get(k) ?? "" })),
  );
  if (zuordnung.length > 0) await tx.insert(schrittLernziel).values(zuordnung);
}

/** Fehler eines Modellaufrufs als Antwort der API. */
function modellFehler(fehler: unknown): { code: Fehler["code"]; status: 429 | 502 | 503 } {
  if (fehler instanceof KostenlimitErreicht) return { code: "kostenlimit_erreicht", status: 429 };
  if (fehler instanceof KeinSchluessel) return { code: "kein_schluessel", status: 503 };
  console.error("Turny konnte nicht planen:", fehler);
  return { code: "turny_fehler", status: 502 };
}

/** Postgres meldet eine verletzte Eindeutigkeit mit Code 23505. Drizzle reicht den Fehler als `cause` weiter. */
function istDoppelt(fehler: unknown): boolean {
  const doppelt = z.object({ code: z.literal("23505") });
  return doppelt.safeParse(fehler).success || z.object({ cause: doppelt }).safeParse(fehler).success;
}

/** Weg zum Plan einer Session. */
export function planRouten({ db, gateway }: { db: Datenbank; gateway: Gateway }) {
  const routen = new Hono<Angemeldet>();

  // Turny schneidet den Plan. Hat die Session schon einen, bleibt er, und Turny wird nicht gefragt.
  routen.post("/sessions/:id/plan", async (c) => {
    const { personId } = c.var;
    const sessionId = idAusPfad(c);
    if (!sessionId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const lage = await alsPerson(db, personId, (tx) => lageLesen(tx, personId, sessionId));
    if (!lage) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    if (lage.session.plan) return c.json<Session>(lage.session);
    const pflicht = offeneGrundlagen(lage);
    let antwort: PlanAntwort;
    try {
      antwort = await gateway.geformt(planAuftrag(personId, lage, pflicht), planAntwortSchema(lage, pflicht));
    } catch (fehler) {
      const { code, status } = modellFehler(fehler);
      return c.json<Fehler>({ code }, status);
    }
    try {
      await alsPerson(db, personId, (tx) => planSpeichern(tx, personId, lage, antwort));
    } catch (fehler) {
      // Eine gleichzeitige Anfrage hat den Plan schon gespeichert. Dann gilt ihrer.
      if (!istDoppelt(fehler)) throw fehler;
    }
    const neu = await alsPerson(db, personId, (tx) => sessionLesen(tx, sessionId));
    if (!neu) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Session>(neu, 201);
  });

  return routen;
}
