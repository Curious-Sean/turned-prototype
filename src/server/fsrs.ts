import { createEmptyCard, fsrs, Rating, type Card, type Grade, State } from "ts-fsrs";
import type { FsrsZustand } from "./db/schema";
import type { Ergebnis } from "../shared/schemas";

// Fälligkeit nach FSRS (02-datenmodell.md, "karteikarte"), wie das Plugin `flashcards` von LearnHarness als FSRS-6.
// Rechnet `ts-fsrs` mit seinen Standardwerten: 90 % gewünschte Erinnerung, Lernschritte 1 und 10 Minuten.

const planer = fsrs();

/** Die Zustände von FSRS nach ihrer gespeicherten Zahl. */
const ZUSTAENDE = [State.New, State.Learning, State.Review, State.Relearning];

/** Wie die Wiederholung lief, die vier Stufen von FSRS. */
export type Wiederholung = "nochmal" | "schwer" | "gut" | "leicht";

/** Die Stufe der Wiederholung aus dem Ergebnis einer Selbstbewertung, in der Zwischenfrage und beim Wiederholen. */
export const STUFE_NACH_ERGEBNIS = { richtig: "gut", teilweise: "schwer", falsch: "nochmal" } as const satisfies Record<Ergebnis, Wiederholung>;

const STUFE: Record<Wiederholung, Grade> = {
  nochmal: Rating.Again,
  schwer: Rating.Hard,
  gut: Rating.Good,
  leicht: Rating.Easy,
};

/** Fälligkeit und Zustand, wie sie in `karteikarte` stehen. */
export interface Faelligkeit {
  faellig: Date;
  fsrs: FsrsZustand;
}

function alsSpalten(karte: Card): Faelligkeit {
  return {
    faellig: karte.due,
    fsrs: {
      stability: karte.stability,
      difficulty: karte.difficulty,
      scheduled_days: karte.scheduled_days,
      learning_steps: karte.learning_steps,
      reps: karte.reps,
      lapses: karte.lapses,
      state: karte.state,
      last_review: karte.last_review?.toISOString() ?? null,
    },
  };
}

function alsKarte({ faellig, fsrs: z }: Faelligkeit): Card {
  return {
    ...createEmptyCard(faellig),
    stability: z.stability,
    difficulty: z.difficulty,
    scheduled_days: z.scheduled_days,
    learning_steps: z.learning_steps,
    reps: z.reps,
    lapses: z.lapses,
    state: ZUSTAENDE[z.state] ?? State.New,
    ...(z.last_review === null ? {} : { last_review: new Date(z.last_review) }),
  };
}

/** Eine neue Karte ist sofort fällig. */
export function neueKarte(jetzt: Date): Faelligkeit {
  return alsSpalten(createEmptyCard(jetzt));
}

/** Die nächste Fälligkeit nach einer Wiederholung zum Zeitpunkt `jetzt`. */
export function wiederholt(bisher: Faelligkeit, wie: Wiederholung, jetzt: Date): Faelligkeit {
  return alsSpalten(planer.next(alsKarte(bisher), jetzt, STUFE[wie]).card);
}
