import pg from "pg";
import { anbieterSchema, type Dienst } from "../shared/schemas";
import { bindung, DIENST_ZWECK } from "./dienstschluessel";
import { EIGENER_ZWECK } from "./eigener-schluessel";
import { STANDARD_MODELL } from "./gateway/anbieter";
import { KONTO_ZUERST } from "./konto";
import { entschluesseln, schluesselAbleiten, Unlesbar, verschluesseln } from "./verschluesselung";

// Umzug einer Installation bis 0.7.0 (Ticket 696, ADR 0016): Die Schlüssel aus der Verwaltung werden die eigenen der Person.
// Die Migration 0205 setzt `person.umzug` bei jedem Konto auf "offen". Ein neues Konto hat nichts umzuziehen.

/** Zweck, mit dem 0.7.0 die Schlüssel der Verwaltung aus BETTER_AUTH_SECRET abgeleitet hat. */
export const VERWALTUNG_ZWECK = "turned anbieterschluessel v1";

const DIENSTE = ["cohere", "deepgram", "tavily"] as const satisfies readonly Dienst[];

/**
 * Zieht die Schlüssel der Verwaltung zu der Person um, deren Konto die App öffnet. Hat sie für denselben Dienst einen
 * eigenen, bleibt ihrer. Ein Schlüssel, der umgezogen ist, verschwindet aus der Verwaltung; jeder andere bleibt gespeichert,
 * und der Rückgabewert nennt ihn. Danach steht `umzug` auf "hinweis". Alles in einer Transaktion: Bricht der Umzug
 * ab, beginnt er beim nächsten Start von vorn. Läuft als Superuser, weil turned_app die Tabellen der Verwaltung nicht liest.
 */
export async function schluesselUmziehen(
  verwaltungUrl: string,
  geheimnisse: { verwaltung: string; person: string },
): Promise<{ umgezogen: string[]; geblieben: string[] }> {
  const client = new pg.Client({ connectionString: verwaltungUrl });
  await client.connect();
  const umgezogen: string[] = [];
  const geblieben: string[] = [];
  try {
    await client.query("BEGIN");
    const { rows: konten } = await client.query<{ id: string; umzug: string | null }>(`SELECT id, umzug FROM person ${KONTO_ZUERST} FOR UPDATE`);
    const konto = konten[0];
    if (konto?.umzug === "offen") {
      const alt = schluesselAbleiten(geheimnisse.verwaltung, VERWALTUNG_ZWECK);
      const { rows: zeilen } = await client.query<{ anbieter: string; schluessel: string }>("SELECT anbieter, schluessel FROM anbieterschluessel ORDER BY anbieter");
      const { rows: wahl } = await client.query<{ art: string; anbieter: string; modell: string }>("SELECT art, anbieter, modell FROM modellwahl");
      const gut = wahl.find((w) => w.art === "gut") ?? { anbieter: "anthropic", modell: STANDARD_MODELL.anthropic };
      const guenstig = wahl.find((w) => w.art === "guenstig" && w.anbieter === gut.anbieter)?.modell ?? null;

      for (const { anbieter, schluessel } of zeilen) {
        const dienst = DIENSTE.find((d) => d === anbieter);
        const istModell = anbieter === gut.anbieter && anbieterSchema.safeParse(anbieter).success;
        let klartext: string | null = null;
        try {
          if (dienst || istModell) klartext = entschluesseln(alt, anbieter, schluessel);
        } catch (fehler) {
          if (!(fehler instanceof Unlesbar)) throw fehler;
        }
        let neu = 0;
        if (klartext !== null && dienst) {
          const verschluesselt = verschluesseln(schluesselAbleiten(geheimnisse.person, DIENST_ZWECK), bindung(konto.id, dienst), klartext);
          const r = await client.query("INSERT INTO dienstschluessel (person_id, dienst, schluessel) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [konto.id, dienst, verschluesselt]);
          neu = r.rowCount ?? 0;
        } else if (klartext !== null) {
          const verschluesselt = verschluesseln(schluesselAbleiten(geheimnisse.person, EIGENER_ZWECK), konto.id, klartext);
          const r = await client.query(
            "INSERT INTO eigener_schluessel (person_id, anbieter, modell_gut, modell_guenstig, schluessel) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING",
            [konto.id, anbieter, gut.modell, guenstig, verschluesselt],
          );
          neu = r.rowCount ?? 0;
        }
        if (neu === 0) {
          geblieben.push(anbieter);
          continue;
        }
        await client.query("DELETE FROM anbieterschluessel WHERE anbieter = $1", [anbieter]);
        umgezogen.push(anbieter);
      }
      await client.query("UPDATE person SET umzug = 'hinweis' WHERE id = $1", [konto.id]);
    }
    await client.query("COMMIT");
  } catch (fehler) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw fehler;
  } finally {
    await client.end();
  }
  return { umgezogen, geblieben };
}
