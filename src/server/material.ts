import { and, asc, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { AppDb } from "./db/client";
import { bildbeschreibung, dokument, seite } from "./db/schema";
import type { Dokumentart, Inhaltseintrag } from "../shared/schemas";

// Das eingelesene Material eines Themas oder einer Session: lesen, messen und als Text für einen einzelnen Auftrag. Wie
// eine Seite im Gespräch der Session steht, regelt `materialtext.ts`.

/**
 * Bis so viele Zeichen geht das Material ganz in den Kontext (ADR 0004, Ticket 409). Es zählen Seitentext und
 * Bildbeschreibung aller Seiten, also was im Kontext stünde. Darüber das Inhaltsverzeichnis, und Turny holt die Seiten
 * mit "Suche" und "Seiten lesen" (Ticket 55). Die Karteikarten bekommen darüber noch die Seiten, die in die Grenze passen.
 */
export const ZEICHEN_GANZ = 130_000;

/** Die Zeichen einer Seite, wie `ZEICHEN_GANZ` sie zählt. */
function zeichenDerSeite(s: { text: string; bild: string | null }): number {
  return s.text.length + (s.bild?.length ?? 0);
}

/** Die Zeichen des ganzen Materials, wie `ZEICHEN_GANZ` sie zählt. */
function zeichenDesMaterials(material: MaterialDokument[]): number {
  return material.reduce((summe, d) => summe + d.seiten.reduce((n, s) => n + zeichenDerSeite(s), 0), 0);
}

export interface MaterialDokument {
  id: string;
  art: Dokumentart;
  dateiname: string;
  seitenzahl: number;
  /** Erste Seite im Original, Ticket 66. */
  ersteSeite: number;
  /** Die Seiten im Original, nur bei Lücken (Ticket 629). */
  originalseiten: number[] | null;
  inhaltsverzeichnis: Inhaltseintrag[];
  /** `bild`: Beschreibung des günstigen Modells, wenn die Seite bildlastig ist (Ticket 08). */
  seiten: { nr: number; text: string; bild: string | null }[];
}

/** Das eingelesene Material der Dokumente unter `wo`, in der Reihenfolge des Hochladens, und ob noch eines eingelesen wird. */
export async function materialLesen(tx: AppDb, wo: SQL | undefined): Promise<{ material: MaterialDokument[]; liestEin: boolean }> {
  const dokumente = await tx
    .select({
      id: dokument.id,
      art: dokument.art,
      dateiname: dokument.dateiname,
      seitenzahl: dokument.seitenzahl,
      ersteSeite: dokument.ersteSeite,
      originalseiten: dokument.originalseiten,
      status: dokument.status,
      inhaltsverzeichnis: dokument.inhaltsverzeichnis,
    })
    .from(dokument)
    .where(wo)
    .orderBy(asc(dokument.hochgeladenAm), asc(dokument.id));
  const bereit = dokumente.filter((d) => d.status === "bereit");
  const seiten =
    bereit.length === 0
      ? []
      : await tx
          .select({ dokumentId: seite.dokumentId, nr: seite.nr, text: seite.text, bild: bildbeschreibung.text })
          .from(seite)
          .leftJoin(
            bildbeschreibung,
            and(eq(bildbeschreibung.dokumentId, seite.dokumentId), eq(bildbeschreibung.nr, seite.nr)),
          )
          .where(
            inArray(
              seite.dokumentId,
              bereit.map((d) => d.id),
            ),
          )
          .orderBy(asc(seite.nr));
  return {
    liestEin: dokumente.some((d) => d.status === "wird_eingelesen"),
    material: bereit.map((d) => ({
      id: d.id,
      art: d.art,
      dateiname: d.dateiname,
      seitenzahl: d.seitenzahl,
      ersteSeite: d.ersteSeite,
      originalseiten: d.originalseiten,
      inhaltsverzeichnis: d.inhaltsverzeichnis,
      seiten: seiten.filter((s) => s.dokumentId === d.id).map(({ nr, text, bild }) => ({ nr, text, bild })),
    })),
  };
}

/** Dasselbe wie `holtSelbst`, ohne das Material zu laden: Die Datenbank zählt die Zeichen der Dokumente. */
export async function zuGrossFuerKontext(tx: AppDb, dokumentIds: string[]): Promise<boolean> {
  if (dokumentIds.length === 0) return false;
  const [zeile] = await tx
    .select({ n: sql<number>`coalesce(sum(length(${seite.text}) + coalesce(length(${bildbeschreibung.text}), 0)), 0)::int` })
    .from(seite)
    .leftJoin(bildbeschreibung, and(eq(bildbeschreibung.dokumentId, seite.dokumentId), eq(bildbeschreibung.nr, seite.nr)))
    .where(inArray(seite.dokumentId, dokumentIds));
  return (zeile?.n ?? 0) > ZEICHEN_GANZ;
}

/**
 * Das Material als Text mit Seitenmarken. Über `ZEICHEN_GANZ` Zeichen: Inhaltsverzeichnis und die ersten ganzen Seiten,
 * die zusammen in die Grenze passen. Mit `kuerzel` trägt jedes Dokument sein Kürzel D1, D2, damit Turny die Fundstelle
 * einem Dokument zuordnet (Ticket 196).
 */
export function materialText(material: MaterialDokument[], kuerzel = false): string {
  const zuViel = zeichenDesMaterials(material) > ZEICHEN_GANZ;
  let uebrig = ZEICHEN_GANZ;
  return material
    .map((d, i) => {
      const teile = [kuerzel ? `Dokument D${String(i + 1)}: ${d.dateiname}` : `Dokument: ${d.dateiname}`];
      if (zuViel && d.inhaltsverzeichnis.length > 0) {
        teile.push("Inhaltsverzeichnis:", ...d.inhaltsverzeichnis.map((e) => `- ${e.titel} (S. ${String(e.seite)})`));
      }
      const ganz: MaterialDokument["seiten"] = [];
      for (const s of d.seiten) {
        if (zeichenDerSeite(s) > uebrig) {
          uebrig = 0;
          break;
        }
        uebrig -= zeichenDerSeite(s);
        ganz.push(s);
      }
      teile.push(
        ...ganz.map((s) => {
          const bild = s.bild === null ? "" : `\nBildbeschreibung: ${s.bild}`;
          return `[S. ${String(s.nr)}]\n${s.text}${bild}`;
        }),
      );
      if (ganz.length < d.seiten.length) {
        teile.push(`(Die Seiten ab ${String(ganz.length + 1)} fehlen hier. Was sie behandeln, zeigt das Inhaltsverzeichnis.)`);
      }
      return teile.join("\n\n");
    })
    .join("\n\n");
}

/** Das Material als Dokumente mit Kürzel D1, D2 in der Reihenfolge des Hochladens, wie in der Session. */
export function mitKuerzel(material: MaterialDokument[]): (MaterialDokument & { kurz: string })[] {
  return material.map((d, i) => ({ ...d, kurz: `D${String(i + 1)}` }));
}

/** Ob Turny das Material selbst holt: über `ZEICHEN_GANZ` Zeichen zusammen. */
export function holtSelbst(material: MaterialDokument[]): boolean {
  return zeichenDesMaterials(material) > ZEICHEN_GANZ;
}
