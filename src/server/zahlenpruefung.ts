import type { Entscheider } from "./entscheider";
import type { Mangel } from "./fragepruefung";
import type { Aufrufer } from "./jev";

// Ticket 437, entschieden am 23.12.2026 vom Gründer: Für sich allein fragt Turny nur einen Exakt-Wert ab, jede andere Zahl
// nur im Zusammenhang eines Konzepts. Der Code meldet die Zahl (`fragePruefen`), Jev entscheidet über den Zusammenhang.

/** Eine Frage mit dem Wortlaut ihrer Bewertungspunkte. Bei einer Aufgabe je Etappe eine, mit deren Information. */
export interface FrageMitPunkten {
  frage: string;
  punkte: string[];
}

/**
 * Lässt von den gemeldeten Zahlen nur die als Mangel stehen, die ein Bewertungspunkt für sich allein abfragt. Andere
 * Mängel bleiben unverändert. `fragen` hat bei einer Aufgabe die Etappen in ihrer Reihenfolge, sonst genau eine Frage.
 */
export async function nurZahlenAllein(maengel: Mangel[], fragen: FrageMitPunkten[], entscheider: Entscheider, wer: Aufrufer): Promise<Mangel[]> {
  const imZusammenhang = new Set<Mangel>();
  await Promise.all(
    fragen.map(async ({ frage, punkte }, i) => {
      const gemeldet = maengel.flatMap((m) => {
        const wortlaut = m.art === "zahl" && (m.etappe ?? 1) === i + 1 ? punkte[m.punkt - 1] : undefined;
        return wortlaut === undefined ? [] : [{ m, wortlaut }];
      });
      if (gemeldet.length === 0) return;
      const urteile = await entscheider.zusammenhangVerlangt?.(frage, gemeldet.map((g) => g.wortlaut), wer);
      gemeldet.forEach(({ m }, k) => {
        if (urteile?.[k] ?? true) imZusammenhang.add(m);
      });
    }),
  );
  return maengel.filter((m) => !imZusammenhang.has(m));
}
