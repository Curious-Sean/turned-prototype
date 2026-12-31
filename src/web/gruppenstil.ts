import type { CSSProperties } from "react";
import { GRUPPEN_FARBEN } from "./netzlage";

/** Ticket 586: `--f` Fläche, `--k` kräftiger Ton, `--auf-k` Text darauf. Ticket 748: In dunklen Themes sind hell und kräftig getauscht. Gruppen 17 bis 32 tragen dieselben Farben mit Streifen. */
export const gruppenStil = (g: number) => {
  const [hell, kraeftig] = GRUPPEN_FARBEN[g % GRUPPEN_FARBEN.length] ?? GRUPPEN_FARBEN[0];
  const gestreift = Math.floor(g / GRUPPEN_FARBEN.length) % 2 === 1;
  return {
    "--f": `light-dark(${hell}, color-mix(in srgb, ${kraeftig} 80%, #000))`,
    "--k": `light-dark(${kraeftig}, ${hell})`,
    "--auf-k": "light-dark(#fff, #10201b)",
    ...(gestreift && { "--muster": "var(--netz-streifen)" })
  } as CSSProperties;
};
