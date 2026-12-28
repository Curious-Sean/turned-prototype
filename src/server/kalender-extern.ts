import { Hono } from "hono";
import { asc, eq, lt, sql } from "drizzle-orm";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { externerKalender, externerTermin } from "./db/schema";
import { type Angemeldet, idPflicht } from "./http";
import { icsLesen, type ExternerTerminDaten } from "./ics-lesen";
import { KalenderAbrufFehler, type AbrufGrund } from "./kalender-abruf";
import { wortlautVon } from "./fehlergrund";
import { kalenderVerbindenSchema, type ExterneKalender, type Fehler } from "../shared/schemas";

/** Ticket 393: höchstens so viele externe Kalender je Person (Vorschlag von Fable). */
export const HOECHST_KALENDER = 5;
/** Nach so langer Zeit liest "aktualisieren" einen Kalender neu. */
const NEU_LESEN_MS = 60 * 60 * 1000;
/** Name eines Kalenders ohne X-WR-CALNAME, wie im Mockup. */
const OHNE_NAMEN = "iCal";

const FEHLERCODE: Record<AbrufGrund, { code: Fehler["code"]; status: 400 | 422 }> = {
  ungueltig: { code: "kalender_link_ungueltig", status: 400 },
  intern: { code: "kalender_link_intern", status: 400 },
  nicht_erreichbar: { code: "kalender_nicht_erreichbar", status: 422 },
  zeitlimit: { code: "kalender_nicht_erreichbar", status: 422 },
  zu_gross: { code: "kalender_zu_gross", status: 422 },
};

/** Ein Fehler, dessen Wortlaut den Link nicht mehr enthält. Geht so an die Mitte für unerwartete Fehler. */
class GeschwaerzterFehler extends Error {
  override name = "KalenderFehler";
}

/**
 * Führt `arbeit` aus und ersetzt in jedem unerwarteten Fehler den Link durch "…", in Wortlaut und Verlauf. Ein Fehler der
 * Datenbank nennt sonst die Werte der Abfrage, also auch den Link.
 */
async function ohneLink<T>(link: string, arbeit: () => Promise<T>): Promise<T> {
  try {
    return await arbeit();
  } catch (fehler) {
    if (fehler instanceof KalenderAbrufFehler) throw fehler;
    const weg = (text: string) => text.replaceAll(link, "…").replaceAll(encodeURI(link), "…");
    const neu = new GeschwaerzterFehler(weg(wortlautVon(fehler)));
    neu.stack = weg(fehler instanceof Error ? (fehler.stack ?? "") : "");
    throw neu;
  }
}

/** Was die Oberfläche sieht: die Kalender ohne Link und ihre Termine, frühester zuerst. */
async function lesen(tx: AppDb): Promise<ExterneKalender> {
  const kalender = await tx
    .select({ id: externerKalender.id, name: externerKalender.name, veraltet: externerKalender.veraltet })
    .from(externerKalender)
    .orderBy(asc(externerKalender.angelegtAm), asc(externerKalender.id));
  const termine = await tx
    .select({
      id: externerTermin.id,
      kalenderId: externerTermin.kalenderId,
      quelle: externerKalender.name,
      name: externerTermin.name,
      datum: externerTermin.datum,
      uhrzeit: sql<string | null>`to_char(${externerTermin.uhrzeit}, 'HH24:MI')`,
      endeDatum: externerTermin.endeDatum,
      endeUhrzeit: sql<string | null>`to_char(${externerTermin.endeUhrzeit}, 'HH24:MI')`,
    })
    .from(externerTermin)
    .innerJoin(externerKalender, eq(externerKalender.id, externerTermin.kalenderId))
    .orderBy(asc(externerTermin.datum), asc(externerTermin.uhrzeit), asc(externerTermin.id));
  return { kalender, termine };
}

/** Ersetzt die Termine eines Kalenders. */
async function termineErsetzen(tx: AppDb, personId: string, kalenderId: string, termine: ExternerTerminDaten[]): Promise<void> {
  await tx.delete(externerTermin).where(eq(externerTermin.kalenderId, kalenderId));
  // In Stücken: Postgres nimmt höchstens 65535 Werte je Abfrage.
  for (let i = 0; i < termine.length; i += 500) {
    await tx.insert(externerTermin).values(termine.slice(i, i + 500).map((t) => ({ ...t, personId, kalenderId })));
  }
}

/** Der Name für einen neuen Kalender, mit Nummer, wenn die Person schon einen gleichnamigen hat. */
function freierName(wunsch: string, belegt: string[]): string {
  if (!belegt.includes(wunsch)) return wunsch;
  for (let n = 2; ; n++) if (!belegt.includes(`${wunsch} ${String(n)}`)) return `${wunsch} ${String(n)}`;
}

/**
 * Ticket 393: externe Kalender über einen iCal-Link. Der Server liest den Link (`abrufen`, mit Schutz vor SSRF) und
 * speichert die Termine; sie erscheinen grau im Kalender und nicht in der ICS-Datei. Der Link ist ein Geheimnis der
 * Person: Row-Level Security lässt nur ihre Zeilen durch, keine Antwort nennt ihn, Fehler kommen ohne ihn ins Protokoll.
 * Neu gelesen wird über "aktualisieren", höchstens einmal pro Stunde; scheitert es, bleiben die alten Termine.
 */
export function kalenderExternRouten({
  db,
  abrufen,
  zeitzone,
  jetzt,
}: {
  db: Datenbank;
  abrufen: (link: string) => Promise<string>;
  zeitzone: string;
  jetzt: () => Date;
}) {
  const geschuetzt = new Hono<Angemeldet>();
  const heute = () => new Intl.DateTimeFormat("en-CA", { timeZone: zeitzone }).format(jetzt());
  /** Liest den Link und die Termine darin, oder den Grund, warum nicht. */
  const holen = async (link: string): Promise<{ name: string | null; termine: ExternerTerminDaten[] } | AbrufGrund | "kein_kalender"> => {
    try {
      return icsLesen(await abrufen(link), { zeitzone, heute: heute() }) ?? "kein_kalender";
    } catch (fehler) {
      if (fehler instanceof KalenderAbrufFehler) return fehler.grund;
      throw fehler;
    }
  };

  geschuetzt.get("/kalender-extern", async (c) => c.json<ExterneKalender>(await alsPerson(db, c.var.personId, lesen)));

  geschuetzt.post("/kalender-extern", async (c) => {
    const { personId } = c.var;
    const eingabe = kalenderVerbindenSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "kalender_link_ungueltig" }, 400);
    const { link } = eingabe.data;
    return ohneLink(link, async () => {
      const belegt = await alsPerson(db, personId, (tx) => tx.select({ name: externerKalender.name }).from(externerKalender));
      if (belegt.length >= HOECHST_KALENDER) return c.json<Fehler>({ code: "zu_viele_kalender" }, 409);
      const gelesen = await holen(link);
      if (gelesen === "kein_kalender") return c.json<Fehler>({ code: "kein_kalender" }, 422);
      if (typeof gelesen === "string") return c.json<Fehler>({ code: FEHLERCODE[gelesen].code }, FEHLERCODE[gelesen].status);
      const stand = await alsPerson(db, personId, async (tx) => {
        const name = freierName(gelesen.name ?? OHNE_NAMEN, belegt.map((b) => b.name));
        const [zeile] = await tx
          .insert(externerKalender)
          .values({ personId, link, name, abgerufenAm: jetzt() })
          .returning({ id: externerKalender.id });
        if (!zeile) throw new Error("Externer Kalender nicht gespeichert");
        await termineErsetzen(tx, personId, zeile.id, gelesen.termine);
        return lesen(tx);
      });
      return c.json<ExterneKalender>(stand, 201);
    });
  });

  // Liest jeden Kalender neu, dessen letzter Abruf über eine Stunde zurückliegt, alle zugleich. Der Zeitpunkt wird vor
  // dem Abruf gesetzt, so liest ein zweiter Tab nicht noch einmal.
  geschuetzt.post("/kalender-extern/aktualisieren", async (c) => {
    const { personId } = c.var;
    const grenze = new Date(jetzt().getTime() - NEU_LESEN_MS);
    const faellig = await alsPerson(db, personId, (tx) =>
      tx
        .update(externerKalender)
        .set({ abgerufenAm: jetzt() })
        .where(lt(externerKalender.abgerufenAm, grenze))
        .returning({ id: externerKalender.id, link: externerKalender.link }),
    );
    await Promise.all(
      faellig.map(({ id, link }) =>
        ohneLink(link, async () => {
          const gelesen = await holen(link);
          await alsPerson(db, personId, async (tx) => {
            const veraltet = typeof gelesen === "string";
            await tx.update(externerKalender).set({ veraltet }).where(eq(externerKalender.id, id));
            if (veraltet) return;
            // Inzwischen getrennt: nichts zu tun, der Fremdschlüssel liesse die Termine ohnehin nicht zu.
            const [noch] = await tx.select({ id: externerKalender.id }).from(externerKalender).where(eq(externerKalender.id, id));
            if (noch) await termineErsetzen(tx, personId, id, gelesen.termine);
          });
        }),
      ),
    );
    return c.json<ExterneKalender>(await alsPerson(db, personId, lesen));
  });

  // "Trennen": löscht den Link und über den Fremdschlüssel alle übernommenen Termine.
  geschuetzt.delete("/kalender-extern/:id", async (c) => {
    const id = idPflicht(c);
    const geloescht = await alsPerson(db, c.var.personId, (tx) =>
      tx.delete(externerKalender).where(eq(externerKalender.id, id)).returning({ id: externerKalender.id }),
    );
    if (geloescht.length === 0) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.body(null, 204);
  });

  return geschuetzt;
}
