import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Lokal, LokaleModelle, LokaleModelleSuchen, LokalSpeichern, ModellzugangStand } from "../shared/schemas";
import { alsPerson, type Datenbank } from "./db/client";
import { lokalerZugang as tabelle } from "./db/schema";
import { SchluesselAbgelehnt, type EigenerZugang } from "./eigener-schluessel";
import { AnbieterFehler, grundAus } from "./fehlergrund";
import type { Modellart } from "./gateway/katalog";
import { lokalesModell } from "./gateway/lokal";
import { modellPruefen } from "./gateway/selbsttest";
import { entschluesseln, schluesselAbleiten, schluesselSchwaerzen, Unlesbar, verschluesseln } from "./verschluesselung";

// Turny über einen Modellserver mit OpenAI-Schnittstelle unter einer eigenen Adresse, Ticket 634, etwa Strata, Ollama oder
// LM Studio. Nur wenn Turned lokal läuft: Sonst könnte eine Person den Server von turned interne Adressen abfragen lassen.

/** So lange darf der Server für die Modellliste brauchen. */
const LISTE_MS = 15_000;
/** So lange darf der Selbsttest dauern. Ein lokales Modell lädt beim ersten Aufruf oft erst in den Speicher. */
const TEST_MS = 240_000;
/** Zweck der Schlüsselableitung. Ändern macht gespeicherte Schlüssel unlesbar. */
const ZWECK = "turned lokaler zugang v1";

const DIESER_RECHNER = new Set(["127.0.0.1", "localhost", "[::1]"]);

/**
 * Prüft die Adresse und bringt sie in eine Form: ohne Schrägstrich am Ende, ohne Pfad ergänzt um "/v1". Unverschlüsselt
 * darf sie nur auf diesen Rechner zeigen, sonst gingen Gespräche und Schlüssel lesbar durchs Netz.
 */
export function adressePruefen(eingabe: string): string {
  const roh = eingabe.trim();
  const url = URL.parse(/^[a-z][a-z0-9+.-]*:\/\//i.test(roh) ? roh : `http://${roh}`);
  if (!url || (url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password || url.search || url.hash) {
    throw new SchluesselAbgelehnt("Das ist keine gültige Adresse. Ein Beispiel: http://127.0.0.1:8080/v1");
  }
  if (url.protocol === "http:" && !DIESER_RECHNER.has(url.hostname)) {
    throw new SchluesselAbgelehnt("Eine Adresse ausserhalb dieses Computers muss mit https:// beginnen, sonst gehen deine Gespräche unverschlüsselt durchs Netz.");
  }
  const pfad = url.pathname.replace(/\/+$/, "");
  return `${url.origin}${pfad === "" ? "/v1" : pfad}`;
}

const listeSchema = z.object({ data: z.array(z.object({ id: z.string().min(1) })) });

type Stand = Extract<ModellzugangStand, { modus: "lokal" }>;

export interface LokalerZugang {
  /** Für die Einstellungen. Beides null, wenn Turned nicht lokal läuft und keine Adresse gespeichert ist. */
  lesen: (personId: string) => Promise<{ lokal: Lokal | null; stand: Stand | null }>;
  /** Fragt den Server nach seinen Modellen. Wirft `SchluesselAbgelehnt` mit dem Grund. */
  modelle: (personId: string, suche: LokaleModelleSuchen) => Promise<LokaleModelle>;
  /** Prüft beide Modelle und speichert erst, wenn sie antworten. Wirft `SchluesselAbgelehnt`, ohne etwas zu ändern. */
  speichern: (personId: string, wahl: LokalSpeichern) => Promise<void>;
  loeschen: (personId: string) => Promise<void>;
  /** Ob die Person über ihre eigene Adresse läuft. Dann entscheidet ihr Modell statt Jev, damit nichts an Jev geht. */
  aktiv: (personId: string) => Promise<boolean>;
  /** Der Zugang für einen Aufruf, oder null ohne eigene Adresse. */
  zugang: (personId: string, art: Modellart) => Promise<EigenerZugang | null>;
}

export function lokalerZugangErstellen({
  db,
  geheimnis,
  nutzbar,
  fetch: abruf = fetch,
}: {
  db: Datenbank;
  /** BETTER_AUTH_SECRET, wie bei ChatGPT. */
  geheimnis: string;
  /** Ob Turned nur auf diesem Rechner läuft. */
  nutzbar: boolean;
  /** Ersetzt den Modellserver. Tests stellen ihn nach. */
  fetch?: typeof globalThis.fetch;
}): LokalerZugang {
  const ableitung = schluesselAbleiten(geheimnis, ZWECK);

  async function zeile(personId: string) {
    const [z] = await alsPerson(db, personId, (tx) => tx.select().from(tabelle).where(eq(tabelle.personId, personId)));
    return z;
  }

  /** Der Schlüssel im Klartext, leer ohne. Die Adresse ist Teil der Bindung: Er gilt nur für den Server, für den er gespeichert ist. */
  function klartext(personId: string, z: { adresse: string; schluessel: string | null }): string {
    return z.schluessel === null ? "" : entschluesseln(ableitung, `${personId} ${z.adresse}`, z.schluessel);
  }

  /** Der neue Schlüssel, ohne Angabe der gespeicherte derselben Adresse. */
  async function schluesselFuer(personId: string, adresse: string, neu: string | undefined): Promise<string> {
    if (neu !== undefined) return neu;
    const z = await zeile(personId);
    return z?.adresse === adresse ? klartext(personId, z) : "";
  }

  function nurLokal() {
    if (!nutzbar) throw new SchluesselAbgelehnt("Eine eigene Adresse geht nur, wenn Turned auf deinem Computer läuft.");
  }

  const ohneAntwort = (adresse: string) => new SchluesselAbgelehnt(`Unter ${adresse} antwortet nichts. Läuft der Modellserver?`);

  return {
    lesen: async (personId) => {
      const z = await zeile(personId);
      if (!z) return { lokal: nutzbar ? { nutzbar, ergebnisse: [] } : null, stand: null };
      let endung = "";
      try {
        const schluessel = klartext(personId, z);
        endung = schluessel.length >= 12 ? schluessel.slice(-4) : "";
      } catch (fehler) {
        if (!(fehler instanceof Unlesbar)) throw fehler;
      }
      return { lokal: { nutzbar, ergebnisse: z.ergebnisse }, stand: { modus: "lokal", adresse: z.adresse, gut: z.modellGut, guenstig: z.modellGuenstig, endung } };
    },

    modelle: async (personId, suche) => {
      nurLokal();
      const adresse = adressePruefen(suche.adresse);
      const schluessel = await schluesselFuer(personId, adresse, suche.schluessel);
      let antwort: Response;
      try {
        antwort = await abruf(`${adresse}/models`, {
          headers: schluessel === "" ? {} : { authorization: `Bearer ${schluessel}` },
          redirect: "error",
          signal: AbortSignal.timeout(LISTE_MS),
        });
      } catch {
        throw ohneAntwort(adresse);
      }
      if (antwort.status === 401 || antwort.status === 403) throw new SchluesselAbgelehnt(`${adresse} verlangt einen gültigen Schlüssel.`);
      const liste = listeSchema.safeParse(antwort.ok ? await antwort.json().catch(() => null) : null);
      if (!liste.success) throw new SchluesselAbgelehnt(`${adresse} liefert keine Liste der Modelle (HTTP ${String(antwort.status)}). Trag das Modell von Hand ein.`);
      return { adresse, modelle: [...new Set(liste.data.data.map((m) => m.id))] };
    },

    speichern: async (personId, wahl) => {
      nurLokal();
      const adresse = adressePruefen(wahl.adresse);
      const schluessel = await schluesselFuer(personId, adresse, wahl.schluessel);
      const ende = AbortSignal.timeout(TEST_MS);
      const mitEnde: typeof globalThis.fetch = (ziel, init) => abruf(ziel, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, ende]) : ende });
      const ergebnisse = [];
      for (const modell of new Set([wahl.gut, wahl.guenstig])) {
        const test = await modellPruefen(lokalesModell({ adresse, schluessel, fetch: mitEnde }, modell), modell);
        const text = test.find((e) => e.punkt === "text");
        if (text?.geht !== "ja") {
          if (ende.aborted) throw new SchluesselAbgelehnt(`${modell} hat nach vier Minuten nicht geantwortet.`);
          throw new SchluesselAbgelehnt(`${modell} antwortet nicht. ${schluesselSchwaerzen(text?.meldung ?? "", schluessel)}`.trim());
        }
        ergebnisse.push(...test.map((e) => ({ ...e, meldung: e.meldung === null ? null : schluesselSchwaerzen(e.meldung, schluessel) })));
      }
      const werte = {
        adresse,
        schluessel: schluessel === "" ? null : verschluesseln(ableitung, `${personId} ${adresse}`, schluessel),
        modellGut: wahl.gut,
        modellGuenstig: wahl.guenstig,
        ergebnisse,
      };
      await alsPerson(db, personId, (tx) =>
        tx
          .insert(tabelle)
          .values({ personId, ...werte })
          .onConflictDoUpdate({ target: tabelle.personId, set: { ...werte, geaendertAm: sql`now()` } }),
      );
    },

    loeschen: async (personId) => {
      await alsPerson(db, personId, (tx) => tx.delete(tabelle).where(eq(tabelle.personId, personId)));
    },

    aktiv: async (personId) => (await zeile(personId)) !== undefined,

    zugang: async (personId, art) => {
      const z = await zeile(personId);
      if (!z) return null;
      const modell = art === "guenstig" ? z.modellGuenstig : z.modellGut;
      // Turny wechselt nicht still auf einen anderen Anbieter: Die Inhalte sollen auf diesem Rechner bleiben.
      if (!nutzbar) throw new AnbieterFehler("lokal", modell, undefined, "Eine eigene Adresse geht nur, wenn Turned auf deinem Computer läuft.");
      let schluessel: string;
      try {
        schluessel = klartext(personId, z);
      } catch (fehler) {
        throw new AnbieterFehler("lokal", modell, undefined, `${grundAus(fehler).wortlaut}. Trag den Schlüssel in den Einstellungen neu ein.`);
      }
      const faehigkeiten = Object.fromEntries(z.ergebnisse.filter((e) => e.modell === modell).map((e) => [e.punkt, e.geht]));
      return { anbieter: "openai", modell, schluessel, lokal: { adresse: z.adresse, faehigkeiten, fetch: abruf } };
    },
  };
}
