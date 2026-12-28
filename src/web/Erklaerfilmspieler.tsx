import { erklaerfilmBauen } from "./erklaerfilm-szenen";
import { Filmspieler } from "./Filmspieler";
import { useT } from "./sprache";

/** Der Erklärfilm mit seinen Szenen, geladen erst nach dem Klick in Erklaerfilm.tsx. */
export default function Erklaerfilmspieler(props: { ende: () => void }) {
  const t = useT();
  return <Filmspieler titel={t("film.titel")} bauen={erklaerfilmBauen} ende={props.ende} />;
}
