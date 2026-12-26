import type { Session } from "./schemas";
import type { Schluessel } from "./woerterbuch";

/**
 * Ticket 408, 03-lernablauf.md, "Abruf während der Planerstellung": die Frage, die Turny während der Planerstellung
 * stellt. Mit Thema steht dessen Name darin, ohne Thema der Titel des Materials, ohne Material ein fester Wortlaut.
 * Lernziele nennt sie nie.
 */
export function abruffrageText(
  t: (schluessel: Schluessel, werte?: Record<string, string>) => string,
  thema: string | null,
  material: Session["abrufMaterial"],
): string {
  if (thema !== null) return t("abruf.frage", { thema });
  if (material === null) return t("abruf.frage_ohne_material");
  const titel =
    material.weitere === 0
      ? material.titel
      : t(material.weitere === 1 ? "abruf.material_ein_weiteres" : "abruf.material_weitere", { titel: material.titel, n: String(material.weitere) });
  return t("abruf.frage", { thema: titel });
}
