import type { PlanSchritt } from "./schemas";

// Ticket 299: Ein Schritt der Session ist ein Stück des Pfads. Wo der Lernablauf Lernzielgruppen zählt, etwa bei der
// Frage zum Zusammenhang und bei der Nacherzählung, fasst der Code die Stücke einer Gruppe zusammen.

/** Eine Lernzielgruppe der Session mit allen ihren Stücken. `nr` ist die Nummer ihres ersten Stücks. */
export interface Plangruppe {
  nr: number;
  name: string;
  /** Die Nummern ihrer Stücke, aufsteigend. */
  stuecke: number[];
  lernziele: PlanSchritt["lernziele"];
}

/** Die Lernzielgruppen des Plans in der Reihenfolge ihres ersten Stücks. Ein Stück ohne Gruppe ist eine Gruppe für sich. */
export function plangruppen(plan: readonly PlanSchritt[]): Plangruppe[] {
  const gruppen = new Map<string, Plangruppe>();
  for (const s of [...plan].sort((a, b) => a.nr - b.nr)) {
    const schluessel = s.gruppe ?? `stueck-${String(s.nr)}`;
    const g = gruppen.get(schluessel);
    if (g) {
      g.stuecke.push(s.nr);
      g.lernziele.push(...s.lernziele);
    } else gruppen.set(schluessel, { nr: s.nr, name: s.name, stuecke: [s.nr], lernziele: [...s.lernziele] });
  }
  return [...gruppen.values()];
}
