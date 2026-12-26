import type { Lernzielgruppe, Lernzielplan } from "../shared/schemas";

// Ticket 301: Rechnungen hinter den Gesten im Netz des Plans, wie im Prototyp `work/prototyp-plan/netz.html`.

type Pfeil = { von: string; nach: string };

/** Setzt den Pfad: Schritt 1 bis n in der Reihenfolge von `folge`. Lernziele ohne Schritt bleiben in der Zwischenablage. */
export function pfadSetzen(stand: Lernzielplan, folge: string[]): Lernzielplan {
  const platz = new Map(folge.map((id, i) => [id, i + 1]));
  const schritte = Object.fromEntries(Object.entries(stand.schritte).map(([id, s]) => [id, platz.get(id) ?? (s === null ? null : s)]));
  return { ...stand, schritte };
}

/** Die Grundlagen von `id`, die im Pfad nach ihm kommen. */
export function zuFrueh(folge: string[], pfeile: Pfeil[], id: string): string[] {
  const hier = folge.indexOf(id);
  return pfeile.filter((p) => p.nach === id && folge.indexOf(p.von) > hier).map((p) => p.von);
}

/**
 * Ordnet den Pfad so, dass keine Grundlage nach ihrem Lernziel kommt. Danach bleibt die Person möglichst in derselben
 * Lernzielgruppe, sonst gilt die bisherige Reihenfolge. Ein Kreis bricht nichts: Was übrig bleibt, kommt in alter Folge.
 */
export function nachGrundlagenOrdnen(folge: string[], pfeile: Pfeil[], gruppen: Lernzielgruppe[]): string[] {
  const gruppeVon = new Map<string, string>();
  for (const g of gruppen) for (const id of g.lernziele) gruppeVon.set(id, g.id);
  const da = new Set(folge);
  const vorher = (id: string) => pfeile.filter((p) => p.nach === id && da.has(p.von)).map((p) => p.von);
  const neu: string[] = [];
  const drin = new Set<string>();
  let gruppe: string | undefined;
  while (neu.length < folge.length) {
    const frei = folge.filter((id) => !drin.has(id) && vorher(id).every((v) => drin.has(v)));
    const naechstes =
      frei.find((id) => gruppe !== undefined && gruppeVon.get(id) === gruppe) ?? frei[0] ?? folge.find((id) => !drin.has(id));
    if (naechstes === undefined) break;
    neu.push(naechstes);
    drin.add(naechstes);
    gruppe = gruppeVon.get(naechstes);
  }
  return neu;
}


/** Ordnet ein Lernziel einer Lernzielgruppe zu und nimmt es aus seiner bisherigen. */
export function gruppeSetzen(stand: Lernzielplan, id: string, gruppeId: string): Lernzielplan {
  const gruppen = stand.gruppen.map((g) => ({
    ...g,
    lernziele: g.id === gruppeId ? [...g.lernziele.filter((l) => l !== id), id] : g.lernziele.filter((l) => l !== id),
  }));
  return { ...stand, gruppen };
}
