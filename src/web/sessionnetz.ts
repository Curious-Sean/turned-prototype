import type { Lernziel, Lernzielplan, PlanSchritt, SchrittStatus } from "../shared/schemas";

// Ticket 302: Der aufgeklappte Plan der Session ist das Netz der Themenseite (Ticket 300). Pfad ist die Reihenfolge der
// Lernziele über die Stücke der Session (Ticket 299). Gruppen, Farben und Pfeile kommen aus dem Plan des Themas, die
// Pfeile also nicht aus den Voraussetzungen der Stücke: Diese sind eine Kopie, ein neuer Pfeil stünde dort nicht.
// Lernziele des Themas ausserhalb der Session zeigt das Netz nicht.

export interface SessionNetz {
  /** Die Lernziele der Session nach Kurznummer, wie `Netz` sie erwartet. */
  ziele: Lernziel[];
  plan: Lernzielplan;
  /** Farbe je Gruppe in `plan.gruppen`: die Stelle der Gruppe im Plan des Themas, damit die Farben dort und hier gleich sind. */
  farbstellen: number[];
  /** Das erste Lernziel des laufenden Stücks, `null` ohne laufendes Stück. */
  aktuell: string | null;
  /** Lernziele erledigter und ausgelassener Stücke. Sie sind fest. */
  status: Map<string, Extract<SchrittStatus, "erledigt" | "ausgelassen">>;
}

/**
 * Das Netz zum Plan der Session. `thema`: Plan und Lernziele des Themas, `null` ohne Thema. `eigenePfeile`: die Pfeile einer
 * Session ohne Thema (Ticket 377). `null`: Der Plan trägt keine Lernziele.
 */
export function sessionNetz(
  plan: readonly PlanSchritt[],
  thema: { plan: Lernzielplan; ziele: Lernziel[] } | null,
  eigenePfeile: Lernzielplan["pfeile"] = [],
): SessionNetz | null {
  const stuecke = [...plan].sort((a, b) => a.nr - b.nr);
  const folge = stuecke.flatMap((s) => s.lernziele);
  if (folge.length === 0) return null;
  const imThema = new Map((thema?.ziele ?? []).map((z) => [z.id, z]));
  const ziele = folge
    .map(
      (l): Lernziel =>
        imThema.get(l.id) ?? {
          id: l.id,
          kurznummer: l.kurznummer,
          wortlaut: l.wortlaut,
          denkstufe: "understand",
          erkennbarAn: "",
          prioritaet: "normal",
          stand: "open",
          ausKontextEntfernt: false,
          aufgabe: false,
          grundlagen: [],
        },
    )
    .sort((a, b) => a.kurznummer.localeCompare(b.kurznummer, undefined, { numeric: true }));

  const themengruppen = thema?.plan.gruppen ?? [];
  const gruppen = new Map<string, { gruppe: Lernzielplan["gruppen"][number]; stelle: number }>();
  let fremde = 0;
  for (const s of stuecke) {
    const stelle = themengruppen.findIndex((g) => g.id === s.gruppe);
    const schluessel = stelle >= 0 && s.gruppe ? s.gruppe : `stueck-${String(s.nr)}`;
    const da = gruppen.get(schluessel);
    if (da) da.gruppe.lernziele.push(...s.lernziele.map((l) => l.id));
    else {
      const name = stelle >= 0 ? (themengruppen[stelle]?.name ?? s.name) : s.name;
      // Eine Gruppe nur der Session hat keine ID im Thema. `Netz` braucht sie nur als Schlüssel.
      const gruppeId = stelle >= 0 && s.gruppe ? s.gruppe : crypto.randomUUID();
      gruppen.set(schluessel, {
        gruppe: { id: gruppeId, name, lernziele: s.lernziele.map((l) => l.id) },
        stelle: stelle >= 0 ? stelle : themengruppen.length + fremde++,
      });
    }
  }
  const geordnet = [...gruppen.values()].sort((a, b) => a.stelle - b.stelle);
  const da = new Set(folge.map((l) => l.id));
  const status = new Map<string, "erledigt" | "ausgelassen">();
  for (const s of stuecke) {
    if (s.status === "erledigt" || s.status === "ausgelassen") for (const l of s.lernziele) status.set(l.id, s.status);
  }
  return {
    ziele,
    plan: {
      schritte: Object.fromEntries(folge.map((l, i) => [l.id, i + 1])),
      pfeile: (thema ? thema.plan.pfeile : eigenePfeile).filter((p) => da.has(p.von) && da.has(p.nach)),
      gruppen: geordnet.map((g) => g.gruppe),
    },
    farbstellen: geordnet.map((g) => g.stelle),
    aktuell: stuecke.find((s) => s.status === "laeuft")?.lernziele[0]?.id ?? null,
    status,
  };
}
