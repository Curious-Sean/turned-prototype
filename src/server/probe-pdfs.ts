import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { asc, eq, inArray } from "drizzle-orm";
import { AUSZUEGE, auszugDateiname } from "../shared/probe-pdfs";
import {
  denkstufeSchema,
  type Bildart,
  type DokumentHochgeladen,
  type Fehler,
  type Inhaltseintrag,
  type LernzielVorschlag,
  type Sprache,
} from "../shared/schemas";
import { dokumentEinbetten, type Bedeutung } from "./bedeutung";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { bildbeschreibung, dokument, person, seite } from "./db/schema";
import type { Ablage } from "./dokumente/ablage";
import { dateienSchreiben } from "./dokumente/dateisperre";
import { besitzerSpalten, besitzerVorhanden, vonBesitzer, type Besitzer } from "./dokumente/besitz";
import type { EingeleseneSeite } from "./dokumente/material";
import { DOKUMENT_SPALTEN } from "./dokumente/routen";
import { idPflicht, type Angemeldet } from "./http";

// Ticket 492: Die Probe-PDFs zum Brotbacken legt der Server selbst ins Thema, aus src/server/probe-pdfs. Der Browser
// lädt nichts hoch, darum entfällt das Häkchen "nicht vertraulich", und es entsteht keine Zustimmung der Person.
// Text und Bildbeschreibungen liegen fertig neben jedem PDF. So ist das Dokument sofort bereit und kein Modell liest es.

/** Vermerk in `nicht_vertraulich_fassung`: Die Person hat nichts bestätigt, das PDF kommt von Turned. */
const PROBE_FASSUNG = "probe-pdf: öffentliches Buch von Turned bereitgestellt, keine Bestätigung der Person";

/** Das fertige Ergebnis des Einlesens, eine JSON-Datei je Auszug, geschrieben von scripts/probe-pdfs-bauen.ts. */
export interface ProbeEinlesung {
  seiten: EingeleseneSeite[];
  inhaltsverzeichnis: Inhaltseintrag[];
  bilder: { nr: number; art: Bildart; text: string }[];
}

const datei = (name: string) => readFile(new URL(`probe-pdfs/${name}`, import.meta.url));

/**
 * Ticket 493, entschieden am 25.12.2026 vom Gründer: Die Lernziele zu den Probe-PDFs liegen fertig bei, geschrieben von
 * Claude an den Seiten der Auszüge, nicht vom Modell. `dokument` und `grundlagen` zählen Stellen in `AUSZUEGE` und in
 * derselben Liste, die Fundstelle Seiten im Auszug mit der Titelseite als Seite 1.
 */
const probeZielSchema = z.object({
  wortlaut: z.string(),
  denkstufe: denkstufeSchema,
  erkennbarAn: z.string(),
  fundstelle: z.string(),
  dokument: z.number().int().nonnegative(),
  grundlagen: z.array(z.number().int().nonnegative()),
  gruppe: z.string(),
});
const probeLernzieleSchema = z.object({ de: z.array(probeZielSchema), en: z.array(probeZielSchema) });
let probeZiele: Promise<z.infer<typeof probeLernzieleSchema>> | null = null;

/** Die Dokumente eines Themas mit ihrem Auszug, in der Reihenfolge des Materials (`materialLesen`). */
export function auszuegeIm(tx: AppDb, themaId: string, nur?: string[]): Promise<{ id: string; probeAuszug: string | null }[]> {
  return tx
    .select({ id: dokument.id, probeAuszug: dokument.probeAuszug })
    .from(dokument)
    .where(nur ? inArray(dokument.id, nur) : vonBesitzer({ art: "thema", themaId }))
    .orderBy(asc(dokument.hochgeladenAm), asc(dokument.id));
}

/** Hat das Thema nur Probe-PDFs? Ohne Dokument nicht. */
export async function nurProbePdfs(tx: AppDb, themaId: string): Promise<boolean> {
  const dokumente = await auszuegeIm(tx, themaId);
  return dokumente.length > 0 && dokumente.every((d) => d.probeAuszug !== null);
}

/**
 * Die mitgelieferten Lernziele, wenn alle `dokumente` Probe-PDFs sind, sonst null. `dokumente` in der Reihenfolge des
 * Materials, daraus zählt `dokument` im Vorschlag. Fehlt ein Auszug, etwa weil die Person ihn gelöscht hat, fehlen seine
 * Lernziele. Grundlagen zählen danach unter den übrigen.
 */
export async function probeLernziele(dokumente: { id: string; probeAuszug: string | null }[], sprache: Sprache): Promise<LernzielVorschlag[] | null> {
  if (dokumente.length === 0 || dokumente.some((d) => d.probeAuszug === null)) return null;
  probeZiele ??= datei("lernziele.json").then((roh) => probeLernzieleSchema.parse(JSON.parse(roh.toString("utf8"))));
  const alle = (await probeZiele)[sprache];
  const stelleIm = (z: { dokument: number }) => dokumente.findIndex((d) => d.probeAuszug === AUSZUEGE[z.dokument]?.id);
  const neueStelle = new Map<number, number>();
  alle.forEach((z, i) => {
    if (stelleIm(z) >= 0) neueStelle.set(i, neueStelle.size);
  });
  return alle.flatMap((z, i) => {
    if (!neueStelle.has(i)) return [];
    const { wortlaut, denkstufe, erkennbarAn, fundstelle, gruppe } = z;
    const dokumentId = dokumente[stelleIm(z)]?.id;
    return [
      {
        wortlaut,
        denkstufe,
        erkennbarAn,
        fundstelle,
        // Wie beim Vorschlag von Turny: Die Stelle des Dokuments zählt erst ab zwei Dokumenten.
        ...(dokumente.length > 1 ? { dokument: stelleIm(z) } : {}),
        ...(dokumentId ? { dokumentId } : {}),
        grundlagen: z.grundlagen.flatMap((g) => neueStelle.get(g) ?? []),
        gruppe,
      },
    ];
  });
}

export function probePdfRouten({ db, ablage, bedeutung }: { db: Datenbank; ablage: Ablage; bedeutung: Bedeutung | null }) {
  const routen = new Hono<Angemeldet>();

  routen.post("/themen/:id/probe-pdfs", (c) => hinzufuegen(c, { art: "thema", themaId: idPflicht(c) }));
  // Ticket 681: aus "Neue Session" ohne Thema.
  routen.post("/probe-pdfs", (c) => hinzufuegen(c, { art: "nichtZugeordnet" }));

  async function hinzufuegen(c: Context<Angemeldet>, besitzer: Besitzer) {
    const { personId } = c.var;
    const auszuege = await Promise.all(
      AUSZUEGE.map(async (auszug) => ({
        auszug,
        daten: new Uint8Array(await datei(`${auszug.id}.pdf`)),
        einlesung: JSON.parse((await datei(`${auszug.id}.json`)).toString("utf8")) as ProbeEinlesung,
      })),
    );

    const jetzt = Date.now();
    // Zeilen und Dateien unter der Sperre der Person (Ticket 636, dokumente/dateisperre.ts).
    const neue = await dateienSchreiben(personId, () =>
      alsPerson(db, personId, async (tx) => {
        if (!(await besitzerVorhanden(tx, besitzer))) return null;
        const [p] = await tx.select({ sprache: person.sprache }).from(person).where(eq(person.id, personId));
        const liste: DokumentHochgeladen[] = [];
        for (const [i, { auszug, daten, einlesung }] of auszuege.entries()) {
          const dokumentId = randomUUID();
          const { seiten, inhaltsverzeichnis, bilder } = einlesung;
          const [d] = await tx
            .insert(dokument)
            .values({
              id: dokumentId,
              personId,
              ...besitzerSpalten(besitzer),
              art: "pdf",
              dateiname: auszugDateiname(auszug, p?.sprache ?? "de"),
              probeAuszug: auszug.id,
              seitenzahl: seiten.length,
              inhaltsverzeichnis,
              status: "bereit",
              bilderFertigAm: new Date(jetzt),
              nichtVertraulichAm: new Date(jetzt),
              nichtVertraulichFassung: PROBE_FASSUNG,
              // Je 1 ms später: Listen ordnen nach dem Zeitpunkt, so bleibt die Reihenfolge der Auszüge.
              hochgeladenAm: new Date(jetzt + i),
            })
            .returning(DOKUMENT_SPALTEN);
          if (!d) throw new Error("Probe-PDF nicht gespeichert");
          await tx.insert(seite).values(seiten.map((s) => ({ ...s, personId, dokumentId })));
          if (bilder.length > 0) await tx.insert(bildbeschreibung).values(bilder.map((b) => ({ ...b, personId, dokumentId })));
          // In der Transaktion: Scheitert die Ablage, bleibt kein Dokument ohne Datei zurück.
          await ablage.speichern(personId, dokumentId, daten);
          liste.push({ ...d, ohneZeitmarken: false });
        }
        return liste;
      }),
    );
    if (!neue) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    void einbetten(personId, neue.map((d) => d.id));
    return c.json<DokumentHochgeladen[]>(neue, 201);
  }

  /** Für die Suche nach Bedeutung, im Hintergrund wie beim Einlesen. Scheitert es, sucht die Suche nach Wortlaut. */
  async function einbetten(personId: string, dokumentIds: string[]): Promise<void> {
    try {
      if (bedeutung === null || !(await bedeutung.eingerichtet(personId))) return;
      for (const dokumentId of dokumentIds) await dokumentEinbetten(db, bedeutung, { dokumentId, personId });
    } catch (fehler) {
      console.error("Probe-PDFs nicht eingebettet:", fehler instanceof Error ? fehler.message : fehler);
    }
  }

  return routen;
}
