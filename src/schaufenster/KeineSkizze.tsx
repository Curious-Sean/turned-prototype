import { useSprache } from "../web/sprache";
import { TEXTE } from "./texte";

/** Steht im Schaufenster an der Stelle der Zeichenfläche. */
export default function KeineSkizze() {
  const { sprache } = useSprache();
  return <p style={{ padding: 24 }}>{TEXTE[sprache].nichtVerfuegbar}.</p>;
}
