import type { ReactNode } from "react";

// Ticket 641: die Schachfiguren von Turned, selbst gezeichnet und vom Gründer am 29.12.2026 gewählt.

export type Figurart = "p" | "n" | "b" | "r" | "q" | "k";

const FORMEN: Record<Figurart, ReactNode> = {
  p: (
    <>
      <path d="M42 50C42 66 40 72 36 80H64C60 72 58 66 58 50Z" />
      <path d="M25.5 91c0-7 4-10 9-11h31c5 1 9 4 9 11z" />
      <circle cx="50" cy="32" r="14.5" />
      <rect x="34" y="45" width="32" height="7" rx="3.5" />
    </>
  ),
  r: (
    <>
      <path d="M37 40h26l4 40H33z" />
      <path d="M22 91c0-7 4-10 9-11h38c5 1 9 4 9 11z" />
      <path d="M28 17q0-2 2-2h8q2 0 2 2v6h5v-6q0-2 2-2h6q2 0 2 2v6h5v-6q0-2 2-2h8q2 0 2 2v17q0 8-8 8H36q-8 0-8-8z" />
    </>
  ),
  b: (
    <>
      <path d="M42 54C42 66 38 72 34 80H66C62 72 58 66 58 54Z" />
      <path d="M24 91c0-7 4-10 9-11h34c5 1 9 4 9 11z" />
      <path d="M50 17C65 27 71 39 64 51H36C29 39 35 27 50 17Z" />
      <circle cx="50" cy="13" r="5.5" />
      <rect x="32" y="49" width="36" height="7" rx="3.5" />
      <path className="linie" d="M65.5 33L55 42" />
    </>
  ),
  q: (
    <>
      <path d="M34 62C36 68 34 74 28 80H72C66 74 64 68 66 62Z" />
      <path d="M22 91c0-7 4-10 9-11h38c5 1 9 4 9 11z" />
      <path d="M21 31L31 64H69L79 31L64 46L61 23L50 43L39 23L36 46Z" />
      <circle cx="20" cy="27" r="5" />
      <circle cx="38.5" cy="19" r="5" />
      <circle cx="61.5" cy="19" r="5" />
      <circle cx="80" cy="27" r="5" />
      <rect x="28" y="59" width="44" height="7" rx="3.5" />
    </>
  ),
  k: (
    <>
      <path d="M34 62C36 68 34 74 28 80H72C66 74 64 68 66 62Z" />
      <path d="M22 91c0-7 4-10 9-11h38c5 1 9 4 9 11z" />
      <path d="M46.5 7h7v6h6v7h-6v12h-7V20h-6v-7h6z" />
      <path d="M50 37C56 25 81 24 80 42C79 52 71 56 69 64H31C29 56 21 52 20 42C19 24 44 25 50 37Z" />
      <rect x="28" y="59" width="44" height="7" rx="3.5" />
    </>
  ),
  n: (
    <>
      <path d="M33 80C32 65 49 59 48 47C43 51 38 50 34 55C30 59 22 56 21 50C20 45 26 42 28 36C30 29 34 25 40 22L40 12C40 10 42 10 43 11L51 19C70 22 77 42 71 80Z" />
      <path d="M22 91c0-7 4-10 9-11h38c5 1 9 4 9 11z" />
      <circle className="auge" cx="40" cy="33" r="2.6" />
      <path className="linie" d="M57 29C65 38 67 52 64 68" />
    </>
  ),
};

/** Die Form liegt zweimal übereinander: unten mit dickem Strich als Rand um die ganze Figur, oben die Flächen. */
export function Schachfigur(props: { art: Figurart; weiss: boolean }) {
  return (
    <svg viewBox="8 2 84 94" className={props.weiss ? "schach-figur weiss" : "schach-figur schwarz"} aria-hidden="true">
      <g className="rand">{FORMEN[props.art]}</g>
      <g>{FORMEN[props.art]}</g>
    </svg>
  );
}
