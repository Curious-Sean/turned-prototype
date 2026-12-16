// Attrappe der API von Cohere für Tests und die RLS-Prüfung (Ticket 30). Kein Test ruft Cohere echt auf.
// Embeddings: eine Zahl je Begriffsgruppe, 1 wenn der Text ein Wort der Gruppe enthält. So liegen "Herzschwäche" und
// "Herzinsuffizienz" nah beieinander, ohne dass ein Wort gleich ist. Reranker: zuerst Texte mit mehr gemeinsamen
// Gruppen, sonst in der Reihenfolge der Anfrage. Verbrauch (Ticket 158): 1000 Tokens je eingebettetem Text, 2000 je
// Rerank, in `meta.billed_units` wie bei Cohere.

/** Wörter, die für die Attrappe dasselbe bedeuten. Klein geschrieben, als Teil eines Worts gesucht. */
export const BEGRIFFSGRUPPEN: readonly (readonly string[])[] = [
  ["herzschwäche", "herzinsuffizienz", "pumpschwäche"],
  ["nasenbluten", "epistaxis"],
  ["schnarchen", "rhonchopathie"],
];

export interface CohereAnfrage {
  pfad: string;
  koerper: { model?: string; input_type?: string; texts?: string[]; query?: string; documents?: string[]; output_dimension?: number };
  schluessel: string | null;
}

export interface CohereAttrappe {
  fetch: typeof fetch;
  /** Jede Anfrage in der Reihenfolge des Eingangs. */
  anfragen: CohereAnfrage[];
  /** true: Embeddings antworten mit 503, wie bei einem Ausfall. */
  embedAus: boolean;
  /** true: der Reranker antwortet mit 503. */
  rerankAus: boolean;
  /** Ersetzt die Rangfolge des Rerankers: Indizes der Dokumente, bestes zuerst. */
  rangfolge?: (anfrage: string, dokumente: string[]) => number[];
}

function gruppen(text: string): number[] {
  const klein = text.toLowerCase();
  return BEGRIFFSGRUPPEN.map((g) => (g.some((w) => klein.includes(w)) ? 1 : 0));
}

/** Vektor der Attrappe: die Gruppen, dazu eine kleine feste Zahl, damit kein Vektor null ist. */
export function attrappenVektor(text: string): number[] {
  return [...gruppen(text), 0.1];
}

export function cohereAttrappe(): CohereAttrappe {
  const attrappe: CohereAttrappe = {
    anfragen: [],
    embedAus: false,
    rerankAus: false,
    fetch: (eingabe, init) => Promise.resolve(antworten(eingabe, init)),
  };
  function antworten(eingabe: Parameters<typeof fetch>[0], init: RequestInit | undefined): Response {
    const url = new URL(eingabe instanceof Request ? eingabe.url : String(eingabe));
    const koerper = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as CohereAnfrage["koerper"];
    const kopf = new Headers(init?.headers).get("authorization");
    attrappe.anfragen.push({ pfad: url.pathname, koerper, schluessel: kopf?.replace(/^Bearer /, "") ?? null });
    if (url.pathname === "/v2/embed") {
      if (attrappe.embedAus) return Response.json({ message: "attrappe: embed aus" }, { status: 503 });
      const vektoren = (koerper.texts ?? []).map(attrappenVektor);
      return Response.json({
        id: "attrappe",
        embeddings: { float: vektoren },
        texts: koerper.texts,
        meta: { billed_units: { input_tokens: 1000 * vektoren.length } },
      });
    }
    if (url.pathname === "/v2/rerank") {
      if (attrappe.rerankAus) return Response.json({ message: "attrappe: rerank aus" }, { status: 503 });
      const dokumente = koerper.documents ?? [];
      const anfrage = koerper.query ?? "";
      const reihenfolge =
        attrappe.rangfolge?.(anfrage, dokumente) ??
        (() => {
          const q = gruppen(anfrage);
          const passung = dokumente.map((d) => gruppen(d).reduce((s, x, i) => s + x * (q[i] ?? 0), 0));
          return dokumente.map((_, i) => i).sort((a, b) => (passung[b] ?? 0) - (passung[a] ?? 0) || a - b);
        })();
      return Response.json({
        id: "attrappe",
        results: reihenfolge.map((index, rang) => ({ index, relevance_score: 1 - rang / (reihenfolge.length + 1) })),
        meta: { billed_units: { input_tokens: 2000 } },
      });
      }
      return Response.json({ message: "unbekannter Weg" }, { status: 404 });
  }
  return attrappe;
}
