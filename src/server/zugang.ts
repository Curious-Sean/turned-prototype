import { createHash, timingSafeEqual } from "node:crypto";

// Ticket 696, ADR 0016: Turned öffnet ohne Login. Dafür antwortet der Server nur dem Fenster der App: Es schickt mit jeder
// Anfrage das Merkmal mit, eine zufällige Zeichenfolge, die bei jedem Start neu entsteht. Andere Programme und Webseiten auf
// demselben Rechner kennen vielleicht den Port, aber nicht das Merkmal. Die Prüfung steht in app.ts.

/** Kopf der Anfrage, in dem das Fenster das Merkmal mitschickt. */
export const MERKMAL_KOPF = "x-turned-merkmal";

const hash = (text: string) => createHash("sha256").update(text).digest();

/** Ob `kopf` das Merkmal trägt. Der Vergleich dauert immer gleich lang, so verrät die Dauer nichts. */
export function merkmalGilt(merkmal: string, kopf: Headers): boolean {
  const geschickt = kopf.get(MERKMAL_KOPF);
  return geschickt !== null && timingSafeEqual(hash(geschickt), hash(merkmal));
}
