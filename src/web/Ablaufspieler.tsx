import { useMemo } from "react";
import type { Sprache } from "../shared/schemas";
import type { AblaufId } from "./Ablaeufe";
import { ablaufBauen } from "./ablauf-szenen";
import { Filmspieler } from "./Filmspieler";

/** Ein Ablauf mit seinen Szenen, geladen erst, wenn einer startet. */
export default function Ablaufspieler(props: { ablauf: AblaufId; titel: string }) {
  const { ablauf } = props;
  const bauen = useMemo(() => (sprache: Sprache, schmal: boolean) => ablaufBauen(ablauf, sprache, schmal), [ablauf]);
  return <Filmspieler titel={props.titel} bauen={bauen} ende={() => undefined} />;
}
