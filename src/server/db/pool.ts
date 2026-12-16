import pg from "pg";

export interface Pool {
  pool: pg.Pool;
  /** Erfüllt sich erst, wenn Postgres jede Verbindung des Pools beendet hat. */
  schliessen: () => Promise<void>;
}

/**
 * Ein Verbindungs-Pool mit `schliessen`, auf das Verlass ist.
 *
 * `pg.Pool.end()` erfüllt sich, sobald der Pool seinen Verbindungen das Ende angesagt hat, nicht erst,
 * wenn sie zu sind. Wer gleich danach die Datenbank mit `DROP DATABASE ... WITH (FORCE)` löscht oder
 * Postgres stoppt, trifft manchmal noch eine offene Verbindung. Postgres beendet sie mit FATAL 57P01,
 * und der Pool wirft den Fehler weiter (Ticket 46). Darum wartet `schliessen` zusätzlich auf das
 * Ende jeder Verbindung. Das Ende kommt erst, wenn Postgres die Verbindung geschlossen hat, und das tut
 * Postgres erst, nachdem es den Prozess der Verbindung abgemeldet hat.
 */
export function poolOeffnen(url: string): Pool {
  const pool = new pg.Pool({ connectionString: url, max: 5 });
  const offen = new Set<Promise<void>>();
  pool.on("connect", (client) => {
    const ende = new Promise<void>((aufloesen) => {
      client.once("end", () => {
        aufloesen();
      });
    });
    offen.add(ende);
    void ende.then(() => offen.delete(ende));
  });
  return {
    pool,
    schliessen: async () => {
      await pool.end();
      await Promise.all(offen);
    },
  };
}
