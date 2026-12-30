import { PgBoss } from "pg-boss";
import { z } from "zod";

/** Ein Auftrag an den Worker: dieses Dokument dieser Person einlesen. Der Inhalt bleibt in Ablage und Datenbank. */
export const einleseAuftragSchema = z.object({ dokumentId: z.uuid(), personId: z.string().min(1) });
export type EinleseAuftrag = z.infer<typeof einleseAuftragSchema>;

/** Nimmt Aufträge zum Einlesen an. Ein Auftrag läuft genau einmal bis zum Ende, auch über einen Neustart hinweg. */
export interface Warteschlange {
  einreihen(auftrag: EinleseAuftrag): Promise<void>;
  /**
   * Entfernt jeden Auftrag der Person, wartend, laufend, erledigt oder gescheitert, für "Konto löschen" (Ticket 166) und "Turned zurücksetzen" (Ticket 623).
   * Ein wartender startet danach nicht mehr. Ein laufender rechnet zu Ende, aber sein Ergebnis landet nirgends.
   */
  personEntfernen(personId: string): Promise<void>;
}

/** Führt einen Auftrag aus. Wirft sie, versucht die Warteschlange es später nochmals. */
export type Arbeit = (auftrag: EinleseAuftrag) => Promise<void>;

/** Führt jeden Auftrag sofort aus, bevor `einreihen` zurückkehrt. Für Tests und Prüfskripte ohne Warteschlange. */
export function warteschlangeSofort(arbeit: Arbeit): Warteschlange {
  // Sie hält keinen Auftrag fest, es gibt nichts zu entfernen.
  return { einreihen: arbeit, personEntfernen: () => Promise.resolve() };
}

const NAME = "einlesen";

/**
 * Warteschlange in Postgres mit pg-boss (01-architektur.md). Der Worker läuft im selben Prozess: Er holt Aufträge,
 * sobald sie da sind, und arbeitet nach einem Absturz liegen gebliebene beim nächsten Start ab.
 * `url` meldet sich als turned_app an, pg-boss legt seine Tabellen im Schema pgboss an (Migration 0016).
 */
export async function warteschlangeStarten(
  url: string,
  arbeit: Arbeit,
  optionen: { abfrageSekunden?: number; wiederholungSekunden?: number } = {},
): Promise<Warteschlange & { stoppen: () => Promise<void> }> {
  const boss = new PgBoss({ connectionString: url, schema: "pgboss", createSchema: false, max: 3 });
  boss.on("error", (fehler: unknown) => {
    console.error("Warteschlange:", fehler);
  });
  await boss.start();
  // Ein Einlesen darf 30 Minuten dauern. Scheitert es, versucht der Worker es zweimal, mit Pause.
  await boss.createQueue(NAME, { expireInSeconds: 30 * 60, retryLimit: 2, retryDelay: optionen.wiederholungSekunden ?? 30, retryBackoff: true });
  // Ticket 704: Nach jedem Auftrag schaut der Worker sofort nach dem nächsten. Sonst holt pg-boss nur einen je Abfrage, und
  // ein Ordner mit 100 Dateien brauchte über drei Minuten, auch wenn jede in 0,1 s gelesen ist.
  let worker: string | null = null;
  worker = await boss.work(NAME, { pollingIntervalSeconds: optionen.abfrageSekunden ?? 2 }, async (auftraege) => {
    try {
      for (const a of auftraege) await arbeit(einleseAuftragSchema.parse(a.data));
    } finally {
      if (worker !== null) boss.notifyWorker(worker);
    }
  });
  return {
    async einreihen(auftrag) {
      await boss.send(NAME, auftrag);
    },
    async personEntfernen(personId) {
      // findJobs liefert höchstens 100 000 Aufträge pro Abfrage, darum in Runden, bis keiner mehr übrig ist.
      for (;;) {
        const auftraege = await boss.findJobs(NAME, { data: { personId }, limit: 1000 });
        if (auftraege.length === 0) return;
        await boss.deleteJob(NAME, auftraege.map((a) => a.id));
      }
    },
    stoppen: () => boss.stop({ graceful: true }),
  };
}
