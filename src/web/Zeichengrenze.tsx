import { useT } from "./sprache";

/** Sagt, dass ein Feld voll ist. Ohne den Hinweis schnitte der Browser einen längeren Text beim Einfügen still ab (Ticket 590). */
export function Zeichengrenze({ wert, max }: { wert: string; max: number }) {
  const t = useT();
  if (wert.length < max) return null;
  return (
    <span className="klein leise" role="status">
      {t("leiste.name_max", { n: String(max) })}
    </span>
  );
}
