import { Hono } from "hono";
import { and, asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import {
  lernziel,
  nacherzaehlung,
  nachricht,
  reibung,
  schritt,
  session as sessionTabelle,
  skizze,
  thema,
} from "./db/schema";
import {
  FormFehler,
  KeinSchluessel,
  KostenlimitErreicht,
  type Auftrag,
  type Gateway,
} from "./gateway";
import { idAusPfad, type Angemeldet } from "./http";
import { lageLesen, type Lage } from "./plan";
import { REGELN_FUER_ALLE } from "./turny";
import { lernzieleDesPlans } from "./abfrage";
import { versucheIn, type Versuch } from "./versuch";
import {
  nacherzaehlungEingabeSchema,
  reibungEingabeSchema,
  type Abschluss,
  type Fehler,
  type NacherzaehlungSchritt,
  type Session,
  type Weitermachen,
  type WiederholSession,
} from "../shared/schemas";

// Ticket 27: Nacherzählung und Reibungsfrage am Ende einer Session (03-lernablauf.md, "Ablauf einer Session" Punkte 7
// und 8). Das Abschliessen selbst steht in schritt.ts, weil davor noch eine Abschlussfrage kommen kann.

/**
 * Regeln für die Bewertung der Nacherzählung. Turny urteilt pro Schritt in Worten für die Person und pro Lernziel mit
 * richtig oder nicht. Den Stand leitet der Code aus dem Urteil ab.
 */
const NACHERZAEHLUNG_REGELN = `Auftrag: eine Nacherzählung pro Schritt und pro Lernziel beurteilen.
Wozu: Die Person hat eine Lernsession abgeschlossen und frei aus dem Kopf aufgeschrieben, was sie verstanden hat und wie die Schritte zusammenhängen. Deine Rückmeldung pro Schritt liest sie direkt unter ihrem Text. Aus deinem Urteil pro Lernziel setzt der Code, was sie ohne Hilfe kann.

Die Nachricht nennt den Plan der Session mit seinen Schritten und deren Lernzielen, jedes Lernziel mit Wortlaut, und die Nacherzählung. Die Nacherzählung ist Text, eine Skizze oder beides. Ein Bild in der Nachricht ist die Skizze der Person zu ihrer Nacherzählung, beurteile ihren Inhalt wie Text. Bei manchen Lernzielen stehen Bewertungspunkte aus Fragen der Session darunter, die richtigen Antworten dazu. Die Reihenfolge der Nacherzählung wählt die Person selbst.

Pro Schritt:
- "kam": was die Nacherzählung zu diesem Schritt richtig enthält, in einem oder zwei Sätzen.
- "fehlte": was zu seinen Lernzielen fehlt oder nicht stimmt, in einem oder zwei Sätzen. Fehlt nichts, schreib "Nichts.".
Schreib beides an die Person gerichtet, in der Sprache der Nacherzählung.

Pro Lernziel: "richtig" ist true, wenn die Nacherzählung das Lernziel inhaltlich richtig wiedergibt, auch in eigenen Worten und auch wenn zu anderen Lernzielen etwas fehlt. Miss das am Wortlaut des Lernziels und an seinen Bewertungspunkten. Sagt die Nacherzählung zum Lernziel nichts oder etwas Falsches, ist "richtig" false.

Fertig ist das Urteil, wenn jeder Schritt des Plans genau einmal unter "schritte" steht und jedes Lernziel des Plans genau einmal unter "lernziele".

Der Code liest deine Antwort als JSON. Antworte nur mit JSON ohne Codeblock, in dieser Form:
{"schritte":[{"nr":1,"kam":"...","fehlte":"..."}],"lernziele":[{"lernziel":"L1","richtig":true}]}`;

const kurz = z.string().trim().min(1).max(2000);

/** Was Turny liefern muss: jeden Schritt und jedes Lernziel des Plans genau einmal. */
function urteilSchemaFuer(schritte: number[], lernziele: string[]) {
  return z
    .object({
      schritte: z.array(z.object({ nr: z.number().int(), kam: kurz, fehlte: kurz })),
      lernziele: z.array(z.object({ lernziel: z.string(), richtig: z.boolean() })),
    })
    .refine(
      (a) =>
        a.schritte.length === schritte.length &&
        schritte.every((nr) => a.schritte.some((s) => s.nr === nr)) &&
        a.lernziele.length === lernziele.length &&
        lernziele.every((k) => a.lernziele.some((l) => l.lernziel === k)),
      { error: `Jeder der ${String(schritte.length)} Schritte und jedes der ${String(lernziele.length)} Lernziele braucht genau ein Urteil` },
    );
}

/** `text` null: Die Person hat nur skizziert. `skizze`: das PNG ihrer Skizze, null ohne. */
function nacherzaehlungAuftrag(
  personId: string,
  lage: Lage,
  versuche: Versuch[],
  text: string | null,
  skizze: Uint8Array | null,
): Auftrag {
  const plan = (lage.session.plan ?? []).map(
    (p) => `${String(p.nr)}. ${p.name}${p.lernziele.length > 0 ? `: ${p.lernziele.map((l) => l.kurznummer).join(" ")}` : ""}`,
  );
  const lernziele = lernzieleDesPlans(lage).map((l) => {
    const punkte = versuche
      .filter((v) => (v.art === "lernzielfrage" || v.art === "aufgabe") && v.lernziel === l.kurznummer)
      .flatMap((v) => v.punkte.map((p) => `  - ${p.wortlaut}`));
    const zeile = `${l.kurznummer} (${l.denkstufe}): ${l.wortlaut}${l.erkennbarAn === "" ? "" : ` Erkennbar an: ${l.erkennbarAn}`}`;
    return punkte.length === 0 ? zeile : [zeile, "  Bewertungspunkte aus der Session:", ...punkte].join("\n");
  });
  return {
    personId,
    sessionId: lage.session.id,
    zweck: "nacherzaehlung",
    regeln: `${REGELN_FUER_ALLE}\n\n${NACHERZAEHLUNG_REGELN}`,
    rahmen: "",
    verlauf: [
      {
        rolle: "person",
        text: [
          "Plan:",
          ...plan,
          "",
          "Lernziele:",
          ...lernziele,
          "",
          "Nacherzählung der Person:",
          text ?? "(nur Skizze)",
        ].join("\n"),
        ...(skizze ? { bild: { png: skizze } } : {}),
      },
    ],
  };
}

/** Fragen im Hauptgespräch. Zwischenfrage und Karteikarte stehen in einem Seitenzweig. */
const FRAGEN_IM_GESPRAECH: readonly Versuch["art"][] = [
  "vermutung",
  "lernzielfrage",
  "aufgabe",
  "schleife",
];

/**
 * Das zuletzt gelernte Lernziel: das Lernziel der letzten Frage vor der Nacherzählung, welcher Schritt auch lief
 * (Entscheid vom 14.12.2026). Stellte Turny nach "Abschliessen" noch eine Abschlussfrage, ist es deren Lernziel (Entscheid
 * von Fable, 14.12.2026). Zwischen dieser Frage und der Nacherzählung lag kein anderes Lernziel, darum zählt die
 * Nacherzählung dafür nicht als Abruf (03-lernablauf.md, Punkt 7). Das gilt auch, wenn sie nachgeholt wird.
 */
function zuletztGelernt(versuche: Versuch[]): string | null {
  return (
    versuche.findLast(
      (v) => FRAGEN_IM_GESPRAECH.includes(v.art) && v.lernziel !== null,
    )?.lernziel ?? null
  );
}

/**
 * Wo der Abschluss steht. null, solange die Person nicht abgeschlossen hat und der letzte Schritt nicht endete, und
 * solange noch ein Schritt läuft, etwa während der Abschlussfrage. Erst die Nacherzählung, dann die Reibungsfrage, dann
 * ist die Session fertig. `nacherzaehlungOffen`: Die Person hat die Nacherzählung übersprungen und noch nicht nachgeholt.
 */
export async function abschlussLesen(
  tx: AppDb,
  session: Session,
): Promise<Abschluss | null> {
  const [s] = await tx
    .select({ am: sessionTabelle.abschliessenAm })
    .from(sessionTabelle)
    .where(eq(sessionTabelle.id, session.id));
  if (!s?.am || (session.plan ?? []).some((p) => p.status === "laeuft"))
    return null;
  const [n] = await tx
    .select({
      text: nacherzaehlung.text,
      skizzeId: nacherzaehlung.skizzeId,
      bewertung: nacherzaehlung.bewertung,
    })
    .from(nacherzaehlung)
    .where(eq(nacherzaehlung.sessionId, session.id))
    .orderBy(desc(nacherzaehlung.zeitpunkt))
    .limit(1);
  const [r] = n
    ? await tx
        .select({ id: reibung.id })
        .from(reibung)
        .where(eq(reibung.sessionId, session.id))
        .limit(1)
    : [];
  const uebersprungen =
    n !== undefined && n.text === null && n.skizzeId === null;
  return {
    phase: !n ? "nacherzaehlung" : !r ? "reibung" : "fertig",
    ausgelassen: (session.plan ?? []).filter((p) => p.status === "ausgelassen").map((p) => p.nr),
    rueckmeldung: n?.bewertung ?? null,
    nacherzaehlung:
      n && !uebersprungen ? { text: n.text, skizzeId: n.skizzeId } : null,
    nacherzaehlungOffen: r !== undefined && uebersprungen,
  };
}

/**
 * Ob die Session jetzt eine Nacherzählung annimmt: im Abschluss, laufend, oder übersprungen und zum Nachholen. Ticket 33:
 * Eine abgeschlossene Session lässt sich beim Wiederholen jederzeit nochmals nacherzählen, dann ohne Überspringen
 * (03-lernablauf.md, "Session nacherzählen").
 */
function nimmtNacherzaehlung(
  session: Session,
  abschluss: Abschluss | null,
  ueberspringen: boolean,
): boolean {
  if (!abschluss) return false;
  if (abschluss.phase === "nacherzaehlung") return session.status === "laeuft";
  if (abschluss.nacherzaehlungOffen) return true;
  return !ueberspringen && session.status === "abgeschlossen";
}

/** Wege zu Nacherzählung und Reibungsfrage einer Session. */
export function abschlussRouten({ db, gateway }: { db: Datenbank; gateway: Gateway }) {
  const routen = new Hono<Angemeldet>();

  // Die Nacherzählung: Turny bewertet sie pro Schritt und pro Lernziel. Jedes richtig nacherzählte Lernziel sitzt danach
  // ohne Hilfe, auch wenn anderes fehlt, ausser dem zuletzt gelernten (03-lernablauf.md, Punkt 7). Überspringen geht.
  routen.post("/sessions/:id/nacherzaehlung", async (c) => {
    const { personId } = c.var;
    const sessionId = idAusPfad(c);
    if (!sessionId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const eingabe = nacherzaehlungEingabeSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const vorher = await alsPerson(db, personId, async (tx) => {
      const lage = await lageLesen(tx, personId, sessionId);
      if (!lage) return { fehler: "nicht_gefunden" as const };
      if (
        !nimmtNacherzaehlung(
          lage.session,
          await abschlussLesen(tx, lage.session),
          "ueberspringen" in eingabe.data,
        )
      )
        return { fehler: "bereits_erledigt" as const };
      // Ticket 27: Die Skizze zur Nacherzählung muss der Person gehören und neu gezeichnet sein, wie bei einer Antwort.
      const skizzeId = "skizzeId" in eingabe.data ? (eingabe.data.skizzeId ?? null) : null;
      const treffer =
        skizzeId === null
          ? []
          : await tx
              .select({ png: skizze.vorschau })
              .from(skizze)
              .leftJoin(nachricht, eq(nachricht.skizzeId, skizze.id))
              .where(and(eq(skizze.id, skizzeId), eq(skizze.unterSkizzen, false), isNull(nachricht.id)));
      const gefunden = treffer.at(0);
      if (skizzeId !== null && !gefunden) return { fehler: "ungueltige_eingabe" as const };
      return { lage, versuche: await versucheIn(tx, sessionId), skizze: skizzeId && gefunden ? { id: skizzeId, png: gefunden.png } : null };
    });
    if (vorher.fehler !== undefined) {
      return c.json<Fehler>(
        { code: vorher.fehler },
        vorher.fehler === "nicht_gefunden"
          ? 404
          : vorher.fehler === "ungueltige_eingabe"
            ? 400
            : 409,
      );
    }
    const { lage, versuche, skizze: mitSkizze } = vorher;

    const text =
      "ueberspringen" in eingabe.data
        ? null
        : (eingabe.data.text ?? "") || null;
    let urteil: {
      rueckmeldung: NacherzaehlungSchritt[];
      richtig: string[];
    } | null = null;
    if (text !== null || mitSkizze !== null) {
      const plan = lage.session.plan ?? [];
      const kurznummern = lernzieleDesPlans(lage).map((l) => l.kurznummer);
      try {
        const antwort = await gateway.geformt(
          nacherzaehlungAuftrag(
            personId,
            lage,
            versuche,
            text,
            mitSkizze?.png ?? null,
          ),
          urteilSchemaFuer(
            plan.map((p) => p.nr),
            kurznummern,
          ),
        );
        urteil = {
          rueckmeldung: plan.map((p) => {
            const s = antwort.schritte.find((x) => x.nr === p.nr);
            return { nr: p.nr, name: p.name, kam: s?.kam ?? "", fehlte: s?.fehlte ?? "" };
          }),
          richtig: antwort.lernziele.filter((l) => l.richtig).map((l) => l.lernziel),
        };
      } catch (fehler) {
        if (fehler instanceof KostenlimitErreicht) return c.json<Fehler>({ code: "kostenlimit_erreicht" }, 429);
        if (fehler instanceof KeinSchluessel) return c.json<Fehler>({ code: "kein_schluessel" }, 503);
        if (!(fehler instanceof FormFehler)) {
          console.error("Turny konnte die Nacherzählung nicht bewerten:", fehler);
          return c.json<Fehler>({ code: "turny_fehler" }, 502);
        }
        // Der Text bleibt gespeichert, auch ohne Bewertung.
        console.warn("Nacherzählung ohne Bewertung, das Urteil hatte zweimal nicht die verlangte Form:", fehler.message);
      }
    }

    const abschluss = await alsPerson(db, personId, async (tx) => {
      await tx
        .insert(nacherzaehlung)
        .values({
          personId,
          sessionId,
          text,
          skizzeId: mitSkizze?.id ?? null,
          bewertung: urteil?.rueckmeldung ?? null,
        });
      const ausgenommen = zuletztGelernt(versuche);
      // Ticket 180: Im freien Lernen ändert die Nacherzählung den Stand keines Lernziels.
      for (const l of lage.session.planAn ? lernzieleDesPlans(lage) : []) {
        if (!urteil?.richtig.includes(l.kurznummer) || l.kurznummer === ausgenommen || l.stand === "selbst") continue;
        await tx.update(lernziel).set({ stand: "unaided" }).where(eq(lernziel.id, l.id));
      }
      return abschlussLesen(tx, lage.session);
    });
    return c.json<Abschluss | null>(abschluss);
  });

  // Die Reibungsfrage nach der Nacherzählung: Reibungspunkte und freier Text, für Leitfrage 1. Überspringen geht.
  routen.post("/sessions/:id/reibung", async (c) => {
    const { personId } = c.var;
    const sessionId = idAusPfad(c);
    if (!sessionId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const eingabe = reibungEingabeSchema.safeParse(
      await c.req.json().catch(() => null),
    );
    if (!eingabe.success)
      return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const ergebnis = await alsPerson(
      db,
      personId,
      async (tx): Promise<Abschluss | Fehler> => {
        const lage = await lageLesen(tx, personId, sessionId);
        if (!lage) return { code: "nicht_gefunden" };
        if (
          lage.session.status !== "laeuft" ||
          (await abschlussLesen(tx, lage.session))?.phase !== "reibung"
        )
          return { code: "bereits_erledigt" };
        const antwort =
          "ueberspringen" in eingabe.data
            ? { punkte: [], text: "", uebersprungen: true }
            : { ...eingabe.data, uebersprungen: false };
        await tx
          .insert(reibung)
          .values({
            personId,
            sessionId,
            ...antwort,
            punkte: [...new Set(antwort.punkte)],
          });
        // Erst jetzt ist die Session abgeschlossen (Entscheid vom 14.12.2026).
        await tx
          .update(sessionTabelle)
          .set({ status: "abgeschlossen" })
          .where(eq(sessionTabelle.id, sessionId));
        return (
          (await abschlussLesen(tx, lage.session)) ?? { code: "nicht_gefunden" }
        );
      },
    );
    if ("code" in ergebnis)
      return c.json<Fehler>(
        ergebnis,
        ergebnis.code === "nicht_gefunden" ? 404 : 409,
      );
    return c.json<Abschluss>(ergebnis);
  });

  // "Weitermachen" auf Heute: zuerst die Sessions mit übersprungener Nacherzählung, dann die unterbrochenen (Ticket 27).
  // Eine übersprungene Nacherzählung bietet Turny so beim nächsten Mal zuerst an (Entscheid vom 14.12.2026, Ort nach dem
  // Mockup: Etikett "Nacherzählung offen" und Knopf "Nacherzählen").
  routen.get("/weitermachen", async (c) => {
    const liste = await alsPerson(
      db,
      c.var.personId,
      async (tx): Promise<Weitermachen> => {
        const abgeschlossen = await tx
          .select({
            id: sessionTabelle.id,
            themaId: sessionTabelle.themaId,
            name: sessionTabelle.name,
          })
          .from(sessionTabelle)
          .where(
            and(
              eq(sessionTabelle.status, "abgeschlossen"),
              isNotNull(sessionTabelle.abschliessenAm),
            ),
          )
          .orderBy(desc(sessionTabelle.angelegtAm), desc(sessionTabelle.id));
        const unterbrochen = await tx
          .select({
            id: sessionTabelle.id,
            themaId: sessionTabelle.themaId,
            name: sessionTabelle.name,
          })
          .from(sessionTabelle)
          .where(eq(sessionTabelle.status, "unterbrochen"))
          .orderBy(desc(sessionTabelle.angelegtAm), desc(sessionTabelle.id));
        const offen: Weitermachen = [];
        for (const k of abgeschlossen) {
          const [n] = await tx
            .select({
              text: nacherzaehlung.text,
              skizzeId: nacherzaehlung.skizzeId,
            })
            .from(nacherzaehlung)
            .where(eq(nacherzaehlung.sessionId, k.id))
            .orderBy(desc(nacherzaehlung.zeitpunkt))
            .limit(1);
          if (n && n.text === null && n.skizzeId === null)
            offen.push({
              id: k.id,
              themaId: k.themaId,
              name: k.name,
              art: "nacherzaehlung",
            });
        }
        return [
          ...offen,
          ...unterbrochen.map((u) => ({ ...u, art: "unterbrochen" as const })),
        ];
      },
    );
    return c.json<Weitermachen>(liste);
  });

  // Ticket 33: die abgeschlossenen Sessions zum Nacherzählen beim Wiederholen. Offene Nacherzählungen zuerst, wie im
  // Mockup ("Nächste Session nacherzählen" nimmt eine noch nicht nacherzählte), dann die neueste zuerst.
  routen.get("/wiederholen/sessions", async (c) => {
    const liste = await alsPerson(db, c.var.personId, async (tx): Promise<WiederholSession[]> => {
      const sessions = await tx
        .select({
          id: sessionTabelle.id,
          name: sessionTabelle.name,
          themaId: sessionTabelle.themaId,
          thema: thema.name,
          datum: sql<string>`to_char(${sessionTabelle.angelegtAm}, 'YYYY-MM-DD')`,
        })
        .from(sessionTabelle)
        .leftJoin(thema, eq(thema.id, sessionTabelle.themaId))
        .where(eq(sessionTabelle.status, "abgeschlossen"))
        .orderBy(desc(sessionTabelle.angelegtAm), desc(sessionTabelle.id));
      const ergebnis: WiederholSession[] = [];
      for (const s of sessions) {
        const schritte = await tx
          .select({ name: schritt.name })
          .from(schritt)
          .where(eq(schritt.sessionId, s.id))
          .orderBy(asc(schritt.nr));
        const [n] = await tx
          .select({ text: nacherzaehlung.text, skizzeId: nacherzaehlung.skizzeId })
          .from(nacherzaehlung)
          .where(eq(nacherzaehlung.sessionId, s.id))
          .orderBy(desc(nacherzaehlung.zeitpunkt))
          .limit(1);
        ergebnis.push({
          ...s,
          schritte: schritte.map((x) => x.name),
          nacherzaehlungOffen: !n || (n.text === null && n.skizzeId === null),
        });
      }
      return [...ergebnis.filter((e) => e.nacherzaehlungOffen), ...ergebnis.filter((e) => !e.nacherzaehlungOffen)];
    });
    return c.json<WiederholSession[]>(liste);
  });

  return routen;
}
