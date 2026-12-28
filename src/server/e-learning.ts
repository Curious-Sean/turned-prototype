import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { Hono } from "hono";
import { and, asc, desc, eq, inArray, isNotNull, isNull, max, ne, sql } from "drizzle-orm";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { bewertungspunkt, dokument, eLearning, eLearningKopie, karteikarte, lernziel, notiz, notizBild, person, session, sessionDokument, thema, versuch } from "./db/schema";
import type { Ablage } from "./dokumente/ablage";
import { dateienSchreiben } from "./dokumente/dateisperre";
import type { Warteschlange } from "./dokumente/warteschlange";
import { zustimmungenSpeichern } from "./einwilligung";
import { abdruck, dateienIn, eLearningFassungSchema, inhalteDer, type ELearningFassung, type KopieInhalt } from "./e-learning-fassung";
import { neueKarte } from "./fsrs";
import { idPflicht, type Angemeldet, eingabeLesen } from "./http";
import { alleEintraegeLesen } from "./mitschrift";
import { ausMarkdown } from "./mitschrift-inhalt";
import { notizFuerObsidian } from "./notiz-export";
import { inhaltSpeichern } from "./notizen";
import { mitPapierkorb } from "./papierkorb";
import { personSetzt, themenplanLesen, turnyPlantEin } from "./themenplan";
import { ABSCHNITT_NAMEN } from "../shared/mitschrift-inhalt";
import {
  eLearningErstellenSchema,
  eLearningFassungWahlSchema,
  eLearningNeueFassungSchema,
  eLearningOeffnenSchema,
  mitschriftAbschnittSchema,
  type ELearningAuswahl,
  type ELearningEintrag,
  type ELearningErstellt,
  type ELearningInhaltArt,
  type ELearningNeuerung,
  type ELearningVorgabe,
  type Fehler,
  type NotizBlock,
  type ThemaAusELearning,
} from "../shared/schemas";
import { uebersetzen } from "../shared/woerterbuch";

// Ticket 42: E-Learning erstellen, öffnen und löschen (03-lernablauf.md, "E-Learning erstellen", Tabelle "Was gebaut
// wird"). Grundprinzip ist die Kopie beim Öffnen: Wer öffnet, bekommt ein gewöhnliches Thema im eigenen Konto. Es gibt
// keine geteilten Daten und keine Ausnahme bei der Row-Level Security, die Person, die das E-Learning erstellt hat,
// erfährt nichts über Lernende.

const scryptAsync = promisify(scrypt) as (passwort: string, salz: Buffer, laenge: number) => Promise<Buffer>;

/**
 * Ticket 483, Wunsch des Gründers vom 25.12.2026: mehr Versuche, die erste Sperre nur wenige Minuten. Zahlen sind ein
 * Vorschlag von Claude, vom Gründer nicht einzeln bestätigt: nach 10 falschen Passwörtern 2 Minuten Sperre, jede weitere
 * Sperre doppelt so lang, höchstens 30 Minuten. Ein richtiges Passwort setzt alles zurück.
 */
export const E_LEARNING_FEHLVERSUCHE = 10;
export const E_LEARNING_ERSTE_SPERRE_MS = 2 * 60 * 1000;
export const E_LEARNING_LAENGSTE_SPERRE_MS = 30 * 60 * 1000;

/** Fehlversuche einer Person an einem Link: seit der letzten Sperre, gesperrt bis (0: nicht gesperrt), Zahl der Sperren. */
export interface Passwortbremse {
  anzahl: number;
  gesperrtBis: number;
  sperren: number;
}

/** Der Stand nach einem falschen Passwort zur Zeit `jetzt`. Nach Ablauf einer Sperre zählen die Versuche von vorn. */
export function nachFehlversuch(stand: Passwortbremse | undefined, jetzt: number): Passwortbremse {
  const anzahl = (stand?.anzahl ?? 0) + 1;
  const sperren = stand?.sperren ?? 0;
  if (anzahl < E_LEARNING_FEHLVERSUCHE) return { anzahl, gesperrtBis: 0, sperren };
  const dauer = Math.min(E_LEARNING_ERSTE_SPERRE_MS * 2 ** sperren, E_LEARNING_LAENGSTE_SPERRE_MS);
  return { anzahl: 0, gesperrtBis: jetzt + dauer, sperren: sperren + 1 };
}

/** SHA-256 des Tokens. Nur er steht in der Datenbank, das Token selbst nur im Link. */
function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

async function passwortHashen(passwort: string): Promise<string> {
  const salz = randomBytes(16);
  const hash = await scryptAsync(passwort, salz, 32);
  return `scrypt$${salz.toString("hex")}$${hash.toString("hex")}`;
}

async function passwortPasst(passwort: string, gespeichert: string): Promise<boolean> {
  const [, salz, hash] = gespeichert.split("$");
  if (!salz || !hash) return false;
  const erwartet = Buffer.from(hash, "hex");
  const neu = await scryptAsync(passwort, Buffer.from(salz, "hex"), erwartet.length);
  return neu.length === erwartet.length && timingSafeEqual(neu, erwartet);
}

/** Bildart aus der Endung, wie `notizFuerObsidian` die Dateien benennt. */
function bildartAusName(name: string): ELearningFassung["notizen"][number]["bilder"][number]["art"] | null {
  const endung = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  if (endung === "png") return "image/png";
  if (endung === "jpg" || endung === "jpeg") return "image/jpeg";
  if (endung === "gif") return "image/gif";
  if (endung === "webp") return "image/webp";
  return null;
}

/**
 * Die gewählte Reihenfolge, so geändert, dass jede Grundlage vor dem Lernziel steht, das darauf aufbaut ("Voraussetzungen
 * gehen vor"). Sonst bleibt die Reihenfolge der Person. Ein Kreis in den Pfeilen bricht ab, dann gilt der Rest wie gewählt.
 */
export function mitGrundlagenVorn(reihenfolge: string[], pfeile: { von: string; nach: string }[]): string[] {
  const ergebnis: string[] = [];
  const fertig = new Set<string>();
  const unterwegs = new Set<string>();
  const besuchen = (id: string) => {
    if (fertig.has(id) || unterwegs.has(id)) return;
    unterwegs.add(id);
    for (const p of pfeile) if (p.nach === id && reihenfolge.includes(p.von)) besuchen(p.von);
    unterwegs.delete(id);
    fertig.add(id);
    ergebnis.push(id);
  };
  for (const id of reihenfolge) besuchen(id);
  return ergebnis;
}

/** Die gewählten Abschnitte der Mitschrift einer Session als Markdown, je Abschnitt eine Überschrift. Null ohne Inhalt. */
async function mitschriftMarkdown(
  tx: AppDb,
  sessionId: string,
  abschnitte: readonly ReturnType<typeof mitschriftAbschnittSchema.parse>[],
  sprache: "de" | "en",
): Promise<string | null> {
  if (abschnitte.length === 0) return null;
  const eintraege = [...(await alleEintraegeLesen(tx, sessionId)).values()].flatMap((m) => m.eintraege);
  const teile = abschnitte.flatMap((a) => {
    const liste = eintraege.filter((x) => x.abschnitt === a).map((x) => x.inhalt.trim()).filter((x) => x !== "");
    return liste.length === 0 ? [] : [`## ${ABSCHNITT_NAMEN[sprache][a]}\n\n${liste.join("\n\n")}`];
  });
  return teile.length === 0 ? null : teile.join("\n\n");
}

/** Eine Datei, die beim Erstellen in die Fassung kopiert wird. */
interface Kopie {
  datei: string;
  daten: Uint8Array;
}

/** Liest die gewählten Inhalte als die erstellende Person und baut daraus die Fassung. Null, wenn das Thema fehlt. */
async function fassungBauen(
  tx: AppDb,
  ablage: Ablage,
  personId: string,
  e: ReturnType<typeof eLearningNeueFassungSchema.parse>,
): Promise<{ fassung: ELearningFassung; kopien: Kopie[]; mitDokumenten: boolean } | null> {
  const [t] = await tx.select({ zweck: thema.zweck }).from(thema).where(eq(thema.id, e.themaId));
  if (!t) return null;
  const [p] = await tx.select({ sprache: person.sprache }).from(person).where(eq(person.id, personId));
  const sprache = p?.sprache ?? "de";
  const kopien: Kopie[] = [];

  // Lernziele: nur solche aus dem Thema, in der gewählten Reihenfolge.
  const zeilen = await tx
    .select()
    .from(lernziel)
    .where(and(eq(lernziel.themaId, e.themaId), inArray(lernziel.id, e.lernziele)));
  const nachId = new Map(zeilen.map((l) => [l.id, l]));
  const gewaehlt = e.lernziele.filter((id, i) => nachId.has(id) && e.lernziele.indexOf(id) === i);
  if (gewaehlt.length === 0) return null;
  const imSet = new Set(gewaehlt);
  const { plan } = await themenplanLesen(tx, e.themaId);
  const pfeile = plan.pfeile.filter((x) => imSet.has(x.von) && imSet.has(x.nach));
  const lernziele = gewaehlt.flatMap((id) => {
    const l = nachId.get(id);
    return l
      ? [{ schluessel: l.id, wortlaut: l.wortlaut, denkstufe: l.denkstufe, erkennbarAn: l.erkennbarAn, prioritaet: l.prioritaet, aufgabe: l.aufgabe }]
      : [];
  });

  // Ticket 489: die einzeln gewählten Karten, nur zu gewählten Lernzielen, in deren Reihenfolge und ohne Lernstand.
  const kartenZeilen =
    e.karten.length === 0
      ? []
      : await tx
          .select({ schluessel: karteikarte.id, lernziel: karteikarte.lernzielId, frage: karteikarte.frage, antwort: karteikarte.antwort, gesperrt: karteikarte.gesperrt })
          .from(karteikarte)
          .where(and(inArray(karteikarte.id, e.karten), inArray(karteikarte.lernzielId, gewaehlt)))
          .orderBy(asc(karteikarte.angelegtAm));
  const karten: ELearningFassung["karten"] = kartenZeilen.sort((a, b) => gewaehlt.indexOf(a.lernziel) - gewaehlt.indexOf(b.lernziel));
  /** Fragen, die schon als Karte mitkommen. Turnys Fragen legen sie kein zweites Mal an. */
  const gesehen = new Set(karten.map((k) => k.frage));

  // Sessions des Themas mit ihren gewählten Teilen.
  const notizen: ELearningFassung["notizen"] = [];
  const sessionIds = e.sessions.map((s) => s.id);
  const sessions =
    sessionIds.length === 0
      ? []
      : await tx
          .select({ id: session.id, name: session.name })
          .from(session)
          .where(and(eq(session.themaId, e.themaId), inArray(session.id, sessionIds)));
  for (const s of sessions) {
    const teile = new Set(e.sessions.find((x) => x.id === s.id)?.teile ?? []);
    const abschnitte = mitschriftAbschnittSchema.options.filter((a) => teile.has(a));
    const md = await mitschriftMarkdown(tx, s.id, abschnitte, sprache);
    if (md !== null) notizen.push({ schluessel: `mitschrift:${s.id}`, titel: uebersetzen(sprache, "e_learning.mitschrift_titel", { name: s.name }), markdown: md, bilder: [] });
    if (teile.has("fragen")) {
      const fragen = await tx
        .select({ id: versuch.id, frage: versuch.frage, lernziel: versuch.lernzielId })
        .from(versuch)
        .where(and(eq(versuch.sessionId, s.id), isNotNull(versuch.lernzielId), inArray(versuch.lernzielId, gewaehlt), ne(versuch.art, "karteikarte")))
        .orderBy(asc(versuch.gestelltAm));
      const punkte =
        fragen.length === 0
          ? []
          : await tx
              .select({ versuchId: bewertungspunkt.versuchId, wortlaut: bewertungspunkt.wortlaut })
              .from(bewertungspunkt)
              .where(inArray(bewertungspunkt.versuchId, fragen.map((f) => f.id)))
              .orderBy(asc(bewertungspunkt.nr));
      for (const f of fragen) {
        const liste = punkte.filter((x) => x.versuchId === f.id).map((x) => `- ${x.wortlaut}`);
        if (liste.length === 0 || f.lernziel === null || gesehen.has(f.frage)) continue;
        gesehen.add(f.frage);
        karten.push({ schluessel: `frage:${f.id}`, lernziel: f.lernziel, frage: f.frage, antwort: liste.join("\n"), gesperrt: true });
      }
    }
  }

  // Ticket 483: Mitschriften aus der Suche, aus jedem Thema der Person, mit allen Abschnitten. Ist dieselbe Session schon
  // oben mit Abschnitten gewählt, kommt ihre Mitschrift nicht doppelt.
  const ausSessions = new Set(e.sessions.filter((x) => x.teile.some((teil) => mitschriftAbschnittSchema.safeParse(teil).success)).map((x) => x.id));
  const mitschriftIds = e.mitschriften.filter((id, i) => e.mitschriften.indexOf(id) === i && !ausSessions.has(id));
  const mitschriftSessions =
    mitschriftIds.length === 0
      ? []
      : await tx.select({ id: session.id, name: session.name }).from(session).where(inArray(session.id, mitschriftIds));
  for (const s of mitschriftSessions) {
    const md = await mitschriftMarkdown(tx, s.id, mitschriftAbschnittSchema.options, sprache);
    if (md !== null) notizen.push({ schluessel: `mitschrift:${s.id}`, titel: uebersetzen(sprache, "e_learning.mitschrift_titel", { name: s.name }), markdown: md, bilder: [] });
  }

  // Eigene Notizen aus jedem Thema (Ticket 483), wie "Als MD und PNG" sie exportiert, mit Bildern und Skizzen.
  const notizIds =
    e.notizen.length === 0
      ? []
      : (
          await tx
            .select({ id: notiz.id })
            .from(notiz)
            .where(and(inArray(notiz.id, e.notizen), isNull(notiz.mitschriftId)))
        ).map((n) => n.id);
  for (const id of e.notizen.filter((x) => notizIds.includes(x))) {
    const exportiert = await notizFuerObsidian(tx, ablage, personId, id, uebersetzen(sprache, "notiz.unbenannt"));
    if (!exportiert) continue;
    const [md, ...dateien] = exportiert.dateien;
    const [titelZeile] = await tx.select({ titel: notiz.titel }).from(notiz).where(eq(notiz.id, id));
    const bilder = dateien.flatMap((d) => {
      const art = bildartAusName(d.pfad);
      if (!art) return [];
      const datei = randomUUID();
      kopien.push({ datei, daten: d.daten });
      return [{ name: d.pfad, datei, art, groesse: d.daten.length, pruefsumme: createHash("sha256").update(d.daten).digest("hex") }];
    });
    notizen.push({ schluessel: id, titel: titelZeile?.titel ?? "", markdown: md ? new TextDecoder().decode(md.daten) : "", bilder });
  }

  // Dokumente aus jedem Thema der Person (Ticket 483), als Kopie der Datei. Fremde Ids findet die Row-Level Security nicht.
  const dokZeilen =
    e.dokumente.length === 0
      ? []
      : await tx
          .select()
          .from(dokument)
          .where(and(inArray(dokument.id, e.dokumente), ne(dokument.status, "fehlgeschlagen")));
  const dokumente: ELearningFassung["dokumente"] = [];
  for (const d of dokZeilen) {
    const datei = randomUUID();
    kopien.push({ datei, daten: await ablage.lesen(personId, d.id) });
    dokumente.push({
      schluessel: d.id,
      datei,
      dateiname: d.dateiname,
      art: d.art,
      zeitstempelformat: d.zeitstempelformat,
      zeitstempelBeispiel: d.zeitstempelBeispiel,
      zeitstempelPosition: d.zeitstempelPosition,
      seitenzahl: d.seitenzahl,
      ersteSeite: d.ersteSeite,
      originalseiten: d.originalseiten,
      bildseiten: d.bildseiten,
      woerter: d.woerter,
      nichtVertraulichAm: d.nichtVertraulichAm.toISOString(),
      nichtVertraulichFassung: d.nichtVertraulichFassung,
    });
  }
  if (dokumente.length > 0) await zustimmungenSpeichern(tx, personId, ["material_weitergeben"], sprache);

  return {
    fassung: {
      zweck: t.zweck,
      lernziele,
      pfeile,
      karten,
      notizen,
      dokumente,
      start: {
        fokus: e.fokus,
        tiefe: e.tiefe,
        abfrageAbstand: e.abfrageAbstand,
        weglassen: e.weglassen,
        tiefenfilter: e.tiefenfilter,
      },
    },
    kopien,
    mitDokumenten: dokumente.length > 0,
  };
}

/** Blöcke einer kopierten Notiz: Ein Absatz, der nur `![[name]]` enthält, wird das Bild mit dieser Adresse. */
function mitBildern(bloecke: NotizBlock[], adressen: ReadonlyMap<string, string>): NotizBlock[] {
  return bloecke.map((b) => {
    const content: unknown = b.content;
    const text =
      b.type === "paragraph" && Array.isArray(content) && content.length === 1
        ? (content[0] as { type?: string; text?: string }).text
        : undefined;
    const name = text ? /^!\[\[(.+)\]\]$/.exec(text.trim())?.[1] : undefined;
    const url = name ? adressen.get(name) : undefined;
    if (url) return { id: b.id, type: "image", props: { url }, children: [] };
    return { ...b, children: mitBildern(b.children, adressen) };
  });
}

/** Was nach dem Kopieren noch in die Ablage muss: Dateien aus der Fassung ins Konto der lernenden Person. */
interface Nachkopie {
  von: string;
  nach: string;
  dokument: boolean;
}

/** Legt Lernziele an, ab der Kurznummer `erste`. Gibt sie in derselben Reihenfolge als Inhalte der Kopie zurück. */
async function lernzieleEinsetzen(
  tx: AppDb,
  personId: string,
  themaId: string,
  liste: ELearningFassung["lernziele"],
  erste: number,
): Promise<KopieInhalt[]> {
  const neu = liste.map((l, i) => ({
    id: randomUUID(),
    personId,
    themaId,
    nr: erste + i,
    wortlaut: l.wortlaut,
    denkstufe: l.denkstufe,
    erkennbarAn: l.erkennbarAn,
    prioritaet: l.prioritaet,
    aufgabe: l.aufgabe,
  }));
  if (neu.length > 0) await tx.insert(lernziel).values(neu);
  return liste.map((l, i) => {
    const stand = abdruck(l.wortlaut, l.erkennbarAn);
    return { art: "lernziel", schluessel: l.schluessel, id: neu[i]?.id ?? "", name: l.wortlaut, stand, eigen: stand };
  });
}

/** Legt Karten ohne Lernstand an. Karten zu einem Lernziel, das die Kopie nicht hat, bleiben weg. */
async function kartenEinsetzen(
  tx: AppDb,
  personId: string,
  liste: ELearningFassung["karten"],
  lernzielIds: ReadonlyMap<string, string>,
): Promise<KopieInhalt[]> {
  const jetzt = new Date();
  const neu = liste.flatMap((k) => {
    const lernzielId = lernzielIds.get(k.lernziel);
    return lernzielId ? [{ k, id: randomUUID(), lernzielId }] : [];
  });
  if (neu.length > 0) {
    await tx
      .insert(karteikarte)
      .values(neu.map(({ k, id, lernzielId }) => ({ id, personId, lernzielId, frage: k.frage, antwort: k.antwort, gesperrt: k.gesperrt, ...neueKarte(jetzt) })));
  }
  return neu.flatMap(({ k, id }) => {
    const stand = abdruck(k.frage, k.antwort);
    return k.schluessel === undefined ? [] : [{ art: "karte" as const, schluessel: k.schluessel, id, name: k.frage, stand, eigen: stand }];
  });
}

/** Abdruck einer Notiz der lernenden Person, um eigene Änderungen zu erkennen. */
async function notizAbdruck(tx: AppDb, id: string): Promise<string | null> {
  const [n] = await tx.select({ titel: notiz.titel, markdown: notiz.markdown }).from(notiz).where(eq(notiz.id, id));
  return n ? abdruck(n.titel, n.markdown) : null;
}

/** Schreibt Titel, Text und Bilder aus der Fassung in eine Notiz der Kopie. `vorher`: ihr bisheriger Inhalt. */
async function notizFuellen(
  tx: AppDb,
  personId: string,
  notizId: string,
  n: ELearningFassung["notizen"][number],
  vorher: NotizBlock[],
): Promise<Nachkopie[]> {
  const nachkopien: Nachkopie[] = [];
  const adressen = new Map<string, string>();
  for (const b of n.bilder) {
    const [bild] = await tx.insert(notizBild).values({ personId, notizId, art: b.art, groesse: b.groesse }).returning({ id: notizBild.id });
    if (!bild) throw new Error("Bild nicht angelegt");
    adressen.set(b.name, `/api/notiz-bilder/${bild.id}`);
    nachkopien.push({ von: b.datei, nach: bild.id, dokument: false });
  }
  await tx.update(notiz).set({ titel: n.titel }).where(eq(notiz.id, notizId));
  await inhaltSpeichern(tx, personId, notizId, vorher, mitBildern(ausMarkdown(n.markdown), adressen));
  return nachkopien;
}

async function notizEinsetzen(tx: AppDb, personId: string, themaId: string, n: ELearningFassung["notizen"][number]): Promise<{ id: string; nachkopien: Nachkopie[] }> {
  const [neu] = await tx.insert(notiz).values({ personId, titel: n.titel, themaId }).returning({ id: notiz.id });
  if (!neu) throw new Error("Notiz nicht angelegt");
  return { id: neu.id, nachkopien: await notizFuellen(tx, personId, neu.id, n, []) };
}

async function dokumentEinsetzen(tx: AppDb, personId: string, themaId: string, d: ELearningFassung["dokumente"][number]): Promise<string> {
  const [neu] = await tx
    .insert(dokument)
    .values({
      personId,
      themaId,
      art: d.art,
      zeitstempelformat: d.zeitstempelformat,
      zeitstempelBeispiel: d.zeitstempelBeispiel,
      zeitstempelPosition: d.zeitstempelPosition,
      dateiname: d.dateiname,
      seitenzahl: d.seitenzahl,
      ersteSeite: d.ersteSeite,
      originalseiten: d.originalseiten,
      bildseiten: d.bildseiten,
      woerter: d.woerter,
      nichtVertraulichAm: new Date(d.nichtVertraulichAm),
      nichtVertraulichFassung: d.nichtVertraulichFassung,
    })
    .returning({ id: dokument.id });
  if (!neu) throw new Error("Dokument nicht angelegt");
  return neu.id;
}

/** Setzt Notizen und Dokumente ein, beim Öffnen alle, beim Übernehmen die neuen. */
async function materialEinsetzen(
  tx: AppDb,
  personId: string,
  themaId: string,
  f: ELearningFassung,
  dabei: (art: ELearningInhaltArt, schluessel: string | undefined) => boolean,
): Promise<{ inhalte: KopieInhalt[]; nachkopien: Nachkopie[] }> {
  const inhalte: KopieInhalt[] = [];
  const nachkopien: Nachkopie[] = [];
  const staende = new Map(inhalteDer(f).map((x) => [`${x.art}:${x.schluessel}`, x]));
  const merken = (art: ELearningInhaltArt, schluessel: string | undefined, id: string, eigen: string) => {
    const x = staende.get(`${art}:${schluessel ?? ""}`);
    if (x) inhalte.push({ ...x, id, eigen });
  };
  for (const n of f.notizen) {
    if (!dabei("notiz", n.schluessel)) continue;
    const neu = await notizEinsetzen(tx, personId, themaId, n);
    nachkopien.push(...neu.nachkopien);
    merken("notiz", n.schluessel, neu.id, (await notizAbdruck(tx, neu.id)) ?? "");
  }
  for (const d of f.dokumente) {
    if (!dabei("dokument", d.schluessel)) continue;
    const id = await dokumentEinsetzen(tx, personId, themaId, d);
    nachkopien.push({ von: d.datei, nach: id, dokument: true });
    merken("dokument", d.schluessel, id, "");
  }
  return { inhalte, nachkopien };
}

/** Legt die Kopie der Fassung als neues Thema der Person in `tx` an. */
async function kopieAnlegen(
  tx: AppDb,
  personId: string,
  titel: string,
  f: ELearningFassung,
  herkunft: { tokenHash: string; fassungNr: number },
): Promise<{ themaId: string; nachkopien: Nachkopie[] }> {
  const start: ThemaAusELearning = {
    fokus: f.start.fokus,
    tiefe: f.start.tiefe,
    abfrageAbstand: f.start.abfrageAbstand,
  };
  const [t] = await tx
    .insert(thema)
    .values({ personId, name: titel, zweck: f.zweck, weglassen: f.start.weglassen, tiefenfilter: f.start.tiefenfilter, eLearning: start })
    .returning({ id: thema.id });
  if (!t) throw new Error("Thema nicht angelegt");
  const themaId = t.id;

  const reihenfolge = mitGrundlagenVorn(
    f.lernziele.map((l) => l.schluessel),
    f.pfeile,
  );
  const geordnet = reihenfolge.flatMap((s) => f.lernziele.filter((l) => l.schluessel === s));
  const lernziele = await lernzieleEinsetzen(tx, personId, themaId, geordnet, 1);
  const neueId = new Map(lernziele.map((l) => [l.schluessel, l.id]));
  if (lernziele.length > 0) {
    const schritte = Object.fromEntries(lernziele.map((l, i) => [l.id, i + 1]));
    await personSetzt(tx, personId, themaId, { schritte, pfeile: pfeileMit(f, neueId) });
  }
  const karten = await kartenEinsetzen(tx, personId, f.karten, neueId);
  const material = await materialEinsetzen(tx, personId, themaId, f, () => true);
  await tx.insert(eLearningKopie).values({ themaId, personId, ...herkunft, inhalte: [...lernziele, ...karten, ...material.inhalte] });
  return { themaId, nachkopien: material.nachkopien };
}

/** Die Pfeile der Fassung mit den Ids der Kopie. */
function pfeileMit(f: ELearningFassung, ids: ReadonlyMap<string, string>): { von: string; nach: string }[] {
  return f.pfeile.flatMap((x) => {
    const von = ids.get(x.von);
    const nach = ids.get(x.nach);
    return von && nach ? [{ von, nach }] : [];
  });
}

/** Liest über den Token-Hash die eine Zeile des E-Learnings, die die Row-Level Security dafür freigibt. */
async function mitLinkLesen(tx: AppDb, hash: string) {
  await tx.execute(sql`SELECT set_config('turned.e_learning', ${hash}, true)`);
  const [zeile] = await tx.select().from(eLearning).where(eq(eLearning.tokenHash, hash));
  await tx.execute(sql`SELECT set_config('turned.e_learning', '', true)`);
  return zeile;
}

/** Ticket 155: der heutige Abdruck jedes kopierten Inhalts. Fehlt einer, hat die Person ihn gelöscht. */
async function eigeneAbdrucke(tx: AppDb, inhalte: KopieInhalt[]): Promise<Map<string, string>> {
  const ids = (art: ELearningInhaltArt) => inhalte.filter((x) => x.art === art).map((x) => x.id);
  const [ziele, karten, notizen, dokumente] = [ids("lernziel"), ids("karte"), ids("notiz"), ids("dokument")];
  const da = new Map<string, string>();
  if (ziele.length > 0) for (const l of await tx.select().from(lernziel).where(inArray(lernziel.id, ziele))) da.set(l.id, abdruck(l.wortlaut, l.erkennbarAn));
  if (karten.length > 0) for (const k of await tx.select().from(karteikarte).where(inArray(karteikarte.id, karten))) da.set(k.id, abdruck(k.frage, k.antwort));
  if (notizen.length > 0) for (const n of await tx.select().from(notiz).where(inArray(notiz.id, notizen))) da.set(n.id, abdruck(n.titel, n.markdown));
  if (dokumente.length > 0) for (const d of await tx.select({ id: dokument.id }).from(dokument).where(inArray(dokument.id, dokumente))) da.set(d.id, "");
  return da;
}

/** Was eine neue Fassung an der Kopie ändert, samt allem, was das Übernehmen braucht. Null ohne neue Fassung. */
async function neuerungLesen(tx: AppDb, themaId: string) {
  const [kopie] = await tx.select().from(eLearningKopie).where(eq(eLearningKopie.themaId, themaId)).for("update");
  if (!kopie) return null;
  const zeile = await mitLinkLesen(tx, kopie.tokenHash);
  if (!zeile || zeile.fassungNr <= kopie.fassungNr) return null;
  const fassung = eLearningFassungSchema.parse(zeile.fassung);
  const heute = await eigeneAbdrucke(tx, kopie.inhalte);
  const name = (x: { art: ELearningInhaltArt; schluessel: string }) => `${x.art}:${x.schluessel}`;
  const alt = new Map(kopie.inhalte.map((x) => [name(x), x]));
  const jetzt = inhalteDer(fassung);
  const jetztNamen = new Set(jetzt.map(name));
  // Eine neue Karte zu einem Lernziel, das die Person gelöscht hat, kann nicht dazukommen.
  const zielWeg = (schluessel: string) => {
    const l = alt.get(`lernziel:${schluessel}`);
    return l !== undefined && !heute.has(l.id);
  };
  const ohneZiel = new Set(fassung.karten.filter((k) => zielWeg(k.lernziel)).map((k) => k.schluessel));
  const neu = jetzt.filter((x) => !alt.has(name(x)) && !(x.art === "karte" && ohneZiel.has(x.schluessel)));
  const geaendert = jetzt.flatMap((x) => {
    const a = alt.get(name(x));
    if (!a || a.stand === x.stand) return [];
    const eigen = heute.get(a.id);
    // Was die Person gelöscht hat, bleibt gelöscht.
    return eigen === undefined ? [] : [{ ...x, id: a.id, eigene: eigen !== a.eigen }];
  });
  const entfernt = kopie.inhalte.filter((x) => !x.entfernt && !jetztNamen.has(name(x)) && heute.has(x.id));
  return { kopie, fassung, erstellerId: zeile.personId, nr: zeile.fassungNr, neu, geaendert, entfernt, jetzt, jetztNamen, name };
}
type Neuerung = NonNullable<Awaited<ReturnType<typeof neuerungLesen>>>;

/** Ticket 155: Neues kommt dazu, Geändertes ersetzt die Kopie ausser bei eigenen Änderungen, Entferntes bleibt. */
async function neuerungUebernehmen(tx: AppDb, personId: string, themaId: string, n: Neuerung): Promise<Nachkopie[]> {
  const { fassung } = n;
  const istNeu = new Set(n.neu.map(n.name));
  const neueZiele = mitGrundlagenVorn(
    fassung.lernziele.map((l) => l.schluessel),
    fassung.pfeile,
  ).flatMap((s) => (istNeu.has(`lernziel:${s}`) ? fassung.lernziele.filter((l) => l.schluessel === s) : []));

  await tx.select({ id: thema.id }).from(thema).where(eq(thema.id, themaId)).for("update");
  const [hoechste] = await mitPapierkorb(tx, () => tx.select({ nr: max(lernziel.nr) }).from(lernziel).where(eq(lernziel.themaId, themaId)));
  const dazu = await lernzieleEinsetzen(tx, personId, themaId, neueZiele, (hoechste?.nr ?? 0) + 1);
  const da = await tx.select({ id: lernziel.id }).from(lernziel).where(eq(lernziel.themaId, themaId));
  const daIds = new Set(da.map((l) => l.id));
  const zielIds = new Map(
    [...n.kopie.inhalte, ...dazu].filter((x) => x.art === "lernziel" && daIds.has(x.id)).map((x) => [x.schluessel, x.id]),
  );
  if (dazu.length > 0) {
    const neueIds = new Set(dazu.map((x) => x.id));
    const pfeile = pfeileMit(fassung, zielIds).filter((p) => neueIds.has(p.von) || neueIds.has(p.nach));
    await turnyPlantEin(tx, personId, themaId, dazu.map((x) => x.id), pfeile);
  }
  dazu.push(...(await kartenEinsetzen(tx, personId, fassung.karten.filter((k) => istNeu.has(`karte:${k.schluessel ?? ""}`)), zielIds)));
  const material = await materialEinsetzen(tx, personId, themaId, fassung, (art, s) => istNeu.has(`${art}:${s ?? ""}`));
  const nachkopien = material.nachkopien;

  const eigen = new Map<string, string>();
  for (const x of n.geaendert.filter((g) => !g.eigene)) {
    if (x.art === "lernziel") {
      const l = fassung.lernziele.find((y) => y.schluessel === x.schluessel);
      if (l) await tx.update(lernziel).set({ wortlaut: l.wortlaut, erkennbarAn: l.erkennbarAn }).where(eq(lernziel.id, x.id));
      eigen.set(x.id, x.stand);
    } else if (x.art === "karte") {
      // Nur Vorder- und Rückseite: Die Karte behält ihren Lernstand.
      const k = fassung.karten.find((y) => y.schluessel === x.schluessel);
      if (k) await tx.update(karteikarte).set({ frage: k.frage, antwort: k.antwort }).where(eq(karteikarte.id, x.id));
      eigen.set(x.id, x.stand);
    } else if (x.art === "notiz") {
      const neu = fassung.notizen.find((y) => y.schluessel === x.schluessel);
      const [alt] = await tx.select({ inhalt: notiz.inhalt }).from(notiz).where(eq(notiz.id, x.id));
      if (neu && alt) nachkopien.push(...(await notizFuellen(tx, personId, x.id, neu, alt.inhalt)));
      eigen.set(x.id, (await notizAbdruck(tx, x.id)) ?? "");
    }
  }

  const staende = new Map(n.jetzt.map((x) => [n.name(x), x]));
  const inhalte = n.kopie.inhalte.map((x): KopieInhalt => {
    const neu = staende.get(n.name(x));
    if (!neu) return { ...x, entfernt: true };
    return { ...x, name: neu.name, stand: neu.stand, eigen: eigen.get(x.id) ?? x.eigen, entfernt: false };
  });
  await tx
    .update(eLearningKopie)
    .set({ fassungNr: n.nr, inhalte: [...inhalte, ...dazu, ...material.inhalte] })
    .where(eq(eLearningKopie.themaId, themaId));
  return nachkopien;
}

/** Ticket 155: die gespeicherte Auswahl mit den Namen des Materials und dem, was es nicht mehr gibt. */
async function vorgabeLesen(tx: AppDb, zeile: typeof eLearning.$inferSelect): Promise<ELearningVorgabe> {
  const a = zeile.auswahl;
  const fassung = eLearningFassungSchema.parse(zeile.fassung);
  if (!a) return { id: zeile.id, titel: zeile.titel, themaId: null, auswahl: null, material: [], fehlend: [] };
  const [t] = await tx.select({ id: thema.id }).from(thema).where(eq(thema.id, a.themaId));
  const dokumente = a.dokumente.length === 0 ? [] : await tx.select({ id: dokument.id, titel: dokument.dateiname }).from(dokument).where(inArray(dokument.id, a.dokumente));
  const notizen = a.notizen.length === 0 ? [] : await tx.select({ id: notiz.id, titel: notiz.titel }).from(notiz).where(inArray(notiz.id, a.notizen));
  const sessionIds = [...a.mitschriften, ...a.sessions.map((s) => s.id)];
  const sessions = sessionIds.length === 0 ? [] : await tx.select({ id: session.id, titel: session.name }).from(session).where(inArray(session.id, sessionIds));
  const ziele = await tx.select({ id: lernziel.id }).from(lernziel).where(inArray(lernziel.id, a.lernziele));
  const karten = a.karten.length === 0 ? [] : await tx.select({ id: karteikarte.id }).from(karteikarte).where(inArray(karteikarte.id, a.karten));
  const da = new Set([...dokumente, ...notizen, ...sessions, ...ziele, ...karten].map((x) => x.id));
  const fehlend = inhalteDer(fassung).filter((x) => {
    // Turnys Fragen hängen an ihrer Session. Wird sie gelöscht, steht ihre Mitschrift schon in der Liste.
    if (x.schluessel.startsWith("frage:")) return false;
    return !da.has(x.schluessel.replace(/^mitschrift:/, ""));
  });
  return {
    id: zeile.id,
    titel: zeile.titel,
    themaId: t?.id ?? null,
    auswahl: {
      lernziele: a.lernziele.filter((id) => da.has(id)),
      karten: a.karten.filter((id) => da.has(id)),
      sessions: a.sessions.filter((s) => da.has(s.id)),
      fokus: a.fokus,
      tiefe: a.tiefe,
      abfrageAbstand: a.abfrageAbstand,
      weglassen: a.weglassen,
      tiefenfilter: a.tiefenfilter,
    },
    material: [
      ...dokumente.map((x) => ({ art: "dokument" as const, ...x })),
      ...notizen.map((x) => ({ art: "notiz" as const, ...x })),
      ...sessions.filter((x) => a.mitschriften.includes(x.id)).map((x) => ({ art: "mitschrift" as const, ...x })),
    ],
    fehlend: fehlend.map((x) => x.name),
  };
}

/** Ticket 489: was der Assistent an Karteikarten und an Dokumenten der Sessions eines Themas zur Wahl stellt. */
async function auswahlLesen(tx: AppDb, themaId: string): Promise<ELearningAuswahl> {
  const karten = await tx
    .select({
      id: karteikarte.id,
      lernzielId: karteikarte.lernzielId,
      frage: karteikarte.frage,
      sessionId: sql<string | null>`coalesce(${karteikarte.sessionId}, ${versuch.sessionId})`,
    })
    .from(karteikarte)
    .innerJoin(lernziel, eq(lernziel.id, karteikarte.lernzielId))
    .leftJoin(versuch, eq(versuch.id, karteikarte.fehlerVersuchId))
    .where(eq(lernziel.themaId, themaId))
    .orderBy(asc(karteikarte.angelegtAm));
  const dokumente = await tx
    .select({ id: dokument.id, sessionId: sessionDokument.sessionId, titel: dokument.dateiname })
    .from(sessionDokument)
    .innerJoin(session, eq(session.id, sessionDokument.sessionId))
    .innerJoin(dokument, eq(dokument.id, sessionDokument.dokumentId))
    .where(and(eq(session.themaId, themaId), eq(sessionDokument.zustand, "an"), ne(dokument.status, "fehlgeschlagen")))
    .orderBy(asc(sessionDokument.nr));
  return { karten, dokumente };
}

/** Was von der Anfrage gespeichert bleibt. Das Häkchen zum Material gilt nur für eine Fassung und kommt jedes Mal neu. */
function alsAuswahl(e: ReturnType<typeof eLearningNeueFassungSchema.parse>) {
  const { titel, themaId, lernziele, dokumente, notizen, mitschriften, karten, sessions, fokus, tiefe, abfrageAbstand, weglassen, tiefenfilter } = e;
  return { titel, themaId, lernziele, dokumente, notizen, mitschriften, karten, sessions, fokus, tiefe, abfrageAbstand, weglassen, tiefenfilter };
}

/** Ticket 42: Routen für E-Learnings. */
export function eLearningRouten({ db, ablage, warteschlange }: { db: Datenbank; ablage: Ablage; warteschlange: Warteschlange }) {
  const routen = new Hono<Angemeldet>();
  /** Fehlversuche mit dem Passwort je Person und Link, im Arbeitsspeicher wie die Login-Bremse. */
  const fehlversuche = new Map<string, Passwortbremse>();

  /**
   * Legt erst die Dateien ab, dann speichert `speichern` die Zeile: Eine Fassung zeigt nie auf eine fehlende Datei. Beides
   * unter der Sperre der Person (Ticket 636, dokumente/dateisperre.ts).
   */
  function mitDateien<T>(personId: string, kopien: Kopie[], speichern: () => Promise<T>): Promise<T> {
    return dateienSchreiben(personId, async () => {
      const geschrieben: string[] = [];
      try {
        for (const k of kopien) {
          await ablage.speichern(personId, k.datei, k.daten);
          geschrieben.push(k.datei);
        }
        return await speichern();
      } catch (fehler) {
        for (const d of geschrieben) await ablage.loeschen(personId, d);
        throw fehler;
      }
    });
  }

  /** Bringt Dateien der Fassung ins Konto der lernenden Person. Dokumente werden dort neu eingelesen. */
  async function dateienNachkopieren(personId: string, erstellerId: string, nachkopien: Nachkopie[]): Promise<void> {
    for (const k of nachkopien) {
      try {
        await ablage.speichern(personId, k.nach, await ablage.lesen(erstellerId, k.von));
        if (k.dokument) await warteschlange.einreihen({ dokumentId: k.nach, personId });
      } catch (fehler) {
        console.error("Kopie aus dem E-Learning gescheitert:", fehler);
        if (k.dokument) {
          await alsPerson(db, personId, (tx) => tx.update(dokument).set({ status: "fehlgeschlagen" }).where(eq(dokument.id, k.nach)));
        }
      }
    }
  }

  routen.post("/e-learnings", async (c) => {
    const e = await eingabeLesen(c, eLearningErstellenSchema);
    const { personId } = c.var;
    if (e.dokumente.length > 0 && !e.rechte) return c.json<Fehler>({ code: "rechte_fehlen" }, 400);
    const gebaut = await alsPerson(db, personId, (tx) => fassungBauen(tx, ablage, personId, e));
    if (!gebaut) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const token = randomBytes(32).toString("base64url");
    const passwortHash = e.passwort === null ? null : await passwortHashen(e.passwort);
    const id = await mitDateien(personId, gebaut.kopien, async () => {
      const [neu] = await alsPerson(db, personId, (tx) =>
        tx
          .insert(eLearning)
          .values({
            personId,
            titel: e.titel,
            tokenHash: tokenHash(token),
            passwortHash,
            rechteBestaetigtAm: gebaut.mitDokumenten ? new Date() : null,
            fassung: gebaut.fassung,
            auswahl: alsAuswahl(e),
          })
          .returning({ id: eLearning.id }),
      );
      if (!neu) throw new Error("E-Learning nicht gespeichert");
      return neu.id;
    });
    return c.json<ELearningErstellt>({ id, token }, 201);
  });

  // Ticket 155: die gespeicherte Auswahl, damit der Ersteller sie ändern kann.
  routen.get("/e-learnings/:id", async (c) => {
    const id = idPflicht(c);
    const { personId } = c.var;
    const vorgabe = await alsPerson(db, personId, async (tx) => {
      const [zeile] = await tx.select().from(eLearning).where(and(eq(eLearning.id, id), eq(eLearning.personId, personId)));
      return zeile ? vorgabeLesen(tx, zeile) : null;
    });
    if (!vorgabe) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<ELearningVorgabe>(vorgabe);
  });

  // Ticket 155: eine neue eingefrorene Fassung unter demselben Link. Kopien erfahren davon erst, wenn die lernende Person
  // ihr Thema öffnet, und der Ersteller erfährt nichts zurück.
  routen.put("/e-learnings/:id", async (c) => {
    const id = idPflicht(c);
    const e = await eingabeLesen(c, eLearningNeueFassungSchema);
    const { personId } = c.var;
    if (e.dokumente.length > 0 && !e.rechte) return c.json<Fehler>({ code: "rechte_fehlen" }, 400);
    const eigenes = and(eq(eLearning.id, id), eq(eLearning.personId, personId));
    const [da] = await alsPerson(db, personId, (tx) => tx.select({ id: eLearning.id }).from(eLearning).where(eigenes));
    if (!da) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const gebaut = await alsPerson(db, personId, (tx) => fassungBauen(tx, ablage, personId, e));
    if (!gebaut) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const vorher = await mitDateien(personId, gebaut.kopien, () =>
      alsPerson(db, personId, async (tx) => {
        const [alt] = await tx.select({ fassung: eLearning.fassung }).from(eLearning).where(eigenes).for("update");
        if (!alt) throw new Error("E-Learning während des Speicherns gelöscht");
        await tx
          .update(eLearning)
          .set({
            titel: e.titel,
            fassung: gebaut.fassung,
            fassungNr: sql`${eLearning.fassungNr} + 1`,
            auswahl: alsAuswahl(e),
            rechteBestaetigtAm: gebaut.mitDokumenten ? new Date() : null,
          })
          .where(eigenes);
        return alt.fassung;
      }),
    );
    for (const d of dateienIn(eLearningFassungSchema.parse(vorher))) await ablage.loeschen(personId, d);
    return c.body(null, 204);
  });

  // Ticket 155: "Neue Fassung verfügbar" im kopierten Thema.
  routen.get("/themen/:id/e-learning-fassung", async (c) => {
    const themaId = idPflicht(c);
    const n = await alsPerson(db, c.var.personId, (tx) => neuerungLesen(tx, themaId));
    if (!n || n.neu.length + n.geaendert.length + n.entfernt.length === 0) return c.json<ELearningNeuerung | null>(null);
    const kurz = (x: { art: ELearningInhaltArt; name: string }) => ({ art: x.art, name: x.name });
    return c.json<ELearningNeuerung | null>({
      nr: n.nr,
      neu: n.neu.map(kurz),
      geaendert: n.geaendert.map((x) => ({ ...kurz(x), eigene: x.eigene })),
      entfernt: n.entfernt.map(kurz),
    });
  });

  routen.post("/themen/:id/e-learning-fassung", async (c) => {
    const themaId = idPflicht(c);
    const e = await eingabeLesen(c, eLearningFassungWahlSchema);
    const { personId } = c.var;
    // Zeilen und Dateien der Kopie unter der Sperre der Person (Ticket 636, dokumente/dateisperre.ts).
    const ergebnis = await dateienSchreiben(personId, async () => {
      const ergebnis = await alsPerson(db, personId, async (tx) => {
        const n = await neuerungLesen(tx, themaId);
        if (!n) return "nicht_gefunden" as const;
        // Der Ersteller hat inzwischen noch eine Fassung gespeichert: Die Person soll sehen, was sie übernimmt.
        if (n.nr !== e.nr) return "geaendert" as const;
        if (e.uebernehmen) return { erstellerId: n.erstellerId, nachkopien: await neuerungUebernehmen(tx, personId, themaId, n) };
        await tx.update(eLearningKopie).set({ fassungNr: n.nr }).where(eq(eLearningKopie.themaId, themaId));
        return { erstellerId: n.erstellerId, nachkopien: [] };
      });
      if (typeof ergebnis === "object") await dateienNachkopieren(personId, ergebnis.erstellerId, ergebnis.nachkopien);
      return ergebnis;
    });
    if (ergebnis === "nicht_gefunden") return c.json<Fehler>({ code: ergebnis }, 404);
    if (ergebnis === "geaendert") return c.json<Fehler>({ code: ergebnis }, 409);
    return c.body(null, 204);
  });

  routen.get("/themen/:id/e-learning-auswahl", async (c) => {
    const themaId = idPflicht(c);
    return c.json<ELearningAuswahl>(await alsPerson(db, c.var.personId, (tx) => auswahlLesen(tx, themaId)));
  });

  routen.get("/e-learnings", async (c) => {
    const { personId } = c.var;
    const zeilen = await alsPerson(db, personId, (tx) =>
      tx
        .select({ id: eLearning.id, titel: eLearning.titel, angelegtAm: eLearning.angelegtAm })
        .from(eLearning)
        .where(eq(eLearning.personId, personId))
        .orderBy(desc(eLearning.angelegtAm)),
    );
    return c.json<ELearningEintrag[]>(zeilen.map((z) => ({ id: z.id, titel: z.titel, angelegtAm: z.angelegtAm.toISOString() })));
  });

  routen.delete("/e-learnings/:id", async (c) => {
    const id = idPflicht(c);
    const { personId } = c.var;
    const [weg] = await alsPerson(db, personId, (tx) =>
      tx
        .delete(eLearning)
        .where(and(eq(eLearning.id, id), eq(eLearning.personId, personId)))
        .returning({ fassung: eLearning.fassung }),
    );
    if (!weg) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const fassung = eLearningFassungSchema.safeParse(weg.fassung);
    if (fassung.success) for (const d of dateienIn(fassung.data)) await ablage.loeschen(personId, d);
    return c.body(null, 204);
  });

  routen.post("/e-learnings/oeffnen", async (c) => {
    const e = await eingabeLesen(c, eLearningOeffnenSchema);
    const { personId } = c.var;
    const hash = tokenHash(e.token.trim());
    const schluessel = `${personId}:${hash}`;
    const jetzt = Date.now();
    const stand = fehlversuche.get(schluessel);
    if (stand && stand.gesperrtBis > jetzt) return c.json<Fehler>({ code: "e_learning_gesperrt" }, 429);

    // Zeilen und Dateien der Kopie unter der Sperre der Person (Ticket 636, dokumente/dateisperre.ts).
    const ergebnis = await dateienSchreiben(personId, async () => {
      const ergebnis = await alsPerson(db, personId, async (tx) => {
        const zeile = await mitLinkLesen(tx, hash);
        if (!zeile) return "nicht_gefunden" as const;
        if (zeile.passwortHash !== null && !(await passwortPasst(e.passwort, zeile.passwortHash))) return "falsches_passwort" as const;
        const fassung = eLearningFassungSchema.parse(zeile.fassung);
        const kopie = await kopieAnlegen(tx, personId, zeile.titel, fassung, { tokenHash: hash, fassungNr: zeile.fassungNr });
        return { ...kopie, erstellerId: zeile.personId };
      });
      if (typeof ergebnis === "object") await dateienNachkopieren(personId, ergebnis.erstellerId, ergebnis.nachkopien);
      return ergebnis;
    });

    if (ergebnis === "nicht_gefunden") return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    if (ergebnis === "falsches_passwort") {
      const neu = nachFehlversuch(stand, jetzt);
      fehlversuche.set(schluessel, neu);
      const gesperrt = neu.gesperrtBis > jetzt;
      return c.json<Fehler>({ code: gesperrt ? "e_learning_gesperrt" : "falsches_passwort" }, gesperrt ? 429 : 403);
    }
    fehlversuche.delete(schluessel);
    return c.json({ themaId: ergebnis.themaId }, 201);
  });

  return routen;
}
