import type { HTMLAttributes } from "react";
import { useEscape } from "./escape";

/**
 * Der dunkle Grund hinter einem Dialog. Er behält Escape bei sich, so trifft die Taste nichts darunter, etwa Turnys
 * laufende Antwort. `beiEscape` schliesst den Dialog. Ohne bleibt er offen, damit keine Eingabe verloren geht.
 */
export function DialogHintergrund({ beiEscape, className, ...rest }: HTMLAttributes<HTMLDivElement> & { beiEscape?: () => void }) {
  useEscape(true, () => {
    beiEscape?.();
  });
  return <div {...rest} className={className ? `dialog-hintergrund ${className}` : "dialog-hintergrund"} />;
}
