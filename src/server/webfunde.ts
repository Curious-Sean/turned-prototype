import { Hono, type Context } from "hono";
import { and, eq, isNull } from "drizzle-orm";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { dokument, session } from "./db/schema";
import { type Angemeldet, eingabeLesen } from "./http";
import { besitzerSpalten, besitzerVorhanden, vonBesitzer, type Besitzer } from "./dokumente/besitz";
import type { Ablage } from "./dokumente/ablage";
import { dateienSchreiben } from "./dokumente/dateisperre";
import { vorpruefen, type Vorpruefung } from "./dokumente/material";
import type { Warteschlange } from "./dokumente/warteschlange";
import { dokumentPasst } from "../shared/seitengrenze";
import { evidenzHinzufuegenSchema, type EvidenzDokument, type EvidenzHinzufuegen, type Fehler, type Recherchebericht, type Umfang } from "../shared/schemas";
import type { Seitenlesen } from "./webseite";

// Ticket 303, entschieden am 21.12.2026 vom Gründer: Ein Fund aus dem Web, den die Person hinzufügt,
// wird Material der Session mit Fundstelle (03-lernablauf.md, "Materialtreue"). Der Server
// legt dafür ein Text-Dokument an, das durch den gewohnten Einleser läuft. So gelten Belege, Viewer, Schalter und
// Papierkorb ohne eigenen Weg. Ticket 708, ADR 0017: Ist die Seite frei zugänglich, wird ihr ganzer Text zum Dokument, ein
// PDF bleibt ein PDF. Auch ein Bericht, den Turny geschrieben hat, wird ein Text-Dokument. Die Spalte `webadresse` unterscheidet es von einer hochgeladenen Datei.

/** Vermerk in `nicht_vertraulich_fassung`: Die Person hat nichts bestätigt, der Text stammt von einer öffentlichen Seite. */
const WEBFUND_FASSUNG = "webfund: öffentliche Seite aus der Websuche, keine Bestätigung der Person";
const BERICHT_FASSUNG = "recherchebericht: von Turny aus öffentlichen Seiten geschrieben, keine Bestätigung der Person";

/** Der Text einer Quelle aus der Suche nach externer Evidenz. `ganz`: der Text der Seite, null heisst nur Auszug oder KI-erzeugtes Dokument. */
function quelleText(q: { titel: string; url: string; auszug: string; ki: boolean }, ganz: string | null, abgerufen: Date): string {
  return [
    q.titel,
    "",
    `Quelle aus dem Web: ${q.url}`,
    `Abgerufen am ${abgerufen.toISOString().slice(0, 10)}. Turned hat die Quelle nicht geprüft.`,
    ...(ganz !== null ? [] : q.ki ? ["KI-erzeugtes Dokument: Die KI hat diesen Text über die Seite geschrieben, er ist nicht der Wortlaut der Seite. Turned konnte die Seite nicht lesen."] : ["Nur Auszug aus der Suche, nicht die ganze Seite."]),
    "",
    ganz ?? q.auszug.trim(),
    "",
  ].join("\n");
}

function berichtText({ titel, text }: Recherchebericht, geschrieben: Date): string {
  return [`# ${titel}`, "", `Von Turny geschrieben am ${geschrieben.toISOString().slice(0, 10)}, aus Quellen im Web. Prüf die Aussagen an den genannten Quellen.`, "", text, ""].join("\n");
}

/** Was als Dokument entsteht. `pruefname` trägt die Endung, nach der vorpruefen das Format bestimmt. */
interface Neu {
  pruefname: string;
  dateiname: string;
  daten: Uint8Array;
  webadresse: string | null;
  fassung: string;
}

type Angelegt = { dokumentId: string; neu: boolean } | { fehler: Extract<Vorpruefung, { ok: false }>["code"] | "zu_viele_seiten" | "nicht_gefunden" };

/** Wem ein Fund für eine Session gehört: ihrem Thema wie ein Upload, ohne Thema der Session selbst. */
async function besitzerDerSession(tx: AppDb, sessionId: string): Promise<Besitzer | null> {
  const [s] = await tx.select({ themaId: session.themaId }).from(session).where(eq(session.id, sessionId));
  if (!s) return null;
  return s.themaId === null ? { art: "session", sessionId } : { art: "thema", themaId: s.themaId };
}

async function besitzerAus(tx: AppDb, ziel: EvidenzHinzufuegen["ziel"]): Promise<Besitzer | null> {
  if (ziel.art === "session") return besitzerDerSession(tx, ziel.sessionId);
  return (await besitzerVorhanden(tx, ziel)) ? ziel : null;
}

interface Teile {
  db: Datenbank;
  ablage: Ablage;
  warteschlange: Warteschlange;
}

/** Legt das Dokument an und reiht das Einlesen ein. Dieselbe Adresse beim selben Besitzer gibt es nur einmal. */
async function anlegen({ db, ablage, warteschlange }: Teile, personId: string, neu: Neu, besitzerLesen: (tx: AppDb) => Promise<Besitzer | null>): Promise<Angelegt> {
  const geprueft = await vorpruefen(neu.pruefname, neu.daten);
  if (!geprueft.ok) return { fehler: geprueft.code };
  if (!dokumentPasst(geprueft.seitenzahl)) return { fehler: "zu_viele_seiten" };

  // Zeile und Datei unter der Sperre der Person, wie beim Upload (Ticket 636, dokumente/dateisperre.ts).
  return dateienSchreiben(personId, async (): Promise<Angelegt> => {
    const zeile = await alsPerson(db, personId, async (tx) => {
      const besitzer = await besitzerLesen(tx);
      if (!besitzer) return null;
      const spalten = besitzerSpalten(besitzer);
      if (neu.webadresse !== null) {
        const [da] = await tx
          .select({ id: dokument.id })
          .from(dokument)
          .where(
            and(
              eq(dokument.webadresse, neu.webadresse),
              spalten.themaId === null ? isNull(dokument.themaId) : vonBesitzer({ art: "thema", themaId: spalten.themaId }),
              spalten.sessionId === null ? isNull(dokument.sessionId) : eq(dokument.sessionId, spalten.sessionId),
              isNull(dokument.geloeschtAm),
            ),
          );
        if (da) return { id: da.id, neu: false };
      }
      const [zeileNeu] = await tx
        .insert(dokument)
        .values({
          personId,
          ...spalten,
          ...geprueft.lesart,
          dateiname: neu.dateiname,
          webadresse: neu.webadresse,
          seitenzahl: geprueft.seitenzahl,
          woerter: geprueft.woerter,
          nichtVertraulichAm: new Date(),
          nichtVertraulichFassung: neu.fassung,
        })
        .returning({ id: dokument.id });
      if (!zeileNeu) throw new Error("Webfund nicht gespeichert");
      return { id: zeileNeu.id, neu: true };
    });
    if (!zeile) return { fehler: "nicht_gefunden" };
    if (zeile.neu) {
      try {
        await ablage.speichern(personId, zeile.id, neu.daten);
        await warteschlange.einreihen({ dokumentId: zeile.id, personId });
      } catch (fehler) {
        console.error("Einlesen des Webfunds nicht gestartet:", fehler);
        await alsPerson(db, personId, (tx) => tx.update(dokument).set({ status: "fehlgeschlagen" }).where(eq(dokument.id, zeile.id)));
        throw fehler;
      }
    }
    return { dokumentId: zeile.id, neu: zeile.neu };
  });
}

function ablehnen(c: Context, code: Extract<Angelegt, { fehler: unknown }>["fehler"]) {
  return c.json<Fehler>({ code }, code === "nicht_gefunden" ? 404 : code === "zu_viele_seiten" ? 422 : 400);
}

const kodieren = (text: string) => new TextEncoder().encode(text);

/**
 * POST /api/sessions/:id/webfunde: ein Treffer aus dem Fenster in der Session, als Auszug.
 * POST /api/evidenz/dokumente: eine Quelle mit ganzem Text, wo er frei zugänglich ist, oder ein Bericht (Ticket 708).
 */
export function webfundRouten({ lesen, ...teile }: Teile & { lesen: Seitenlesen }) {
  const routen = new Hono<Angemeldet>();

  routen.post("/evidenz/dokumente", async (c) => {
    const { ziel, fund } = await eingabeLesen(c, evidenzHinzufuegenSchema);
    let neu: Neu;
    let umfang: Umfang = "ganz";
    if (fund.art === "bericht") {
      // Mit der Endung liest der Einleser die Überschriften des Berichts als Inhaltsverzeichnis.
      const name = `${fund.titel}.md`;
      neu = { pruefname: name, dateiname: name, daten: kodieren(berichtText(fund, new Date())), webadresse: null, fassung: BERICHT_FASSUNG };
    } else {
      const url = new URL(fund.url).toString();
      const inhalt = await lesen(c.var.personId, url);
      const gemeinsam = { dateiname: fund.titel, webadresse: url, fassung: WEBFUND_FASSUNG };
      if (typeof inhalt === "object" && inhalt.art === "pdf") {
        neu = { ...gemeinsam, pruefname: "webfund.pdf", daten: inhalt.daten };
      } else {
        const ganz = typeof inhalt === "object" && inhalt.art === "text" && inhalt.text.trim() !== "" ? inhalt.text : null;
        // Ticket 773: Ein Abstract bleibt ein Auszug, steht aber ganz im Dokument.
        const auszug = typeof inhalt === "object" && inhalt.art === "abstract" ? { ...fund, auszug: inhalt.text, ki: false } : fund;
        // Ticket 722: Ohne Text der Seite und ohne Auszug entstünde ein leeres Dokument.
        if (ganz === null && auszug.auszug.trim() === "") return ablehnen(c, "datei_unlesbar");
        if (ganz === null) umfang = auszug.ki ? "ki" : "auszug";
        neu = { ...gemeinsam, pruefname: "webfund.txt", daten: kodieren(quelleText(auszug, ganz, new Date())) };
      }
    }
    const ergebnis = await anlegen(teile, c.var.personId, neu, (tx) => besitzerAus(tx, ziel));
    if ("fehler" in ergebnis) return ablehnen(c, ergebnis.fehler);
    return c.json<EvidenzDokument>({ dokumentId: ergebnis.dokumentId, umfang }, ergebnis.neu ? 201 : 200);
  });

  return routen;
}
