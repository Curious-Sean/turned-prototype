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

/**
 * Das Einlesen in zwei Schritten, jeder mit eigener Warteschlange (Ticket 796). `text` ist kurz und macht das Dokument
 * "bereit", `bilder` ruft Modelle auf und dauert Minuten. Gibt `text` true zurück, folgt `bilder`.
 */
export interface Einleser {
  text: (auftrag: EinleseAuftrag) => Promise<boolean>;
  bilder: Arbeit;
}

/** Führt jeden Auftrag sofort aus, bevor `einreihen` zurückkehrt. Für Tests und Prüfskripte ohne Warteschlange. */
export function warteschlangeSofort({ text, bilder }: Einleser): Warteschlange {
  return {
    einreihen: async (auftrag) => {
      if (await text(auftrag)) await bilder(auftrag);
    },
    // Sie hält keinen Auftrag fest, es gibt nichts zu entfernen.
    personEntfernen: () => Promise.resolve(),
  };
}

const TEXT = "einlesen";
const BILDER = "bildseiten";

/**
 * Warteschlange in Postgres mit pg-boss (01-architektur.md). Der Worker läuft im selben Prozess: Er holt Aufträge,
 * sobald sie da sind, und arbeitet nach einem Absturz liegen gebliebene beim nächsten Start ab.
 * `url` meldet sich als turned_app an, pg-boss legt seine Tabellen im Schema pgboss an (Migration 0016).
 */
export async function warteschlangeStarten(
  url: string,
  einleser: Einleser,
  optionen: { abfrageSekunden?: number; wiederholungSekunden?: number } = {},
): Promise<Warteschlange & { stoppen: () => Promise<void> }> {
  const boss = new PgBoss({ connectionString: url, schema: "pgboss", createSchema: false, max: 3 });
  boss.on("error", (fehler: unknown) => {
    console.error("Warteschlange:", fehler);
  });
  await boss.start();
  // Jeder Schritt darf 30 Minuten dauern. Scheitert er, versucht der Worker es zweimal, mit Pause.
  const regeln = { expireInSeconds: 30 * 60, retryLimit: 2, retryDelay: optionen.wiederholungSekunden ?? 30, retryBackoff: true };
  await boss.createQueue(TEXT, regeln);
  // Endet `text`, während die Person ihr Konto löscht, kann sein Folgeauftrag danach ankommen. Darum verschwindet er bald.
  await boss.createQueue(BILDER, { ...regeln, deleteAfterSeconds: 60 });
  // Ticket 704: Nach jedem Auftrag schaut der Worker sofort nach dem nächsten. Sonst holt pg-boss nur einen je Abfrage, und
  // ein Ordner mit 100 Dateien brauchte über drei Minuten, auch wenn jede in 0,1 s gelesen ist.
  const abarbeiten = async (name: string, arbeit: Arbeit) => {
    let worker: string | null = null;
    worker = await boss.work(name, { pollingIntervalSeconds: optionen.abfrageSekunden ?? 2 }, async (auftraege) => {
      try {
        for (const a of auftraege) await arbeit(einleseAuftragSchema.parse(a.data));
      } finally {
        if (worker !== null) boss.notifyWorker(worker);
      }
    });
  };
  await abarbeiten(TEXT, async (auftrag) => {
    if (await einleser.text(auftrag)) await boss.send(BILDER, auftrag);
  });
  let schliesst: () => void = () => undefined;
  const geschlossen = new Promise<"geschlossen">((r) => {
    schliesst = () => { r("geschlossen"); };
  });
  // Schliesst die Person Turned, wartet das Lesen der Bilder als neuer Auftrag auf den nächsten Start. Sonst zählte pg-boss
  // das Schliessen als gescheiterten Versuch und gäbe nach dem dritten auf.
  await abarbeiten(BILDER, async (auftrag) => {
    if ((await Promise.race([einleser.bilder(auftrag), geschlossen])) === "geschlossen") await boss.send(BILDER, auftrag);
  });
  return {
    async einreihen(auftrag) {
      await boss.send(TEXT, auftrag);
    },
    async personEntfernen(personId) {
      // findJobs liefert höchstens 100 000 Aufträge pro Abfrage, darum in Runden, bis keiner mehr übrig ist.
      for (const name of [TEXT, BILDER]) {
        for (;;) {
          const auftraege = await boss.findJobs(name, { data: { personId }, limit: 1000 });
          if (auftraege.length === 0) break;
          await boss.deleteJob(name, auftraege.map((a) => a.id));
        }
      }
    },
    stoppen: () => {
      // Zuerst stoppen, damit kein Worker den zurückgelegten Auftrag noch holt.
      const gestoppt = boss.stop({ graceful: true });
      schliesst();
      return gestoppt;
    },
  };
}
