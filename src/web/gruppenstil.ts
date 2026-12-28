import type { CSSProperties } from "react";
import { GRUPPEN_FARBEN } from "./netzlage";

/** Ticket 586: `--f` heller Ton, `--k` kräftiger Ton. Gruppen 17 bis 32 tragen dieselben Farben mit Streifen. */
export const gruppenStil = (g: number) => {
  const [hell, kraeftig] = GRUPPEN_FARBEN[g % GRUPPEN_FARBEN.length] ?? GRUPPEN_FARBEN[0];
  const gestreift = Math.floor(g / GRUPPEN_FARBEN.length) % 2 === 1;
  return { "--f": hell, "--k": kraeftig, ...(gestreift && { "--muster": "var(--netz-streifen)" }) } as CSSProperties;
};
