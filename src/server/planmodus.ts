import { eq } from "drizzle-orm";
import { z } from "zod";
import { anweisung, type Anweisungen } from "./anweisungen";
import type { AppDb } from "./db/client";
import { session } from "./db/schema";
import { grundlagenAnlegen, mitLernzielen, neueGrundlageSchema, pfeilKurzSchema, pfeileAusKurz, pfeilMaengel, reihenfolgeZeile, type Lage } from "./plan";
import { besitzerInSession } from "./lernziel-besitz";
import { turnySetztPfeile } from "./pfeile";
import { neuNummerieren, planSchreiben, type Planzeile } from "./plan-schreiben";
import { gruppenAusSchritten, themenplanLesen, turnyOrdnet } from "./themenplan";
import { anstehendesLernziel } from "./steuerung";
import type { Versuch } from "./versuch";
import type { PlanSchritt } from "../shared/schemas";

// Planmodus, Ticket 83. Siehe 03-lernablauf.md, "Einstellungen der Session": Im Planmodus bespricht die Person den Plan
// mit Turny. Turny schreibt den geänderten Plan in den Tag <plan>, der Code prüft und speichert ihn. Nur im Planmodus und
// auf einen Wunsch, den der Entscheider im Hauptchat erkannt hat (Ticket 554), nimmt der Code eine Planänderung an, das setzt
// `planAendern` durch, nicht der Prompt (ADR 0002). Erledigte und
// ausgelassene Schritte bleiben, wie sie sind. Vorbild ist der Modus "Outline" im Mastery Path von DeepTutor.

/** Woher eine Planänderung kommt: aus dem Planmodus oder aus einem Wunsch, den der Entscheider im Hauptchat erkannt hat (Ticket 554). */
export type PlanAnlass = "planmodus" | "planwunsch";

/** Der Tag <plan>, gleich für jeden Anlass. */
const PLAN_REGELN = `Änderst du den Plan, schreib den ganzen neuen Plan ans Ende deiner Antwort in den Tag <plan>. Die Person sieht ihn sofort oben als Graph. Änderst du nichts, fehlt der Tag.
Die Vorgabe nennt die Reihenfolge im Plan des Themas, den die Person mit dir teilt. Deine neue Reihenfolge gilt danach auch dort.
Ein Pfeil zwischen Lernzielen zeigt, was worauf aufbaut: Ein Pfeil von L3 zu L5 heisst, L5 baut auf L3 auf. Die Vorgabe nennt die bisherigen Pfeile. Bittet die Person um eine Verbindung, etwa "Verbinde L3 mit L5", setzt du den Pfeil unter "pfeileSetzen". Soll eine Verbindung weg, nennst du sie unter "pfeileEntfernen". Ohne Lernziele bleiben beide Felder leer.
Im Tag <plan> steht JSON ohne Codeblock, in dieser Form:
<plan>{"neueGrundlagen":[{"kurz":"G1","wortlaut":"...","denkstufe":"understand","erkennbarAn":"...","fuer":["L2"]}],"pfeileSetzen":[{"von":"L3","nach":"L5"}],"pfeileEntfernen":[],"schritte":[{"schritt":2,"name":"...","lernziele":["G1","L2"],"voraussetzungen":[1]}]}</plan>
- "schritte": jede Lernzielgruppe, die noch offen ist oder läuft, in der neuen Reihenfolge. Erledigte und ausgelassene Lernzielgruppen bleiben vorn und hinten, wie sie sind, und stehen nicht darin.
- "schritt": die Nummer der bisherigen Lernzielgruppe, die du behältst, umbenennst oder verschiebst. Eine neue Lernzielgruppe hat kein Feld "schritt". Eine bisherige Lernzielgruppe, die du nicht nennst, fällt weg. Ihre Lernziele, die in keiner anderen Lernzielgruppe stehen, gelten als ausgelassen und kommen beim Wiederholen. Fällt die laufende Lernzielgruppe weg, beginnt die erste Lernzielgruppe deiner Liste.
- "name": worum es in der Lernzielgruppe geht, höchstens 6 Wörter.
- "lernziele": die Kurznummern, die die Lernzielgruppe trägt. Jede steht in höchstens einer Lernzielgruppe. Hat die Session Lernziele, ihres Themas oder eigene, trägt jede Lernzielgruppe mindestens eine, sonst keine. Kurznummern erledigter und ausgelassener Lernzielgruppen nimmst du nicht auf.
- "neueGrundlagen": was ein Lernziel voraussetzt, das kein Lernziel des Themas abdeckt, wie beim Plan: "kurz" als G1, G2 und so weiter, "wortlaut", "denkstufe", "erkennbarAn" und unter "fuer" die Kurznummern, die es voraussetzen. Jede neue Grundlage steht in einer Lernzielgruppe.
- "voraussetzungen": die Nummern früherer Lernzielgruppen im neuen Plan, auf denen die Lernzielgruppe aufbaut. Die Vorgabe nennt, ab welcher Nummer deine Lernzielgruppen zählen.
Ende: deine Antwort zum Plan, nach einer Änderung mit dem Tag <plan>, ohne Tag <frage>.`;

/**
 * Die Regeln für den Planmodus. Stehen mit der Vorgabe in <sitzung>, damit Werkzeuge, `tool_choice` und der Anfang der
 * Anfrage im Planmodus gleich bleiben und der Cache gilt (01-architektur.md, "Caching"). Der Tag <plan> ist gesperrt,
 * das Verhalten im Gespräch ersetzt ein eigener Text (Ticket 531).
 */
export const planmodusRegeln = (anweisungen: Anweisungen) => `Die Person bespricht ihren Plan mit dir, etwa "zuerst X, Y weglassen, Z genauer". Die offene Frage ruht, bis sie mit "Weiter lernen" zurückkehrt.
${anweisung(anweisungen, "planmodus")}
${PLAN_REGELN}`;

/**
 * Ticket 554: die Regeln für einen Wunsch aus dem Hauptchat. Turny setzt ihn um, ohne nachzufragen, denn "Rückgängig"
 * steht darunter. Ein eigener Text zum Planmodus gilt auch hier, ausser für das Nachfragen.
 */
export const planwunschRegeln = (anweisungen: Anweisungen) => `Die Person hat im Lerngespräch gesagt, was an ihrem Plan anders sein soll. Der Code speichert deine Änderung sofort und zeigt darunter "Plan geändert" mit dem Knopf "Rückgängig".
${anweisungen.planmodus === undefined ? "" : `${anweisungen.planmodus}\n`}Setz den Wunsch in seiner naheliegendsten Lesart um: Lernzielgruppen, Reihenfolge, Grundlagen und Pfeile zwischen Lernzielen. Was der Wunsch nicht berührt, bleibt, auch die Reihenfolge im Plan des Themas. Sag in ein bis zwei Aussagesätzen, was sich ändert.
Lässt er sich im Plan nicht umsetzen, sag in einem Satz, warum.
${PLAN_REGELN}`;

/** Ticket 557: Zeilen der Vorgabe, wenn die Eingabe eine Antwort und einen Wunsch zum Plan enthält. */
export const PLANWUNSCH_FOLGT = "Die Eingabe enthält neben der Antwort einen Wunsch zum Plan. Der Code ändert den Plan gleich nach deiner Nachricht. Reagier nur auf die Antwort und fahr fort, wie die Vorgabe sagt.";
export const ANTWORT_SCHON_BEWERTET = "Die Eingabe enthält neben dem Wunsch eine Antwort auf deine Frage. Auf sie hast du schon reagiert, hier geht es nur um den Plan.";

/** Der Tag mit Turnys geändertem Plan. */
const PLAN_TAG = /<plan>([\s\S]*?)<\/plan>/;

/** Die Vorgabe in <sitzung> für eine Planänderung. Die Schritte von Turnys Liste zählen hinter den erledigten. */
export function planmodusVorgabe(lage: Lage, anlass: PlanAnlass): string {
  const erledigt = (lage.session.plan ?? []).filter((p) => p.status === "erledigt").length;
  const zeilen = [`Vorgabe: ${anlass === "planmodus" ? "Planmodus" : "Planwunsch"}. Deine Lernzielgruppen im Tag <plan> zählen ab Nummer ${String(erledigt + 1)}.`];
  // Ticket 218: Was die Person seit dem Start der Session im Plan des Themas geändert hat, gilt, sobald sie hier den Plan ändert.
  if (lage.themenplan) zeilen.push(reihenfolgeZeile(lage), pfeileZeile(lage));
  else if (mitLernzielen(lage)) zeilen.push(pfeileZeile(lage));
  return zeilen.join("\n");
}

/** Ticket 378: die Pfeile im Plan des Themas als Kurznummern, damit Turny sie setzen und entfernen kann. Ohne Thema die im Plan der Session (Ticket 381). */
function pfeileZeile(lage: Lage): string {
  const kurznummerVon = new Map(lage.lernziele.filter((l) => !l.ausKontextEntfernt).map((l) => [l.id, l.kurznummer]));
  const pfeile = lage.pfeile.flatMap((p) => {
    const [von, nach] = [kurznummerVon.get(p.von), kurznummerVon.get(p.nach)];
    return von !== undefined && nach !== undefined ? [`${von} zu ${nach}`] : [];
  });
  return `Pfeile im Plan ${lage.themenplan ? "des Themas" : "der Session"}: ${pfeile.length === 0 ? "(keine)" : pfeile.join(", ")}`;
}

/** Ein Schritt in Turnys geändertem Plan. */
const geaenderterSchrittSchema = z.object({
  schritt: z.number().int().positive().optional(),
  name: z.string().trim().min(1).max(120),
  lernziele: z.array(z.string()).max(20),
  voraussetzungen: z.array(z.number().int()).default([]),
});

/**
 * Was Turny im Tag <plan> liefern muss, geprüft an der Lage: Bisherige Schritte nennt er nur, wenn sie offen sind oder
 * laufen, jeden höchstens einmal. Jede Kurznummer ist bekannt, steht in höchstens einem Schritt und in keinem erledigten
 * oder ausgelassenen. Mit Lernzielen, des Themas oder der Session (Ticket 293), trägt jeder Schritt eines, sonst keiner.
 */
function planAenderungSchema(lage: Lage) {
  const plan = lage.session.plan ?? [];
  const mitZielen = mitLernzielen(lage);
  const beweglich = new Set(plan.filter((p) => p.status === "offen" || p.status === "laeuft").map((p) => p.nr));
  const fest = new Set(plan.filter((p) => !beweglich.has(p.nr)).flatMap((p) => p.lernziele.map((l) => l.kurznummer)));
  const bekannt = new Set(lage.lernziele.filter((l) => !l.ausKontextEntfernt).map((l) => l.kurznummer));
  return z
    .object({
      neueGrundlagen: z.array(neueGrundlageSchema).max(mitZielen ? 10 : 0).default([]),
      pfeileSetzen: z.array(pfeilKurzSchema).max(mitZielen ? 60 : 0).default([]),
      pfeileEntfernen: z.array(pfeilKurzSchema).max(mitZielen ? 60 : 0).default([]),
      schritte: z.array(geaenderterSchrittSchema).min(1).max(20),
    })
    .superRefine((a, ctx) => {
      const fehler = (message: string) => {
        ctx.addIssue({ code: "custom", message });
      };
      const neu = new Set(a.neueGrundlagen.map((g) => g.kurz));
      const imPlan = a.schritte.flatMap((s) => s.lernziele);
      const genannt = a.schritte.flatMap((s) => (s.schritt === undefined ? [] : [s.schritt]));
      for (const nr of genannt) if (!beweglich.has(nr)) fehler(`Lernzielgruppe ${String(nr)} ist keine offene oder laufende Lernzielgruppe.`);
      for (const nr of new Set(genannt)) if (genannt.filter((x) => x === nr).length > 1) fehler(`Lernzielgruppe ${String(nr)} steht mehrmals im Plan.`);
      for (const k of imPlan) {
        if (fest.has(k)) fehler(`${k} gehört zu einer erledigten oder ausgelassenen Lernzielgruppe.`);
        else if (!bekannt.has(k) && !neu.has(k)) fehler(`${k} ist weder ein Lernziel des Themas noch eine neue Grundlage.`);
      }
      for (const k of new Set(imPlan)) if (imPlan.filter((x) => x === k).length > 1) fehler(`${k} steht in mehr als einer Lernzielgruppe.`);
      for (const k of neu) if (!imPlan.includes(k)) fehler(`${k} fehlt im Plan.`);
      for (const m of pfeilMaengel([...a.pfeileSetzen, ...a.pfeileEntfernen], new Set([...bekannt, ...neu]))) fehler(m);
      if (mitZielen) {
        a.schritte.forEach((s, i) => {
          if (s.lernziele.length === 0) fehler(`Lernzielgruppe ${String(i + 1)} deiner Liste trägt kein Lernziel.`);
        });
      } else if (imPlan.length > 0) {
        fehler("Ohne Lernziele tragen die Lernzielgruppen keine Lernziele.");
      }
    });
}

export type PlanAenderung = z.infer<ReturnType<typeof planAenderungSchema>>;

/**
 * Turnys geänderter Plan aus seiner Antwort. null: Die Antwort hat keinen Tag <plan>. Sonst der geprüfte Plan oder die
 * Mängel als Text für einen zweiten Anlauf.
 */
export function planAenderungLesen(antwort: string, lage: Lage): null | { plan: PlanAenderung } | { maengel: string } {
  const roh = PLAN_TAG.exec(antwort)?.[1];
  if (roh === undefined) return null;
  let json: unknown;
  try {
    json = JSON.parse(roh);
  } catch {
    return { maengel: "Der Inhalt des Tags <plan> ist kein gültiges JSON." };
  }
  const geprueft = planAenderungSchema(lage).safeParse(json);
  if (geprueft.success) return { plan: geprueft.data };
  return { maengel: geprueft.error.issues.map((i) => `- ${i.message}`).join("\n") };
}

/** Was mit einem bisherigen Schritt geschieht, den Turny nicht mehr nennt. */
function ohneSchritt(p: PlanSchritt, imPlan: Set<string>, versuche: Versuch[]): "loeschen" | "ausgelassen" | "erledigt" {
  const rest = p.lernziele.filter((l) => !imPlan.has(l.kurznummer));
  if (rest.length === 0 && p.status === "offen") return "loeschen";
  return anstehendesLernziel(rest, versuche) ? "ausgelassen" : "erledigt";
}

/**
 * Speichert Turnys geänderten Plan, aber nur im Planmodus oder auf einen erkannten Wunsch, solange die Session läuft.
 * Sonst weist es die Änderung ab und ändert nichts.
 * Die neue Reihenfolge: erledigte Schritte, Turnys Liste, ausgelassene Schritte. Ein weggefallener Schritt mit offenen
 * Lernzielen gilt als ausgelassen, wie beim Abschliessen (03-lernablauf.md). Läuft danach kein Schritt mehr, läuft der
 * erste von Turnys Liste. Prüft den Plan an der Lage in `tx`, nicht an der vor Turnys Antwort.
 */
export async function planAendern(
  tx: AppDb,
  ort: { personId: string; sessionId: string; stand: number; anlass: PlanAnlass },
  antwort: string,
  lageLesen: () => Promise<Lage | null>,
  versuche: Versuch[],
): Promise<"geaendert" | "nicht_erlaubt" | "ungueltig" | "veraltet"> {
  const { personId, sessionId } = ort;
  // Sperrt die Session: "Weiter lernen" wartet, bis die Änderung gespeichert ist, oder die Änderung kommt zu spät.
  const [s] = await tx
    .select({ planmodus: session.planmodus, planStand: session.planStand, status: session.status, abschliessenAm: session.abschliessenAm })
    .from(session)
    .where(eq(session.id, sessionId))
    .for("update");
  if (!s || (ort.anlass === "planmodus" ? !s.planmodus : s.status !== "laeuft" || s.abschliessenAm !== null)) return "nicht_erlaubt";
  // Ticket 223: Hat die Person den Plan von Hand geändert, während Turny schrieb, gilt ihre Änderung.
  if (s.planStand !== ort.stand) return "veraltet";
  const lage = await lageLesen();
  const gelesen = lage && planAenderungLesen(antwort, lage);
  if (!lage || !gelesen || !("plan" in gelesen)) return "ungueltig";
  const aenderung = gelesen.plan;
  const plan = lage.session.plan ?? [];
  const imPlan = new Set(aenderung.schritte.flatMap((x) => x.lernziele));
  const genannt = new Set(aenderung.schritte.flatMap((x) => (x.schritt === undefined ? [] : [x.schritt])));
  const weg = new Map(
    plan.filter((p) => (p.status === "offen" || p.status === "laeuft") && !genannt.has(p.nr)).map((p) => [p.nr, ohneSchritt(p, imPlan, versuche)]),
  );
  const statusVon = (p: PlanSchritt): PlanSchritt["status"] | "loeschen" => weg.get(p.nr) ?? p.status;
  const vorn = plan.filter((p) => statusVon(p) === "erledigt");
  const hinten = plan.filter((p) => statusVon(p) === "ausgelassen");
  const laeuftNoch = aenderung.schritte.some((x) => plan.find((p) => p.nr === x.schritt)?.status === "laeuft");

  const idVon = await grundlagenAnlegen(tx, personId, lage, aenderung.neueGrundlagen);
  const idsVon = (x: { lernziele: string[] }) => x.lernziele.flatMap((k) => idVon.get(k) ?? []);
  const verschoben = aenderung.schritte.flatMap(idsVon);
  // Ticket 218: Turnys neue Reihenfolge gilt auch im gemeinsamen Plan des Themas.
  if (lage.thema) {
    await turnyOrdnet(tx, personId, lage.thema.id, verschoben);
    await gruppenAusSchritten(tx, personId, lage.thema.id, aenderung.schritte, idVon);
  }
  await turnySetztPfeile(
    tx,
    personId,
    besitzerInSession(sessionId, lage.thema?.id ?? null),
    pfeileAusKurz(aenderung.pfeileSetzen, idVon),
    pfeileAusKurz(aenderung.pfeileEntfernen, idVon),
  );
  // Erst jetzt haben auch neue Grundlagen eine Lernzielgruppe im Thema.
  const gruppen = lage.thema ? (await themenplanLesen(tx, lage.thema.id)).plan.gruppen : [];

  const neu = neuNummerieren(vorn, aenderung.schritte.map((x) => x.schritt ?? null), hinten);
  // Lernziele, die Turny in seine Liste nahm, gehören nur noch dorthin, auch wenn ein weggefallener Schritt sie trug.
  const bleibt = (alt: PlanSchritt[], neue: PlanSchritt[], status: "erledigt" | "ausgelassen"): Planzeile[] =>
    neue.map((p, i) => ({
      schritt: { ...p, status, lernziele: p.lernziele.filter((l) => !verschoben.includes(l.id)) },
      alt: alt[i]?.nr ?? null,
    }));
  const ausDemKontext = new Set(lage.lernziele.filter((l) => l.ausKontextEntfernt).map((l) => l.id));
  const mitte = aenderung.schritte.map((x, i): Planzeile => {
    const nr = neu.ab + i;
    const bisher = plan.find((p) => p.nr === x.schritt);
    const ids = idsVon(x);
    return {
      schritt: {
        nr,
        name: x.name,
        status: bisher?.status === "laeuft" || (!laeuftNoch && i === 0) ? "laeuft" : "offen",
        voraussetzungen: [...new Set(x.voraussetzungen)].filter((v) => v >= 1 && v < nr).sort((a, b) => a - b),
        gruppe: gruppen.find((g) => g.lernziele.includes(ids[0] ?? ""))?.id ?? null,
        // Lernziele, die die Person aus dem Kontext entfernt hat, sieht Turny nicht. Sie bleiben in ihrem Schritt.
        lernziele: [...ids.map((id) => ({ id })), ...(bisher?.lernziele ?? []).filter((l) => ausDemKontext.has(l.id))],
      },
      alt: bisher?.nr ?? null,
    };
  });
  await planSchreiben(tx, { personId, sessionId }, plan, [...bleibt(vorn, neu.vorn, "erledigt"), ...mitte, ...bleibt(hinten, neu.hinten, "ausgelassen")]);
  await tx.update(session).set({ planStand: s.planStand + 1 }).where(eq(session.id, sessionId));
  return "geaendert";
}
