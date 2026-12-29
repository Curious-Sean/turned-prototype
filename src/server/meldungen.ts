import { createHash, randomUUID } from "node:crypto";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { and, asc, desc, eq, gte, isNull, lt, lte, sql } from "drizzle-orm";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { lernziel, meldung, meldungAnhang, MELDUNG_ANHANG_ARTEN, nachricht, schrittLernziel, session, thema, tokenverbrauch, versuch } from "./db/schema";
import { antwortZerlegen, belegteAbschnitte } from "../shared/antwort";
import { type Angemeldet, eingabeLesen, idPflicht } from "./http";
import { GROESSTE_DATEI_BYTES } from "./dokumente/routen";
import { bildart, GROESSTES_BILD_BYTES } from "./notizen";
import { istSvg, svgAlsPng } from "./svg-png";
import { istAdministrator } from "./administrator";
import { bewertungskarten } from "./bewertung";
import { REGELN_FUER_ALLE } from "./turny";
import { versucheIn } from "./versuch";
import { KONTEXT_HAEKCHEN_FASSUNG } from "../shared/zustimmungen";
import {
  MELDEKATEGORIEN,
  meldungEingabeSchema,
  meldungEntwicklungSchema,
  type ZweckDesAufrufs,
  type Fehler,
  type Meldekontext,
  type Meldung,
  type MeldungEingabe,
  type MeldungEntwicklung,
  type MeldungLeser,
  type MeldungVorschau,
} from "../shared/schemas";

// Ticket 72: Meldungen aus dem Feedback-Fenster, anonym an den Gründer. Siehe 02-datenmodell.md, Tabelle meldung, und
// 05-transparenz-datenschutz.md, Zeile "Jede Meldung im Feedback-Fenster".

/**
 * Fassung des Prompts im Kontext: die ersten 12 Zeichen der SHA-256-Prüfsumme der Regeln für alle. Der Code kennt keine
 * eigenen Prompt-Fassungen. Die Prompts der einzelnen Schritte ändern diese Prüfsumme nicht (KI-Entscheid, Ticket 72).
 */
export const PROMPT_FASSUNG = createHash("sha256").update(REGELN_FUER_ALLE).digest("hex").slice(0, 12);

type Modellsuche = { zweck?: ZweckDesAufrufs; sessionId?: string | null; bis?: Date; ab?: Date };

/**
 * Anbieter und Modell eines Aufrufs der Person aus `tokenverbrauch`, als Kopie "anbieter/modell". `bis`: der letzte
 * Aufruf bis dahin, `ab`: der erste danach, ohne beides der letzte überhaupt. Kein Aufruf: undefined.
 */
async function modellDesAufrufs(tx: AppDb, s: Modellsuche): Promise<string | undefined> {
  const bedingungen = [
    s.zweck && eq(tokenverbrauch.zweck, s.zweck),
    s.sessionId === undefined ? undefined : s.sessionId === null ? isNull(tokenverbrauch.sessionId) : eq(tokenverbrauch.sessionId, s.sessionId),
    s.bis && lte(tokenverbrauch.zeitpunkt, s.bis),
    s.ab && gte(tokenverbrauch.zeitpunkt, s.ab),
  ];
  const [z] = await tx
    .select({ anbieter: tokenverbrauch.anbieter, modell: tokenverbrauch.modell })
    .from(tokenverbrauch)
    .where(and(...bedingungen))
    .orderBy(s.ab ? asc(tokenverbrauch.zeitpunkt) : desc(tokenverbrauch.zeitpunkt))
    .limit(1);
  return z && `${z.anbieter}/${z.modell}`;
}

/** Belege als Zeilen "Dokument, S. 4", jede nur einmal. Leer: undefined. */
function belegZeilen(belege: { dokument: string; seite: number | null; zeitmarke: string | null }[]): string | undefined {
  const zeilen = [
    ...new Set(belege.map((b) => [b.dokument, b.seite === null ? null : `S. ${String(b.seite)}`, b.zeitmarke].filter(Boolean).join(", "))),
  ];
  return zeilen.length > 0 ? zeilen.join("\n") : undefined;
}

/** Die letzte Nachricht mit `rolle` in derselben Session vor `nr`. Im allgemeinen Gespräch dort. */
async function nachrichtDavor(tx: AppDb, n: { sessionId: string | null; nr: number }, rolle: "turny" | "person") {
  const [v] = await tx
    .select({ text: nachricht.text })
    .from(nachricht)
    .where(
      and(
        eq(nachricht.rolle, rolle),
        lt(nachricht.nr, n.nr),
        n.sessionId === null ? isNull(nachricht.sessionId) : eq(nachricht.sessionId, n.sessionId),
      ),
    )
    .orderBy(desc(nachricht.nr))
    .limit(1);
  return v?.text;
}

/**
 * Kontext einer Nachricht von Turny: Wortlaut, Art der Frage, Modell des Gesprächsaufrufs davor, Fassung des Prompts.
 * Ticket 316: dazu Turnys Nachricht davor, die Antwort der Person davor, die Lernziele des Schritts und die Belege.
 */
async function kontextDerNachricht(tx: AppDb, nachrichtId: string): Promise<Meldekontext | null> {
  const [n] = await tx.select().from(nachricht).where(and(eq(nachricht.id, nachrichtId), eq(nachricht.rolle, "turny")));
  if (!n) return null;
  const modell = await modellDesAufrufs(tx, { zweck: "gespraech", sessionId: n.sessionId, bis: n.zeitpunkt });
  const vorherTurny = await nachrichtDavor(tx, n, "turny");
  const vorherPerson = await nachrichtDavor(tx, n, "person");
  const ziele = n.schrittId
    ? await tx
        .select({ nr: lernziel.nr, wortlaut: lernziel.wortlaut })
        .from(schrittLernziel)
        .innerJoin(lernziel, eq(lernziel.id, schrittLernziel.lernzielId))
        .where(eq(schrittLernziel.schrittId, n.schrittId))
        .orderBy(asc(lernziel.nr))
    : [];
  const belege = belegZeilen(belegteAbschnitte(antwortZerlegen(n.text)).map((b) => b.beleg));
  return {
    wortlaut: n.text,
    ...(n.art ? { schrittArt: n.art } : {}),
    ...(modell ? { modell } : {}),
    promptFassung: PROMPT_FASSUNG,
    ...(vorherTurny ? { vorherTurny } : {}),
    ...(vorherPerson ? { vorherPerson } : {}),
    ...(ziele.length > 0 ? { lernziel: ziele.map((z) => `L${String(z.nr)} ${z.wortlaut}`).join("\n") } : {}),
    ...(belege ? { belege } : {}),
  };
}

/**
 * Kontext zu "Lösung scheint falsch": die Lernzielfrage und ihre Bewertungspunkte mit Urteil, wie die Ergebniskarte sie
 * zeigt, dazu das Modell der Bewertung nach der letzten Antwort. Antwort der Person und Dokumentnamen gehen nicht mit.
 */
async function kontextDesVersuchs(tx: AppDb, versuchId: string): Promise<Meldekontext | null> {
  const [v] = await tx.select({ sessionId: versuch.sessionId }).from(versuch).where(eq(versuch.id, versuchId));
  // Ticket 156: Ein Versuch ohne Session kommt aus dem Wiederholen, dort gibt es "Lösung scheint falsch" nicht.
  if (!v || v.sessionId === null) return null;
  const versuche = await versucheIn(tx, v.sessionId);
  const frage = versuche.find((x) => x.id === versuchId);
  const karte = bewertungskarten(versuche, () => undefined).find((k) => k.versuchId === versuchId);
  if (!frage || !karte) return null;
  const [antwort] = await tx.select({ zeitpunkt: nachricht.zeitpunkt }).from(nachricht).where(eq(nachricht.id, karte.nachrichtId));
  const modell = await modellDesAufrufs(tx, { zweck: "bewertung", sessionId: v.sessionId, ...(antwort ? { ab: antwort.zeitpunkt } : {}) });
  const punkte = karte.punkte.map((p) => `- ${p.wortlaut}${p.urteil ? ` (${p.urteil})` : ""}`);
  // Ticket 316: dazu Antwort, Sicherheit, Ergebnis und die Belege der Punkte. Die Punkte sind die Musterantwort.
  const belege = belegZeilen(karte.punkte.flatMap((p) => (p.beleg ? [p.beleg] : [])));
  return {
    wortlaut: [frage.frage, ...punkte].join("\n"),
    schrittArt: frage.art,
    ...(modell ? { modell } : {}),
    promptFassung: PROMPT_FASSUNG,
    ...(frage.antwort ? { antwort: frage.antwort } : {}),
    ...(frage.sicherheit === null ? {} : { sicherheit: `${String(frage.sicherheit)} %` }),
    ergebnis: karte.ergebnis,
    ...(belege ? { belege } : {}),
  };
}

/**
 * Der Kontext einer Meldung, wie er mitginge. "fehlt": Nachricht oder Versuch gibt es nicht. Nur mit Häkchen gerufen.
 * Ticket 316: Feedback mit dem Namen von Thema oder Session, Fehlermeldung mit dem, was die Oberfläche erhebt.
 */
async function kontextErmitteln(tx: AppDb, e: MeldungEingabe & { ort: Meldung["ort"] }): Promise<Meldekontext | "fehlt"> {
  const kontext = await kontextDesOrts(tx, e);
  if (kontext === "fehlt") return kontext;
  // Ticket 357, entschieden am 22.12.2026 vom Gründer: Betriebssystem und Art des Geräts an allen Orten.
  return {
    ...kontext,
    ...(e.betriebssystem ? { betriebssystem: e.betriebssystem } : {}),
    ...(e.geraet ? { geraet: e.geraet } : {}),
  };
}

async function kontextDesOrts(tx: AppDb, e: MeldungEingabe & { ort: Meldung["ort"] }): Promise<Meldekontext | "fehlt"> {
  if (e.ort === "turny") return (e.nachrichtId && (await kontextDerNachricht(tx, e.nachrichtId))) || "fehlt";
  if (e.ort === "loesung") return (e.versuchId && (await kontextDesVersuchs(tx, e.versuchId))) || "fehlt";
  if (e.ort === "feedback") {
    const [t] = e.themaId ? await tx.select({ name: thema.name }).from(thema).where(eq(thema.id, e.themaId)) : [];
    const [s] = e.sessionId ? await tx.select({ name: session.name }).from(session).where(eq(session.id, e.sessionId)) : [];
    return {
      ...(e.ansicht ? { ansicht: e.ansicht } : {}),
      ...(t ? { thema: t.name } : {}),
      ...(s ? { session: s.name } : {}),
    };
  }
  // Ticket 357: das Modell der gescheiterten Anfrage, wie die Oberfläche es aus dem Grund des Fehlers kennt. Ohne Grund
  // mit Modell war keines beteiligt, das zuletzt benutzte wäre eine falsche Spur.
  const felder = ["fehlertext", "fehlercode", "fehlerherkunft", "fehlerwortlaut", "fehlerId", "modell", "ansicht", "zeit", "letzteAktion", "appFassung", "browser", "fensterbreite"] as const;
  return Object.fromEntries(felder.flatMap((f) => (e[f] ? [[f, e[f]]] : [])));
}

/** Ticket 367: Anhänge löscht der Server 90 Tage nach der Meldung. */
export const ANHANG_TAGE = 90;

/** Löscht die Anhänge aller Meldungen, die `jetzt` mindestens 90 Tage zurückliegen. Die Meldung selbst bleibt. */
export async function meldungAnhaengeAufraeumen({ db, jetzt = new Date() }: { db: Datenbank; jetzt?: Date }): Promise<void> {
  const grenze = new Date(jetzt.getTime() - ANHANG_TAGE * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const client = await db.pool.connect();
  try {
    await client.query("SELECT meldung_anhaenge_loeschen($1::date)", [grenze]);
  } finally {
    client.release();
  }
}

type AnhangArt = (typeof MELDUNG_ANHANG_ARTEN)[number];
type Anhang = { art: AnhangArt; daten: Uint8Array<ArrayBuffer> };

/** Ticket 357: Endungen der Dokumente wie beim Upload von Dokumenten (.pdf, .txt, .md, .vtt, .srt). */
const TEXTARTEN: Record<string, AnhangArt> = { txt: "text/plain", md: "text/markdown", vtt: "text/vtt", srt: "application/x-subrip" };
const ENDUNG_DER_ART: Record<AnhangArt, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "application/pdf": "pdf",
  "text/plain": "txt",
  "text/markdown": "md",
  "text/vtt": "vtt",
  "application/x-subrip": "srt",
};

/**
 * Ticket 357: Dateiarten und Grössen wie beim bestehenden Upload, Vorschlag von Claude, vom Gründer bestätigt am
 * 22.12.2026. Bilder wie in eigenen Notizen, erkannt am Inhalt, bis GROESSTES_BILD_BYTES, ein SVG als PNG. Dokumente wie
 * beim Upload von Dokumenten bis GROESSTE_DATEI_BYTES: ein PDF am Inhalt, Text an der Endung und nur gültiges UTF-8.
 */
async function anhangPruefen(datei: File): Promise<Anhang | "format_unbekannt" | "datei_zu_gross"> {
  let daten = new Uint8Array(await datei.arrayBuffer());
  if (istSvg(daten)) {
    if (daten.length > GROESSTES_BILD_BYTES) return "datei_zu_gross";
    const umgewandelt = await svgAlsPng(daten);
    if (!umgewandelt.ok) return "format_unbekannt";
    daten = new Uint8Array(umgewandelt.png);
  }
  const bild = bildart(daten);
  if (bild) return daten.length > GROESSTES_BILD_BYTES ? "datei_zu_gross" : { art: bild, daten };
  if (daten.length > GROESSTE_DATEI_BYTES) return "datei_zu_gross";
  if (new TextDecoder("latin1").decode(daten.subarray(0, 5)) === "%PDF-") return { art: "application/pdf", daten };
  const endung = /\.([^.]+)$/.exec(datei.name)?.[1]?.toLowerCase();
  const textart = endung ? TEXTARTEN[endung] : undefined;
  if (!textart) return "format_unbekannt";
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(daten);
  } catch {
    return "format_unbekannt";
  }
  return { art: textart, daten };
}

/**
 * Ticket 357: Die Meldung kommt als JSON oder, mit Anhang, als multipart/form-data mit der Eingabe als JSON im Feld
 * `eingabe` und der Datei im Feld `datei`.
 */
async function meldungLesen(c: Context<Angemeldet>): Promise<{ eingabe: unknown; datei: File | null } | null> {
  if (!(c.req.header("content-type") ?? "").startsWith("multipart/form-data")) {
    return { eingabe: await c.req.json().catch(() => null), datei: null };
  }
  const formular = await c.req.parseBody().catch(() => null);
  if (!formular || typeof formular.eingabe !== "string") return null;
  let eingabe: unknown;
  try {
    eingabe = JSON.parse(formular.eingabe);
  } catch {
    return null;
  }
  const datei = formular.datei;
  if (datei !== undefined && !(datei instanceof File)) return null;
  return { eingabe, datei: datei ?? null };
}

/**
 * POST /api/meldungen für jede angemeldete Person, GET /api/admin/meldungen nur für den Administrator. Ticket 316:
 * POST /api/meldungen/vorschau zeigt den Kontext vor dem Absenden, GET /api/meldungen/leser die Administratoren.
 */
export function meldungenRouten({ db, anEntwicklung }: { db: Datenbank; anEntwicklung: (m: MeldungEntwicklung) => Promise<boolean> }) {
  const routen = new Hono<Angemeldet>();

  const grenze = bodyLimit({
    maxSize: GROESSTE_DATEI_BYTES + 1024 * 1024,
    onError: (c) => c.json<Fehler>({ code: "datei_zu_gross" }, 413),
  });

  routen.post("/meldungen", grenze, async (c) => {
    const gelesen = await meldungLesen(c);
    if (!gelesen) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const geprueft = meldungEingabeSchema.safeParse(gelesen.eingabe);
    if (!geprueft.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const e = geprueft.data;
    const anhang = gelesen.datei && (await anhangPruefen(gelesen.datei));
    if (anhang === "datei_zu_gross") return c.json<Fehler>({ code: anhang }, 413);
    if (anhang === "format_unbekannt") return c.json<Fehler>({ code: anhang }, 400);
    const erlaubt: readonly string[] = MELDEKATEGORIEN[e.ort];
    const freitext = e.freitext.trim();
    if (e.kategorien.some((k) => !erlaubt.includes(k))) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    if (e.kategorien.length === 0 && freitext === "") return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);

    const gespeichert = await alsPerson(db, c.var.personId, async (tx) => {
      let kontext: Meldekontext | null = null;
      if (e.kontextMitschicken) {
        const ermittelt = await kontextErmitteln(tx, e);
        if (ermittelt === "fehlt") return false;
        kontext = ermittelt;
      }
      // Ohne RETURNING: Die Person darf ihre eigene Meldung nicht lesen, die Regel der Row-Level Security liesse es nicht zu.
      const id = randomUUID();
      await tx.insert(meldung).values({
        id,
        ort: e.ort,
        kategorien: [...new Set(e.kategorien)],
        freitext,
        kontext,
        haekchenFassung: KONTEXT_HAEKCHEN_FASSUNG,
      });
      if (anhang) await tx.insert(meldungAnhang).values({ meldungId: id, art: anhang.art, groesse: anhang.daten.length, daten: anhang.daten });
      return true;
    });
    if (!gespeichert) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.body(null, 204);
  });

  // Ticket 663: Der Server reicht nur weiter, was die Person im Fenster gelesen hat, und speichert es nicht.
  routen.post("/meldungen/entwicklung", async (c) => {
    const eingabe = await eingabeLesen(c, meldungEntwicklungSchema);
    return (await anEntwicklung(eingabe)) ? c.body(null, 204) : c.json<Fehler>({ code: "entwicklung_nicht_erreicht" }, 502);
  });

  routen.post("/meldungen/vorschau", async (c) => {
    const geprueft = await eingabeLesen(c, meldungEingabeSchema);
    const ermittelt = await alsPerson(db, c.var.personId, (tx) => kontextErmitteln(tx, geprueft));
    return c.json<MeldungVorschau>({ kontext: ermittelt === "fehlt" ? null : ermittelt });
  });

  routen.get("/meldungen/leser", async (c) => {
    const zeilen = await alsPerson(db, c.var.personId, (tx) => tx.execute<{ name: string }>(sql`SELECT meldung_leser() AS name`));
    return c.json<MeldungLeser>({ administratoren: zeilen.rows.map((z) => z.name) });
  });

  routen.get("/admin/meldungen", async (c) => {
    if (!(await istAdministrator(db, c.var.personId))) return c.json<Fehler>({ code: "kein_administrator" }, 403);
    const zeilen = await alsPerson(db, c.var.personId, (tx) =>
      tx
        .select({ m: meldung, art: meldungAnhang.art, groesse: meldungAnhang.groesse })
        .from(meldung)
        .leftJoin(meldungAnhang, eq(meldungAnhang.meldungId, meldung.id))
        .orderBy(desc(meldung.tag), desc(meldung.id)),
    );
    return c.json<Meldung[]>(zeilen.map((z) => ({ ...z.m, anhang: z.art && z.groesse !== null ? { art: z.art, groesse: z.groesse } : null })));
  });

  // Ticket 367: Nur der Administrator löscht eine Meldung, der Anhang geht mit. Row-Level Security lässt es auch in der
  // Datenbank nur ihm zu: Bei einer Person löscht die Anfrage nichts und gibt 404.
  routen.delete("/admin/meldungen/:id", async (c) => {
    if (!(await istAdministrator(db, c.var.personId))) return c.json<Fehler>({ code: "kein_administrator" }, 403);
    const id = idPflicht(c);
    const weg = await alsPerson(db, c.var.personId, (tx) => tx.delete(meldung).where(eq(meldung.id, id)).returning({ id: meldung.id }));
    return weg.length > 0 ? c.body(null, 204) : c.json<Fehler>({ code: "nicht_gefunden" }, 404);
  });

  // Ticket 357: die angehängte Datei, nur für den Administrator. Immer als Download unter neutralem Namen und mit
  // nosniff, damit der Browser eine fremde Datei nie als Seite von turned ausführt.
  routen.get("/admin/meldungen/:id/anhang", async (c) => {
    if (!(await istAdministrator(db, c.var.personId))) return c.json<Fehler>({ code: "kein_administrator" }, 403);
    const id = idPflicht(c);
    const [a] = await alsPerson(db, c.var.personId, (tx) => tx.select().from(meldungAnhang).where(eq(meldungAnhang.meldungId, id)));
    if (!a) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.body(a.daten, 200, {
      "content-type": a.art,
      "content-disposition": `attachment; filename="anhang.${ENDUNG_DER_ART[a.art]}"`,
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    });
  });

  return routen;
}
