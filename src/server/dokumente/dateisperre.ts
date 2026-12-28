/**
 * Ticket 636: Zeilen in der Datenbank und Dateien in der Ablage ändern sich nicht in einer Transaktion. Darum sperrt dieser
 * Prozess je Person: Wer eine Zeile mit Datei anlegt, hält die Sperre vom Speichern der Zeile bis zum Schreiben der Datei,
 * mehrere zugleich. "Konto löschen" und "Turned zurücksetzen" warten, bis alle fertig sind, und halten die Sperre allein.
 * So löschen sie entweder Zeile und Datei oder keine von beiden. Turned läuft als ein Prozess, die Sperre im Arbeitsspeicher
 * genügt.
 *
 * Nie verschachteln: Wartet eine Löschung, wartet auch eine zweite Schreibsperre auf sie, und die erste wird nie frei.
 */

interface Stand {
  schreibend: Set<Promise<unknown>>;
  loeschend: Promise<unknown> | null;
}

const personen = new Map<string, Stand>();

function standVon(personId: string): Stand {
  let stand = personen.get(personId);
  if (!stand) {
    stand = { schreibend: new Set(), loeschend: null };
    personen.set(personId, stand);
  }
  return stand;
}

function freigeben(personId: string, stand: Stand): void {
  if (stand.schreibend.size === 0 && stand.loeschend === null && personen.get(personId) === stand) personen.delete(personId);
}

/** Wartet, bis keine Löschung der Person mehr läuft. Danach geht es ohne `await` weiter, so kommt keine dazwischen. */
async function ohneLoeschung(personId: string): Promise<void> {
  for (;;) {
    const laufend = personen.get(personId)?.loeschend;
    if (!laufend) return;
    await laufend.catch(() => undefined);
  }
}

/** Legt Zeile und Datei an. Mehrere zugleich sind erlaubt, eine Löschung der Person wartet auf alle. */
export async function dateienSchreiben<T>(personId: string, arbeit: () => Promise<T>): Promise<T> {
  await ohneLoeschung(personId);
  const stand = standVon(personId);
  const lauf = arbeit();
  stand.schreibend.add(lauf);
  try {
    return await lauf;
  } finally {
    stand.schreibend.delete(lauf);
    freigeben(personId, stand);
  }
}

/** Löscht Zeilen und Dateien der Person, erst wenn kein Schreiben mehr läuft, und lässt bis zum Ende keines beginnen. */
export async function dateienLoeschen<T>(personId: string, arbeit: () => Promise<T>): Promise<T> {
  await ohneLoeschung(personId);
  const stand = standVon(personId);
  const lauf = (async () => {
    while (stand.schreibend.size > 0) await Promise.allSettled([...stand.schreibend]);
    return arbeit();
  })();
  stand.loeschend = lauf;
  try {
    return await lauf;
  } finally {
    stand.loeschend = null;
    freigeben(personId, stand);
  }
}
