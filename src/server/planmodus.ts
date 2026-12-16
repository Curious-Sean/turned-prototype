import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { AppDb } from "./db/client";
import { schritt, schrittLernziel, session } from "./db/schema";
import { grundlagenAnlegen, neueGrundlageSchema, reihenfolgeZeile, type Lage } from "./plan";
import { turnyOrdnet } from "./themenplan";
import { anstehendesLernziel } from "./steuerung";
import type { Versuch } from "./versuch";
import type { PlanSchritt } from "../shared/schemas";

// Planmodus, Ticket 83. Siehe 03-lernablauf.md, "Einstellungen der Session": Im Planmodus bespricht die Person den Plan
// mit Turny. Turny schreibt den geänderten Plan in den Tag <plan>, der Code prüft und speichert ihn. Nur im Planmodus
// nimmt der Code eine Planänderung an, das setzt `planAendern` durch, nicht der Prompt (ADR 0002). Erledigte und
// ausgelassene Schritte bleiben, wie sie sind. Vorbild ist der Modus "Outline" im Mastery Path von DeepTutor.

/**
 * Die Regeln für den Planmodus. Stehen in den Regeln des Schritts, damit Werkzeuge, `tool_choice` und der Anfang der
 * Anfrage im Planmodus gleich bleiben und der Cache gilt (01-architektur.md, "Caching"). Den Modus selbst nennt die
 * Vorgabe in <sitzung>.
 */
export const PLANMODUS_REGELN = `Planmodus:
Die Vorgabe "Planmodus" heisst: Die Person bespricht ihren Plan mit dir, etwa "zuerst X, Y weglassen, Z genauer". Die offene Frage ruht, bis sie mit "Weiter lernen" zurückkehrt. Du stellst keine Lernfragen und bewertest nichts.
- Ist ihr Wunsch klar, ändere den Plan danach: Schritte, Reihenfolge und Grundlagen. Sag in ein bis zwei Sätzen, was sich ändert, und schreib den ganzen neuen Plan ans Ende deiner Antwort in den Tag <plan>. Die Person sieht ihn sofort oben als Graph.
- Ist er unklar, frag in einem Satz nach, was sie meint, ohne Tag <plan>.
Die Vorgabe nennt die Reihenfolge im Plan des Themas, den die Person mit dir teilt. Halte sie ein, ausser die Person wünscht etwas anderes. Deine neue Reihenfolge gilt danach auch im Plan des Themas.
Im Tag <plan> steht JSON ohne Codeblock, in dieser Form:
<plan>{"neueGrundlagen":[{"kurz":"G1","wortlaut":"...","denkstufe":"understand","erkennbarAn":"...","fuer":["L2"]}],"schritte":[{"schritt":2,"name":"...","lernziele":["G1","L2"],"voraussetzungen":[1]}]}</plan>
- "schritte": jeder Schritt, der noch offen ist oder läuft, in der neuen Reihenfolge. Erledigte und ausgelassene Schritte bleiben vorn und hinten, wie sie sind, und stehen nicht darin.
- "schritt": die Nummer des bisherigen Schritts, den du behältst, umbenennst oder verschiebst. Ein neuer Schritt hat kein Feld "schritt". Ein bisheriger Schritt, den du nicht nennst, fällt weg. Seine Lernziele, die in keinem anderen Schritt stehen, gelten als ausgelassen und kommen beim Wiederholen. Fällt der laufende Schritt weg, beginnt der erste Schritt deiner Liste.
- "name": worum es im Schritt geht, höchstens 6 Wörter.
- "lernziele": die Kurznummern, die der Schritt trägt. Jede steht in höchstens einem Schritt. Mit Thema trägt jeder Schritt mindestens eine, ohne Thema keine. Kurznummern erledigter und ausgelassener Schritte nimmst du nicht auf.
- "neueGrundlagen": was ein Lernziel voraussetzt, das kein Lernziel des Themas abdeckt, wie beim Plan: "kurz" als G1, G2 und so weiter, "wortlaut", "denkstufe", "erkennbarAn" und unter "fuer" die Kurznummern, die es voraussetzen. Jede neue Grundlage steht in einem Schritt.
- "voraussetzungen": die Nummern früherer Schritte im neuen Plan, auf denen der Schritt aufbaut. Die Vorgabe nennt, ab welcher Nummer deine Schritte zählen.`;

/** Der Tag mit Turnys geändertem Plan. */
const PLAN_TAG = /<plan>([\s\S]*?)<\/plan>/;

/** Die Vorgabe in <sitzung> im Planmodus. Die Schritte von Turnys Liste zählen hinter den erledigten. */
export function planmodusVorgabe(lage: Lage): string {
  const erledigt = (lage.session.plan ?? []).filter((p) => p.status === "erledigt").length;
  const zeilen = [`Vorgabe: Planmodus. Deine Schritte im Tag <plan> zählen ab Nummer ${String(erledigt + 1)}.`];
  // Ticket 218: Was die Person seit dem Start der Session im Plan des Themas geändert hat, gilt, sobald sie hier den Plan ändert.
  if (lage.themenplan) zeilen.push(reihenfolgeZeile(lage));
  return zeilen.join("\n");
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
 * oder ausgelassenen. Mit Thema trägt jeder Schritt ein Lernziel, ohne Thema keiner.
 */
function planAenderungSchema(lage: Lage) {
  const plan = lage.session.plan ?? [];
  const mitThema = lage.thema !== null;
  const beweglich = new Set(plan.filter((p) => p.status === "offen" || p.status === "laeuft").map((p) => p.nr));
  const fest = new Set(plan.filter((p) => !beweglich.has(p.nr)).flatMap((p) => p.lernziele.map((l) => l.kurznummer)));
  const bekannt = new Set(lage.lernziele.filter((l) => !l.ausKontextEntfernt).map((l) => l.kurznummer));
  return z
    .object({
      neueGrundlagen: z.array(neueGrundlageSchema).max(mitThema ? 10 : 0).default([]),
      schritte: z.array(geaenderterSchrittSchema).min(1).max(20),
    })
    .superRefine((a, ctx) => {
      const fehler = (message: string) => {
        ctx.addIssue({ code: "custom", message });
      };
      const neu = new Set(a.neueGrundlagen.map((g) => g.kurz));
      const imPlan = a.schritte.flatMap((s) => s.lernziele);
      const genannt = a.schritte.flatMap((s) => (s.schritt === undefined ? [] : [s.schritt]));
      for (const nr of genannt) if (!beweglich.has(nr)) fehler(`Schritt ${String(nr)} ist kein offener oder laufender Schritt.`);
      for (const nr of new Set(genannt)) if (genannt.filter((x) => x === nr).length > 1) fehler(`Schritt ${String(nr)} steht mehrmals im Plan.`);
      for (const k of imPlan) {
        if (fest.has(k)) fehler(`${k} gehört zu einem erledigten oder ausgelassenen Schritt.`);
        else if (!bekannt.has(k) && !neu.has(k)) fehler(`${k} ist weder ein Lernziel des Themas noch eine neue Grundlage.`);
      }
      for (const k of new Set(imPlan)) if (imPlan.filter((x) => x === k).length > 1) fehler(`${k} steht in mehr als einem Schritt.`);
      for (const k of neu) if (!imPlan.includes(k)) fehler(`${k} fehlt im Plan.`);
      if (mitThema) {
        a.schritte.forEach((s, i) => {
          if (s.lernziele.length === 0) fehler(`Schritt ${String(i + 1)} deiner Liste trägt kein Lernziel.`);
        });
      } else if (imPlan.length > 0) {
        fehler("Ohne Thema tragen die Schritte keine Lernziele.");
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
 * Speichert Turnys geänderten Plan, aber nur im Planmodus. Ausserhalb weist es die Änderung ab und ändert nichts.
 * Die neue Reihenfolge: erledigte Schritte, Turnys Liste, ausgelassene Schritte. Ein weggefallener Schritt mit offenen
 * Lernzielen gilt als ausgelassen, wie beim Abschliessen (03-lernablauf.md). Läuft danach kein Schritt mehr, läuft der
 * erste von Turnys Liste. Prüft den Plan an der Lage in `tx`, nicht an der vor Turnys Antwort.
 */
export async function planAendern(
  tx: AppDb,
  ort: { personId: string; sessionId: string },
  antwort: string,
  lageLesen: () => Promise<Lage | null>,
  versuche: Versuch[],
): Promise<"geaendert" | "nicht_im_planmodus" | "ungueltig"> {
  const { personId, sessionId } = ort;
  // Sperrt die Session: "Weiter lernen" wartet, bis die Änderung gespeichert ist, oder die Änderung kommt zu spät.
  const [s] = await tx.select({ planmodus: session.planmodus }).from(session).where(eq(session.id, sessionId)).for("update");
  if (!s?.planmodus) return "nicht_im_planmodus";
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

  const zeilen = await tx
    .select({ id: schritt.id, nr: schritt.nr })
    .from(schritt)
    .where(eq(schritt.sessionId, sessionId));
  const idVonNr = new Map(zeilen.map((z) => [z.nr, z.id]));
  const zuLoeschen = [...weg].filter(([, w]) => w === "loeschen").map(([nr]) => idVonNr.get(nr) ?? "");
  if (zuLoeschen.length > 0) await tx.delete(schritt).where(inArray(schritt.id, zuLoeschen));
  // Die Nummern sind pro Session eindeutig. Erst alle aus dem Weg, dann neu vergeben.
  await tx.update(schritt).set({ nr: sql`-${schritt.nr}` }).where(eq(schritt.sessionId, sessionId));

  const neuNr = new Map<number, number>();
  vorn.forEach((p, i) => neuNr.set(p.nr, i + 1));
  const ab = vorn.length + 1;
  aenderung.schritte.forEach((x, i) => {
    if (x.schritt !== undefined) neuNr.set(x.schritt, ab + i);
  });
  hinten.forEach((p, i) => neuNr.set(p.nr, ab + aenderung.schritte.length + i));
  const umgerechnet = (p: PlanSchritt, nr: number) =>
    p.voraussetzungen.flatMap((v) => {
      const n = neuNr.get(v);
      return n !== undefined && n < nr ? [n] : [];
    });
  for (const p of [...vorn, ...hinten]) {
    const nr = neuNr.get(p.nr) ?? 0;
    const status = statusVon(p) === "ausgelassen" ? ("ausgelassen" as const) : ("erledigt" as const);
    await tx
      .update(schritt)
      .set({ nr, status, voraussetzungen: umgerechnet(p, nr) })
      .where(eq(schritt.id, idVonNr.get(p.nr) ?? ""));
  }

  const idVon = await grundlagenAnlegen(tx, personId, lage, aenderung.neueGrundlagen);
  const ausDemKontext = lage.lernziele.filter((l) => l.ausKontextEntfernt).map((l) => l.id);
  for (const [i, x] of aenderung.schritte.entries()) {
    const nr = ab + i;
    const bisher = plan.find((p) => p.nr === x.schritt);
    const werte = {
      nr,
      name: x.name,
      status: bisher?.status === "laeuft" || (!laeuftNoch && i === 0) ? ("laeuft" as const) : ("offen" as const),
      voraussetzungen: [...new Set(x.voraussetzungen)].filter((v) => v >= 1 && v < nr).sort((a, b) => a - b),
    };
    let id = bisher ? (idVonNr.get(bisher.nr) ?? "") : "";
    if (bisher) await tx.update(schritt).set(werte).where(eq(schritt.id, id));
    else {
      const [neu] = await tx.insert(schritt).values({ personId, sessionId, ...werte }).returning({ id: schritt.id });
      if (!neu) throw new Error("Schritt nicht gespeichert");
      id = neu.id;
    }
    // Lernziele, die die Person aus dem Kontext entfernt hat, sieht Turny nicht. Sie bleiben, wo sie waren.
    await tx
      .delete(schrittLernziel)
      .where(
        and(
          eq(schrittLernziel.schrittId, id),
          ausDemKontext.length > 0 ? notInArray(schrittLernziel.lernzielId, ausDemKontext) : undefined,
        ),
      );
    const lernzielIds = x.lernziele.map((k) => idVon.get(k) ?? "").filter((l) => l !== "");
    if (lernzielIds.length > 0) {
      await tx.insert(schrittLernziel).values(lernzielIds.map((lernzielId) => ({ personId, schrittId: id, lernzielId })));
    }
  }
  // Ticket 218: Turnys neue Reihenfolge gilt auch im gemeinsamen Plan des Themas.
  const reihenfolge = aenderung.schritte.flatMap((x) => x.lernziele.map((k) => idVon.get(k) ?? "")).filter((l) => l !== "");
  if (lage.thema) await turnyOrdnet(tx, personId, lage.thema.id, reihenfolge);
  // Lernziele, die Turny in seine Liste nahm, gehören nur noch dorthin, auch wenn ein weggefallener Schritt sie trug.
  const verschoben = [...imPlan].map((k) => idVon.get(k) ?? "").filter((l) => l !== "");
  const behaltenIds = [...vorn, ...hinten].map((p) => idVonNr.get(p.nr) ?? "");
  if (verschoben.length > 0 && behaltenIds.length > 0) {
    await tx
      .delete(schrittLernziel)
      .where(and(inArray(schrittLernziel.schrittId, behaltenIds), inArray(schrittLernziel.lernzielId, verschoben)));
  }
  return "geaendert";
}
