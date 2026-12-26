/** Ticket 251: neben welchen Eintrag der Reiter "Ordner" einen gezogenen Eintrag legt. */
export interface Nachbar {
  id: string;
  stelle: "vor" | "nach";
}

/** Setzt `id` in die Reihe, neben `nachbar` oder ohne ihn ans Ende. Stand `id` schon in der Reihe, wechselt sie den Platz. */
export function einfuegen(reihe: string[], id: string, nachbar: Nachbar | null): string[] {
  const ohne = reihe.filter((x) => x !== id);
  const stelle = nachbar ? ohne.indexOf(nachbar.id) : -1;
  if (!nachbar || stelle < 0) return [...ohne, id];
  return ohne.toSpliced(nachbar.stelle === "vor" ? stelle : stelle + 1, 0, id);
}

/**
 * Ordnet Geschwister nach den Plätzen, die die Person ihnen gab. Einträge ohne Platz behalten ihre Reihenfolge und stehen
 * zusammen am Ende, bei Sessions am Anfang: Dort steht die neueste zuerst.
 */
export function nachPlatz<T extends { id: string }>(liste: T[], plaetze: Record<string, number>, ohnePlatz: "anfang" | "ende"): T[] {
  const platz = (e: T) => plaetze[e.id] ?? (ohnePlatz === "anfang" ? -1 : Number.MAX_SAFE_INTEGER);
  return liste.toSorted((a, b) => platz(a) - platz(b));
}
