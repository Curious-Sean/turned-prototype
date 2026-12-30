import { Hono } from "hono";
import { and, eq, isNotNull, max } from "drizzle-orm";
import { z } from "zod";
import type { Anweisungen } from "./anweisungen";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { konzept, lernziel, person, schritt, schrittLernziel, session, thema, versuch } from "./db/schema";
import type { Auftrag, Gateway } from "./gateway";
import { fehlvorstellungZuerst } from "./hinweise";
import { type Angemeldet, idPflicht } from "./http";
import { mitPapierkorb } from "./papierkorb";
import { lernzieleLesen } from "./lernziele";
import { besitzerInSession, besitzerSpalten, gehoert } from "./lernziel-besitz";
import { modellFehler } from "./modellfehler";
import { rahmenZumThema } from "./themenlage";
import { exaktWerteFuerTurny, type ExaktWerteDesThemas } from "./exakt-werte";
import { gruppenAusSchritten, themenplanLesen, turnyPlantEin, turnySetztPfeile } from "./themenplan";
import { dokumenteLesen } from "./session-dokumente";
import { sessionLesen } from "./sessions";
import { nurProbePdfs } from "./probe-pdfs";
import { ART_SPALTEN, REGELN_FUER_ALLE, rahmenDerPerson, SACHLICH, type TurnysArt } from "./turny";
import type { Pfeil } from "../shared/lernzielplan";
import { denkstufeSchema, sitzt, type Fehler, type Lernziel, type Lernzielplan, type Session, type Sprache } from "../shared/schemas";

// Schritt 1 einer Session, siehe 03-lernablauf.md, "Ablauf einer Session": Turny schneidet die Lernziele in Schritte
// und ordnet sie nach Voraussetzungen. Fehlt eine Voraussetzung, nimmt Turny sie als Grundlage auf. Der Code prüft
// die Form, speichert neue Grundlagen als Lernziele des Themas, ohne Thema der Session (Ticket 293), und den Plan als
// Schritte.

const PLAN_WOZU = `Auftrag: Plan der Session.
Wozu: Turny lehrt die Session Lernzielgruppe für Lernzielgruppe entlang deines Plans und fragt nach den Lernzielgruppen ab. Die Person sieht den Plan als Graph: ein Kasten pro Lernzielgruppe, ein Pfeil von jeder Voraussetzung zur Lernzielgruppe, die auf ihr aufbaut.

Die Session selbst bekommt unter "sessionName" einen kurzen Namen, höchstens 6 Wörter, etwa "Volumengabe und Schlagvolumen". Er steht in der Kopfzeile der Session und in jeder Liste und muss darum auf eine Zeile passen. Nenne darin das Thema der Session, nicht ein Lernziel im Wortlaut.`;

const PLAN_EINSTELLUNGEN = `Die Einstellungen der Session stehen in der Nachricht:
- Schwerpunkt: was die Person in dieser Session besonders will. Richte Namen und Reihenfolge daran aus.
- Tiefe: Überblick heisst wenige grosse Lernzielgruppen, Detail feinere Lernzielgruppen.
- Weglassen: was nicht drankommt. Daraus wird keine Lernzielgruppe.
- Tiefenfilter: eine Frage, an der du jedes Detail prüfst. Ein Detail, bei dem die Antwort nein ist, bekommt keine eigene Lernzielgruppe.`;

/** Ohne Thema und ohne Lernziele: Der Schwerpunkt wird geschnitten. */
const PLAN_OHNE_LERNZIELE = `${PLAN_WOZU}

Eine Lernzielgruppe ist eine Einheit, die die Person am Stück lernt. Ihre Felder:
- "name": worum es in der Lernzielgruppe geht, höchstens 6 Wörter, etwa "Wie ACE-Hemmer wirken".
- "voraussetzungen": die Nummern früherer Lernzielgruppen, auf denen diese aufbaut, gezählt ab 1.
Die Session hat keine Lernziele: Die Felder "lernziele", "neueGrundlagen" und "pfeile" bleiben leer.

${PLAN_EINSTELLUNGEN}

So gehst du vor:
1. Schneide den Schwerpunkt in Lernzielgruppen und ordne sie so, dass jede nur auf früheren aufbaut.
2. Gib jeder Lernzielgruppe die Nummern der früheren Lernzielgruppen, die sie voraussetzt.

Fertig ist der Plan, wenn die Lernzielgruppen den Schwerpunkt abdecken und jede nur auf frühere Lernzielgruppen aufbaut.`;

const planMitLernzielen = (mitThema: boolean) => {
  const wovon = mitThema ? "des Themas" : "der Session";
  return `${PLAN_WOZU}

Eine Lernzielgruppe ist eine Einheit, die die Person am Stück lernt. Ihre Felder:
- "name": worum es in der Lernzielgruppe geht, höchstens 6 Wörter, etwa "Wie ACE-Hemmer wirken".
- "lernziele": die Kurznummern, die die Lernzielgruppe trägt, etwa ["L2","G1"].
- "voraussetzungen": die Nummern früherer Lernzielgruppen, auf denen diese aufbaut, gezählt ab 1.

Eine Grundlage ist ein Lernziel, das kein Ziel der Session ist, das die Ziele aber voraussetzen. Grundlagen kommen aus zwei Quellen:
- Die Nachricht nennt unter "Grundlagen, die noch nicht sitzen" Lernziele ${wovon}. Jede davon gehört in den Plan.
- Setzt ein Ziel etwas voraus, das kein Lernziel ${wovon} abdeckt und das die Person laut Hintergrund noch nicht sicher kann, legst du es unter "neueGrundlagen" an: Kurznummer "kurz" als G1, G2 und so weiter, "wortlaut", "denkstufe" und "erkennbarAn" wie bei einem Lernziel, und unter "fuer" die Kurznummern, die es voraussetzen.

Unter "pfeile" steht, welches Lernziel auf welchem aufbaut: ein Pfeil von jedem Lernziel zu jedem Lernziel des Plans, das es direkt voraussetzt, etwa {"von":"L1","nach":"L3"} für "L3 baut auf L1 auf". Die Person sieht diese Pfeile im Netz der Session${mitThema ? " und im Plan des Themas" : ""}.

${PLAN_EINSTELLUNGEN}
${
  mitThema
    ? `
Die Session gehört zu einem Thema mit eigenem Plan. Die Nachricht nennt seine Lernzielgruppen unter "Lernzielgruppen im Plan des Themas", seine Reihenfolge unter "Reihenfolge im Plan des Themas" und seine Grundlagen bei jedem Lernziel unter "baut auf". Der Code übernimmt Lernzielgruppen, Reihenfolge und Voraussetzungen der Session aus diesem Plan. Deine Lernzielgruppen bestimmen nur, in welche Lernzielgruppe ein Lernziel ohne Lernzielgruppe und eine neue Grundlage kommen.
`
    : ""
}
So gehst du vor:
${
  mitThema
    ? `1. Ordne Ziele und Grundlagen in der Reihenfolge des Plans des Themas. Eine neue Grundlage steht vor der Lernzielgruppe, die auf ihr aufbaut.
2. Ein Lernziel mit Lernzielgruppe im Plan des Themas steht in einer Lernzielgruppe mit deren Namen. Fasse die übrigen Lernziele, die nebeneinander stehen und denselben Zusammenhang behandeln, zu einer Lernzielgruppe zusammen, einer bestehenden mit ihrem Namen oder einer neuen.`
    : `1. Ordne Ziele und Grundlagen so, dass jedes Lernziel nach denen steht, die es voraussetzt.
2. Fasse Lernziele, die nebeneinander stehen und denselben Zusammenhang behandeln, zu einer Lernzielgruppe zusammen.`
}
3. Gib jeder Lernzielgruppe die Nummern der früheren Lernzielgruppen, die sie voraussetzt.
4. Prüfe jedes Lernziel des Plans, auf welchen anderen es direkt aufbaut, und setze dafür die Pfeile.

Fertig ist der Plan, wenn jedes Ziel der Session, jede genannte Grundlage und jede neue Grundlage in genau einer Lernzielgruppe steht, jede Lernzielgruppe nur auf frühere Lernzielgruppen aufbaut und jedes Lernziel, das auf einem anderen des Plans aufbaut, einen Pfeil von diesem hat.`;
};

/**
 * Regeln für den Plan. Stehen mit den Regeln für alle im ersten Block, gleich für alle Personen im selben Fall. Nur der
 * Fall der Session geht mit: mit Thema, ohne Thema mit eigenen Lernzielen oder ohne Lernziele (Ticket 530).
 */
function planRegeln(lage: Lage): string {
  return mitLernzielen(lage) ? planMitLernzielen(lage.thema !== null) : PLAN_OHNE_LERNZIELE;
}

/** Die Form der Antwort als Beispiel, für Modelle ohne Schema (Ticket 530). */
const PLAN_FORM = `{"sessionName":"...","neueGrundlagen":[{"kurz":"G1","wortlaut":"...","denkstufe":"understand","erkennbarAn":"...","fuer":["L2"]}],"pfeile":[{"von":"L1","nach":"L3"}],"schritte":[{"name":"...","lernziele":["G1","L2"],"voraussetzungen":[1]}]}`;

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
  /** Ticket 419: Einstellung "Zahlen nur im Zusammenhang abfragen". */
  zahlenImZusammenhang: boolean;
  /** Ticket 531: die eigenen Texte zu Turnys Anweisungen, festgehalten beim Start der Session. */
  anweisungen: Anweisungen;
  thema: typeof thema.$inferSelect | null;
  /** Alle Lernziele des Themas, ohne Thema die der Session (Ticket 293, ADR 0011), sonst leer. */
  lernziele: Lernziel[];
  /** Ticket 218: der gemeinsame Plan des Themas, `null` ohne Thema. Die Grundlagen der Lernziele stammen daraus. */
  themenplan: Lernzielplan | null;
  /** Ticket 381: die Pfeile im Plan einer Session ohne Thema (Ticket 377), mit Thema leer. IDs von Lernzielen der Session. */
  sessionPfeile: Pfeil[];
  /** Ticket 27: wann die Person "Abschliessen" bestätigte oder der letzte Schritt endete. null davor. */
  abschliessenAm: Date | null;
  /** Ticket 422: die Exakt-Werte einer Session ohne Thema. Mit Thema leer, dort gelten die des Themas. */
  exaktOhneThema: ExaktWerteDesThemas;
  /** Ticket 705: je ID eines Lernziels die Stelle, aus der es stammt, etwa "D1 S. 3". Nur aus Dokumenten, die Turny hier liest. */
  fundstellen: ReadonlyMap<string, string>;
}

/**
 * Die Exakt-Werte, die in der Session gelten, für Turny und die Prüfung: die des Themas, ohne Thema die der Session
 * (Ticket 422). null, wenn "Turny hält sich daran" im Thema aus ist (Ticket 174).
 */
export function exaktDerSession(lage: Lage): ExaktWerteDesThemas | null {
  if (!lage.thema) return lage.exaktOhneThema;
  return lage.thema.rahmenAn ? lage.thema : null;
}

export async function lageLesen(tx: AppDb, personId: string, sessionId: string): Promise<Lage | null> {
  const s = await sessionLesen(tx, sessionId);
  if (!s) return null;
  const [p] = await tx
    .select({ sprache: person.sprache, hintergrund: person.hintergrund, zahlenImZusammenhang: person.zahlenImZusammenhang, ...ART_SPALTEN })
    .from(person)
    .where(eq(person.id, personId));
  const [t] =
    s.themaId === null
      ? []
      : await tx.select().from(thema).where(eq(thema.id, s.themaId));
  const [ab] = await tx
    .select({
      am: session.abschliessenAm,
      pfeile: session.lernzielPfeile,
      exaktWerte: session.exaktWerte,
      exaktVorschlaege: session.exaktVorschlaege,
      anweisungen: session.anweisungen,
    })
    .from(session)
    .where(eq(session.id, sessionId));
  const themenplan = t ? (await themenplanLesen(tx, t.id)).plan : null;
  const lernziele = await lernzieleLesen(tx, besitzerInSession(sessionId, t?.id ?? null));
  const kurzVon = new Map((await dokumenteLesen(tx, sessionId)).filter((d) => d.an && !d.entfernt).map((d) => [d.id, d.kurz]));
  return {
    session: s,
    sprache: p?.sprache ?? "de",
    hintergrundPerson: p?.hintergrund ?? "",
    art: p ?? SACHLICH,
    zahlenImZusammenhang: p?.zahlenImZusammenhang ?? true,
    anweisungen: ab?.anweisungen ?? {},
    abschliessenAm: ab?.am ?? null,
    thema: t ?? null,
    themenplan,
    sessionPfeile: t ? [] : (ab?.pfeile ?? []),
    exaktOhneThema: { exaktWerte: ab?.exaktWerte ?? "", exaktVorschlaege: ab?.exaktVorschlaege ?? [] },
    lernziele,
    fundstellen: new Map(
      lernziele.flatMap((l) => {
        const kurz = l.dokumentId && kurzVon.get(l.dokumentId);
        return kurz && l.fundstelle ? [[l.id, `${kurz} ${l.fundstelle}`] as const] : [];
      }),
    ),
  };
}

/** Ticket 293: Trägt der Plan Lernziele? Mit Thema immer, ohne Thema nur, wenn die Session eigene hat. */
export function mitLernzielen(lage: Lage): boolean {
  return lage.thema !== null || lage.lernziele.length > 0;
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
  return lage.lernziele.filter((l) => gefunden.has(l.id) && !sitzt(l.stand));
}

/** Ein Lernziel als Zeile für die Nachricht. */
function zeile(l: Lernziel, kurznummerVon: Map<string, string>): string {
  const grundlagen = l.grundlagen.map((g) => kurznummerVon.get(g)).filter((k) => k !== undefined);
  return `${l.kurznummer} (${l.denkstufe}, Stand ${l.stand}${grundlagen.length > 0 ? `, baut auf ${grundlagen.join(" ")}` : ""}): ${l.wortlaut}`;
}

/**
 * Rahmen der Person mit dem Rahmen des Themas. Ohne Thema nur Sprache, Hintergrund und die Werte der Session, dazu ihre
 * Exakt-Werte (Ticket 422).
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
        `Exakt-Werte: ${leerOder(exaktWerteFuerTurny(lage.exaktOhneThema))}`,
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

/** Ticket 299: die Lernzielgruppen im Plan des Themas mit den Kurznummern ihrer Lernziele. */
function gruppenZeilen(lage: Lage): string {
  const kurznummerVon = new Map(lage.lernziele.filter((l) => !l.ausKontextEntfernt).map((l) => [l.id, l.kurznummer]));
  const zeilen = (lage.themenplan?.gruppen ?? []).map((g) => {
    const kurz = g.lernziele.flatMap((id) => kurznummerVon.get(id) ?? []);
    return `- ${g.name}${kurz.length > 0 ? `: ${kurz.join(" ")}` : ""}`;
  });
  return `Lernzielgruppen im Plan des Themas:\n${zeilen.length === 0 ? "(keine)" : zeilen.join("\n")}`;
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
    `Weitere Lernziele ${lage.thema ? "des Themas" : "der Session"}:\n${liste(uebrige.filter((l) => !pflicht.includes(l)))}`,
    "",
    ...(lage.themenplan ? [gruppenZeilen(lage), "", reihenfolgeZeile(lage), ""] : []),
    "Schneide den Plan.",
  ].join("\n");
  return {
    personId,
    zweck: "plan",
    regeln: `${REGELN_FUER_ALLE}\n\n${planRegeln(lage)}`,
    form: PLAN_FORM,
    rahmen,
    verlauf: [{ rolle: "person", text }],
  };
}

/** Ticket 404: so lang darf der Name einer Session sein. */
const NAME_WOERTER = 6;
const woerter = (text: string) => text.split(/\s+/).filter((w) => w !== "").length;

/** Ein Schwerpunkt, den die Person eingetippt hat, bleibt Name der Session, solange er kurz genug ist. */
export function schwerpunktBleibtName(schwerpunkt: string): boolean {
  const wortzahl = woerter(schwerpunkt);
  return wortzahl > 0 && wortzahl <= NAME_WOERTER;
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

/** Ticket 378: ein Pfeil, wie Turny ihn schreibt, von der Grundlage zum Lernziel, das darauf aufbaut, als Kurznummern. */
export const pfeilKurzSchema = z.object({ von: z.string(), nach: z.string() });
export type PfeilKurz = z.infer<typeof pfeilKurzSchema>;

/** Was an Turnys Pfeilen nicht stimmt: unbekannte Kurznummern und Pfeile auf sich selbst. */
export function pfeilMaengel(pfeile: PfeilKurz[], bekannt: ReadonlySet<string>): string[] {
  return pfeile.flatMap((p) => [
    ...[p.von, p.nach].filter((k) => !bekannt.has(k)).map((k) => `Pfeil ${p.von} zu ${p.nach}: ${k} gibt es nicht.`),
    ...(p.von === p.nach ? [`Pfeil ${p.von} zu ${p.nach} zeigt auf sich selbst.`] : []),
  ]);
}

/** Turnys Pfeile als IDs. Pfeile mit unbekannter Kurznummer fallen weg. */
export function pfeileAusKurz(pfeile: PfeilKurz[], idVon: ReadonlyMap<string, string>): { von: string; nach: string }[] {
  return pfeile.flatMap((p) => {
    const [von, nach] = [idVon.get(p.von), idVon.get(p.nach)];
    return von !== undefined && nach !== undefined && von !== nach ? [{ von, nach }] : [];
  });
}

/**
 * Was das Modell für den Plan liefern muss. Der Code prüft zusätzlich, dass jede Kurznummer bekannt ist, jedes Ziel
 * und jede offene Grundlage genau einmal vorkommt und ohne Thema keine Lernziele. Bei falscher Form fordert das
 * Gateway einmal neu an.
 */
function planAntwortSchema(lage: Lage, pflicht: Lernziel[]) {
  const mitZielen = mitLernzielen(lage);
  const bekannt = new Set(lage.lernziele.map((l) => l.kurznummer));
  const gefordert = [
    ...lage.lernziele.filter((l) => lage.session.lernzielIds.includes(l.id)).map((l) => l.kurznummer),
    ...pflicht.map((l) => l.kurznummer),
  ];
  return z
    .object({
      sessionName: z
        .string()
        .trim()
        .min(1)
        .refine((name) => woerter(name) <= NAME_WOERTER, { error: `Der Name der Session hat höchstens ${String(NAME_WOERTER)} Wörter.` })
        .optional(),
      neueGrundlagen: z.array(neueGrundlageSchema).max(mitZielen ? 10 : 0),
      pfeile: z.array(pfeilKurzSchema).max(mitZielen ? 60 : 0).default([]),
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
      for (const k of imPlan) if (!alle.has(k)) fehler(`${k} ist weder ein bekanntes Lernziel noch eine neue Grundlage.`);
      for (const g of antwort.neueGrundlagen) {
        for (const f of g.fuer) if (!alle.has(f)) fehler(`${g.kurz}: "fuer" nennt ${f}, das es nicht gibt.`);
      }
      for (const k of new Set(imPlan)) {
        if (imPlan.filter((x) => x === k).length > 1) fehler(`${k} steht in mehr als einer Lernzielgruppe.`);
      }
      for (const k of [...gefordert, ...neu]) if (!imPlan.includes(k)) fehler(`${k} fehlt im Plan.`);
      for (const m of pfeilMaengel(antwort.pfeile, alle)) fehler(m);
      if (mitZielen) {
        antwort.schritte.forEach((s, i) => {
          if (s.lernziele.length === 0) fehler(`Lernzielgruppe ${String(i + 1)} trägt kein Lernziel.`);
        });
      } else if (imPlan.length > 0) {
        fehler("Ohne Lernziele tragen die Lernzielgruppen keine Lernziele.");
      }
    });
}

type PlanAntwort = z.infer<ReturnType<typeof planAntwortSchema>>;

/**
 * Ticket 492: Im Plan stehen nur die Ziele der Session, ihre offenen Grundlagen und neue Grundlagen. Nimmt Turny weitere
 * Lernziele des Themas auf, streicht sie der Code samt Pfeilen und leeren Lernzielgruppen, statt neu anzufragen.
 */
function ohneFremdeLernziele(antwort: PlanAntwort, lage: Lage, pflicht: Lernziel[]): PlanAntwort {
  const erlaubt = new Set([...lage.session.lernzielIds, ...pflicht.map((l) => l.id)]);
  const fremd = new Set(lage.lernziele.filter((l) => !erlaubt.has(l.id)).map((l) => l.kurznummer));
  const behalten = antwort.schritte.map((s) => ({ ...s, lernziele: s.lernziele.filter((k) => !fremd.has(k)) }));
  // Ohne Lernziele (Session nur mit Schwerpunkt) sind alle Lernzielgruppen leer, und keine fällt weg.
  const bleibt = behalten.map((s, i) => s.lernziele.length > 0 || antwort.schritte[i]?.lernziele.length === 0);
  const neueNr = bleibt.map((b, i) => (b ? bleibt.slice(0, i + 1).filter(Boolean).length : null));
  return {
    ...antwort,
    pfeile: antwort.pfeile.filter((p) => !fremd.has(p.von) && !fremd.has(p.nach)),
    schritte: behalten
      .filter((_, i) => bleibt[i])
      .map((s) => ({ ...s, voraussetzungen: s.voraussetzungen.flatMap((v) => neueNr[v - 1] ?? []) })),
  };
}

/**
 * Ticket 493, Annahme von Claude, vom Gründer nicht einzeln bestätigt: Hat das Thema nur Probe-PDFs und steht jedes
 * Ziel der Session und jede offene Grundlage in einer Lernzielgruppe des Themas, schneidet der Code den Plan ohne
 * Modell. Eine Lernzielgruppe je Gruppe des Themas, keine neuen Grundlagen. Der Name der Session ist der Name der
 * Lernzielgruppe, bei mehreren ihre Namen nacheinander. Sonst null.
 */
function planAusGruppen(lage: Lage, pflicht: Lernziel[]): PlanAntwort | null {
  if (!lage.themenplan) return null;
  const imPlan = [...lage.lernziele.filter((l) => lage.session.lernzielIds.includes(l.id)), ...pflicht];
  const gruppeVon = new Map(lage.themenplan.gruppen.flatMap((g) => g.lernziele.map((id) => [id, g] as const)));
  if (imPlan.length === 0 || imPlan.some((l) => !gruppeVon.has(l.id))) return null;
  const gruppen = lage.themenplan.gruppen.filter((g) => imPlan.some((l) => gruppeVon.get(l.id) === g));
  return {
    sessionName: gruppen.map((g) => g.name).join(", "),
    neueGrundlagen: [],
    pfeile: [],
    schritte: gruppen.map((g) => ({
      name: g.name,
      lernziele: imPlan.filter((l) => gruppeVon.get(l.id) === g).map((l) => l.kurznummer),
      voraussetzungen: [],
    })),
  };
}

/** Die Kurznummern der Lernziele, an deren Konzepten eine Fehlvorstellung hängt. Ohne Thema die Konzepte der Session. */
async function mitFehlvorstellung(tx: AppDb, lage: Lage): Promise<Set<string>> {
  if (lage.lernziele.length === 0) return new Set();
  const zeilen = await tx
    .selectDistinct({ lernzielId: versuch.lernzielId })
    .from(konzept)
    .innerJoin(versuch, eq(versuch.id, konzept.fehlvorstellungVersuchId))
    .where(and(gehoert(konzept, besitzerInSession(lage.session.id, lage.thema?.id ?? null)), isNotNull(versuch.lernzielId)));
  const ids = new Set(zeilen.map((z) => z.lernzielId));
  return new Set(lage.lernziele.filter((l) => ids.has(l.id)).map((l) => l.kurznummer));
}

/**
 * Legt neue Grundlagen als Lernziele des Themas an, mit Kanten zu den Lernzielen, die sie voraussetzen. Ohne Thema gehören
 * sie der Session (Ticket 293, ADR 0011), die Kanten stehen dann im Plan der Session (Ticket 381). Gibt die ID jeder
 * Kurznummer zurück, der bisherigen und der neuen. Ohne Lernziele legt es nichts an.
 */
export async function grundlagenAnlegen(
  tx: AppDb,
  personId: string,
  lage: Lage,
  neueGrundlagen: NeueGrundlage[],
): Promise<Map<string, string>> {
  const idVon = new Map(lage.lernziele.map((l) => [l.kurznummer, l.id]));
  if (!mitLernzielen(lage) || neueGrundlagen.length === 0) return idVon;
  const themaId = lage.thema?.id ?? null;
  const sessionId = lage.session.id;
  const besitzer = besitzerInSession(sessionId, themaId);
  // Sperrt Thema oder Session: Gleichzeitiges Speichern vergibt die Kurznummern nacheinander.
  if (themaId === null) await tx.select({ id: session.id }).from(session).where(eq(session.id, sessionId)).for("update");
  else await tx.select({ id: thema.id }).from(thema).where(eq(thema.id, themaId)).for("update");
  // Ticket 304: auch Nummern von Lernzielen im Papierkorb sind belegt.
  const [hoechste] = await mitPapierkorb(tx, () =>
    tx
      .select({ nr: max(lernziel.nr) })
      .from(lernziel)
      .where(gehoert(lernziel, besitzer)),
  );
  const erste = (hoechste?.nr ?? 0) + 1;
  const angelegt = await tx
    .insert(lernziel)
    .values(
      neueGrundlagen.map((g, stelle) => ({
        personId,
        ...besitzerSpalten(besitzer),
        nr: erste + stelle,
        wortlaut: g.wortlaut,
        denkstufe: g.denkstufe,
        erkennbarAn: g.erkennbarAn,
      })),
    )
    .returning({ id: lernziel.id, nr: lernziel.nr });
  for (const a of angelegt) idVon.set(neueGrundlagen[a.nr - erste]?.kurz ?? "", a.id);
  const pfeile = neueGrundlagen.flatMap((g) => g.fuer.map((f) => ({ von: idVon.get(g.kurz) ?? "", nach: idVon.get(f) ?? "" })));
  if (themaId === null) {
    await turnySetztSessionPfeile(tx, sessionId, pfeile.filter((p) => p.nach !== ""));
    return idVon;
  }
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
 * Ticket 381: Turnys Pfeile im Plan einer Session ohne Thema, in `session.lernziel_pfeile` (Ticket 377). Entfernt zuerst,
 * setzt dann. Pfeile auf sich selbst und doppelte fallen weg.
 */
export async function turnySetztSessionPfeile(tx: AppDb, sessionId: string, setzen: Pfeil[], entfernen: Pfeil[] = []): Promise<void> {
  if (setzen.length === 0 && entfernen.length === 0) return;
  const [s] = await tx.select({ pfeile: session.lernzielPfeile }).from(session).where(eq(session.id, sessionId)).for("update");
  const pfeile = (s?.pfeile ?? []).filter((p) => !entfernen.some((x) => x.von === p.von && x.nach === p.nach));
  for (const p of setzen) if (p.von !== p.nach && !pfeile.some((x) => x.von === p.von && x.nach === p.nach)) pfeile.push(p);
  await tx.update(session).set({ lernzielPfeile: pfeile }).where(eq(session.id, sessionId));
}

/** Ein Stück des Pfads, wie es in `schritt` gespeichert wird. `lernziele` sind IDs. */
interface Stueck {
  gruppe: string | null;
  name: string;
  lernziele: string[];
  voraussetzungen: number[];
}

/**
 * Ticket 299: schneidet eine Reihe von Lernzielen in Stücke: aufeinanderfolgende Lernziele derselben Lernzielgruppe des
 * Themas. Ein Stück setzt jedes frühere Stück voraus, aus dem ein Pfeil zu einem seiner Lernziele führt. `ersatzName`
 * nennt den Namen für ein Lernziel ohne Gruppe.
 */
export function stueckeAusReihe(reihe: string[], plan: Lernzielplan, ersatzName: ReadonlyMap<string, string>): Stueck[] {
  const gruppeVon = new Map(plan.gruppen.flatMap((g) => g.lernziele.map((id) => [id, g] as const)));
  const stuecke: Stueck[] = [];
  for (const id of reihe) {
    const g = gruppeVon.get(id) ?? null;
    const letztes = stuecke.at(-1);
    if (letztes && letztes.gruppe === (g?.id ?? null) && (g !== null || letztes.name === (ersatzName.get(id) ?? ""))) {
      letztes.lernziele.push(id);
      continue;
    }
    stuecke.push({ gruppe: g?.id ?? null, name: g?.name ?? ersatzName.get(id) ?? "", lernziele: [id], voraussetzungen: [] });
  }
  const stueckVon = new Map(stuecke.flatMap((s, i) => s.lernziele.map((id) => [id, i] as const)));
  stuecke.forEach((s, i) => {
    const davor = plan.pfeile.flatMap((p) => {
      const von = stueckVon.get(p.von);
      return s.lernziele.includes(p.nach) && von !== undefined && von < i ? [von + 1] : [];
    });
    s.voraussetzungen = [...new Set(davor)].sort((x, y) => x - y);
  });
  return stuecke;
}

/** Die Schritte als Zeilen in `schritt` und `schritt_lernziel`. Der erste läuft. */
async function schritteSpeichern(tx: AppDb, personId: string, sessionId: string, stuecke: Stueck[]): Promise<void> {
  const schritte = await tx
    .insert(schritt)
    .values(
      stuecke.map((s, i) => ({
        personId,
        sessionId,
        nr: i + 1,
        name: s.name,
        status: i === 0 ? ("laeuft" as const) : ("offen" as const),
        voraussetzungen: s.voraussetzungen,
        gruppeId: s.gruppe,
      })),
    )
    .returning({ id: schritt.id, nr: schritt.nr });
  const zuordnung = schritte.flatMap((s) =>
    (stuecke[s.nr - 1]?.lernziele ?? [])
      .filter((id) => id !== "")
      .map((lernzielId, stelle) => ({ personId, schrittId: s.id, lernzielId, stelle })),
  );
  if (zuordnung.length > 0) await tx.insert(schrittLernziel).values(zuordnung);
}

/**
 * Ticket 299: der Plan einer Session mit Thema. Turnys neue Grundlagen kommen ins Thema, Lernziele ohne Gruppe in die
 * Gruppe ihrer Lernzielgruppe bei Turny. Danach übernimmt der Code Gruppen, Pfad und Pfeile aus dem Plan des Themas und
 * schneidet den Pfad in Stücke. Stücke mit einer Fehlvorstellung rücken nach vorn, mit ihren Voraussetzungen (Ticket 17).
 */
async function planAusThema(tx: AppDb, personId: string, lage: Lage, themaId: string, antwort: PlanAntwort): Promise<void> {
  const idVon = await grundlagenAnlegen(tx, personId, lage, antwort.neueGrundlagen);
  await gruppenAusSchritten(tx, personId, themaId, antwort.schritte, idVon);
  await turnySetztPfeile(tx, personId, themaId, pfeileAusKurz(antwort.pfeile, idVon));
  const { plan } = await themenplanLesen(tx, themaId);
  const ersatzName = new Map<string, string>();
  for (const s of antwort.schritte) for (const k of s.lernziele) {
    const id = idVon.get(k);
    if (id !== undefined && !ersatzName.has(id)) ersatzName.set(id, s.name);
  }
  const reihe = [...ersatzName.keys()].sort((a, b) => (plan.schritte[a] ?? Infinity) - (plan.schritte[b] ?? Infinity));
  const markiert = new Set([...(await mitFehlvorstellung(tx, lage))].flatMap((k) => idVon.get(k) ?? []));
  const vorn = fehlvorstellungZuerst(stueckeAusReihe(reihe, plan, ersatzName), markiert);
  await schritteSpeichern(tx, personId, lage.session.id, stueckeAusReihe(vorn.flatMap((s) => s.lernziele), plan, ersatzName));
}

/**
 * Speichert den Plan als Schritte. Mit Thema siehe `planAusThema`. Ohne Thema gilt Turnys Plan: Neue Grundlagen gehören
 * der Session, Voraussetzungen auf spätere Schritte fallen weg, Schritte mit einer Fehlvorstellung rücken nach vorn
 * (Ticket 17). Der erste Schritt läuft.
 */
async function planSpeichern(tx: AppDb, personId: string, lage: Lage, roh: PlanAntwort): Promise<void> {
  // Ticket 404: Turnys Name ersetzt den Namen aus dem ersten Lernziel, nicht den kurzen Schwerpunkt der Person.
  // Ticket 407: Ein Name von Hand bleibt ebenso stehen.
  const [vonHand] = await tx.select({ nameVonHand: session.nameVonHand }).from(session).where(eq(session.id, lage.session.id));
  if (roh.sessionName && !vonHand?.nameVonHand && !schwerpunktBleibtName(lage.session.schwerpunkt)) {
    const name = roh.sessionName.charAt(0).toUpperCase() + roh.sessionName.slice(1);
    await tx.update(session).set({ name }).where(eq(session.id, lage.session.id));
  }
  if (lage.thema) return planAusThema(tx, personId, lage, lage.thema.id, roh);
  const geordnet = roh.schritte.map((s, i) => ({
    ...s,
    voraussetzungen: [...new Set(s.voraussetzungen)].filter((v) => v >= 1 && v <= i).sort((a, b) => a - b),
  }));
  const schritte = fehlvorstellungZuerst(geordnet, await mitFehlvorstellung(tx, lage));
  const idVon = await grundlagenAnlegen(tx, personId, lage, roh.neueGrundlagen);
  await turnySetztSessionPfeile(tx, lage.session.id, pfeileAusKurz(roh.pfeile, idVon));
  await schritteSpeichern(
    tx,
    personId,
    lage.session.id,
    schritte.map((s) => ({ gruppe: null, name: s.name, lernziele: s.lernziele.map((k) => idVon.get(k) ?? ""), voraussetzungen: s.voraussetzungen })),
  );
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
    const sessionId = idPflicht(c);
    const lage = await alsPerson(db, personId, (tx) => lageLesen(tx, personId, sessionId));
    if (!lage) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    if (lage.session.plan) return c.json<Session>(lage.session);
    const pflicht = offeneGrundlagen(lage);
    const { thema: t } = lage;
    let antwort = t && (await alsPerson(db, personId, (tx) => nurProbePdfs(tx, t.id))) ? planAusGruppen(lage, pflicht) : null;
    if (!antwort) {
      try {
        const roh = await gateway.geformt(planAuftrag(personId, lage, pflicht), planAntwortSchema(lage, pflicht));
        antwort = ohneFremdeLernziele(roh, lage, pflicht);
      } catch (fehler) {
        const { code, status, grund } = modellFehler(fehler, "Turny konnte nicht planen");
        return c.json<Fehler>({ code, grund }, status);
      }
    }
    const fertig = antwort;
    try {
      await alsPerson(db, personId, (tx) => planSpeichern(tx, personId, lage, fertig));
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
