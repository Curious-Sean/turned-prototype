import { dateiseite } from "../../shared/seitenbereich";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { alsPerson, type Datenbank } from "../db/client";
import { dokument, person } from "../db/schema";
import type { Gateway } from "../gateway";
import { BILDKRITERIUM_MAX, type Beispieldokument, type Beispielseite } from "../../shared/schemas";
import type { Ablage } from "./ablage";
import { seitenAlsBilder } from "./material";

/**
 * Ticket 345: Regeln für das günstige Modell, das aus bis zu 3 Beispielseiten der Person den Satz vorschlägt, welche
 * Bilder für sie Lerninhalt sind. Jev bekommt später nur diesen Satz, an die Option "bildmodell" angehängt
 * (`leserfrageMit`). Das Beispiel ist die Regel aus dem Probelauf "eigene Kriterien" in Ticket 259, an der die Wirkung
 * auf ähnliche Seiten gemessen wurde.
 */
export const REGELN_BILDKRITERIUM = `Eine Person hat Seiten aus ihrem Lernmaterial als Beispiele markiert: Die Bilder auf diesen Seiten sind für sie Lerninhalt. Du siehst die Seiten als Bilder.

Ein anderes Modell entscheidet später für jede Seite ihrer Dokumente, ob ein Bildmodell die Bilder der Seite liest. Es sieht die Seiten einzeln und bekommt dazu nur deinen Satz, nie diese Beispielseiten.

Schreib den Satz als allgemeine Regel, welche Art von Bild für die Person Lerninhalt ist:
- Nenn die Darstellungsart, etwa Diagramm, Netz, Liste, Foto, Kurve oder Schema, und was sie zeigt, als Gattung wie Gene, Signalwege, Laborwerte oder Gewebe.
- Halte dich an das, was alle Beispielseiten gemeinsam haben. Eine allgemeine Regel passt auch auf ähnliche Seiten zu anderen Themen, darum stehen Thema, Namen und Beschriftungen einer einzelnen Seite nicht im Satz.

Beispiel für eine Regel: "Diagramme, die Gene, Loci oder Signalwege als Listen oder Netze zeigen."

Schreib einen Satz auf {sprache}, höchstens 30 Wörter, beginnend mit der Darstellungsart. Fertig ist der Satz, wenn er auf jede Beispielseite zutrifft.

Antworte mit JSON: {"satz": "<Regel>"}.`;

const SPRACHE = { de: "Deutsch", en: "Englisch" } as const;

const antwortSchema = z.object({ satz: z.string().trim().min(1) });

/** Eine Beispielseite gibt es nicht für die Person: fremdes oder fehlendes Dokument, kein PDF, Seite ausserhalb. */
export class BeispielseiteFehlt extends Error {
  override name = "BeispielseiteFehlt";
}

/**
 * Lässt das günstige Modell aus den Beispielseiten der Person einen Satz vorschlagen. `seiten` zählen wie im Original,
 * also ab der ersten Seite des Dokuments (Ticket 66). Der Aufruf geht über das Gateway und zählt in `tokenverbrauch`
 * mit Zweck "bildbeschreibung". Speichert nichts: Den Satz übernimmt erst die Person. Wirft `BeispielseiteFehlt` und
 * die Fehler des Gateways weiter, etwa `KostenlimitErreicht`, `KeinSchluessel` oder `KeineBilder`.
 */
export async function bildkriteriumVorschlagen(
  { db, ablage, gateway }: { db: Datenbank; ablage: Ablage; gateway: Gateway },
  personId: string,
  seiten: Beispielseite[],
): Promise<string> {
  const ids = [...new Set(seiten.map((s) => s.dokumentId))];
  const { dokumente, sprache } = await alsPerson(db, personId, async (tx) => {
    const dokumente = await tx
      .select({ id: dokument.id, art: dokument.art, ersteSeite: dokument.ersteSeite, originalseiten: dokument.originalseiten, seitenzahl: dokument.seitenzahl })
      .from(dokument)
      .where(and(inArray(dokument.id, ids), isNull(dokument.geloeschtAm)));
    const [p] = await tx.select({ sprache: person.sprache }).from(person).where(eq(person.id, personId));
    return { dokumente, sprache: p?.sprache ?? "de" };
  });

  const bilder: Uint8Array[] = [];
  for (const s of seiten) {
    const d = dokumente.find((x) => x.id === s.dokumentId);
    const inDatei = d ? dateiseite(d, s.seite) : null;
    if (!d || d.art !== "pdf" || inDatei === null) throw new BeispielseiteFehlt(`${s.dokumentId} S. ${String(s.seite)}`);
    for await (const { png } of seitenAlsBilder(await ablage.lesen(personId, d.id), [inDatei])) bilder.push(png);
  }
  const [erstes, ...weitere] = bilder;
  if (!erstes || bilder.length !== seiten.length) throw new BeispielseiteFehlt("Seite nicht gerendert");

  const { satz } = await gateway.geformt(
    {
      personId,
      zweck: "bildbeschreibung",
      regeln: REGELN_BILDKRITERIUM.replace("{sprache}", SPRACHE[sprache]),
      rahmen: "",
      verlauf: [
        {
          rolle: "person",
          text: `Die ${String(bilder.length)} Beispielseiten der Person.`,
          bild: { png: erstes },
          ...(weitere.length > 0 ? { weitereBilder: weitere.map((png) => ({ png })) } : {}),
        },
      ],
    },
    antwortSchema,
  );
  return satz.slice(0, BILDKRITERIUM_MAX);
}

/** Die PDFs der Person ausserhalb des Papierkorbs, neueste zuerst: aus ihnen wählt sie die Beispielseiten. */
export function beispieldokumenteLesen(db: Datenbank, personId: string): Promise<Beispieldokument[]> {
  return alsPerson(db, personId, (tx) =>
    tx
      .select({ id: dokument.id, dateiname: dokument.dateiname, ersteSeite: dokument.ersteSeite, originalseiten: dokument.originalseiten, seitenzahl: dokument.seitenzahl })
      .from(dokument)
      .where(and(eq(dokument.art, "pdf"), isNull(dokument.geloeschtAm)))
      .orderBy(desc(dokument.hochgeladenAm), desc(dokument.id)),
  );
}
