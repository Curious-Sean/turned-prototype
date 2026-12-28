import { createReactBlockSpec } from "@blocknote/react";
import { FACHZEICHEN_ARTEN } from "../shared/fachzeichen";
import { ABSCHNITT_BLOCK, DIAGRAMM_BLOCK, FACHZEICHEN_BLOCK } from "../shared/mitschrift-inhalt";
import { Fachzeichenbild } from "./Fachzeichen";
import { useT } from "./sprache";
import { Diagramm } from "./TurnyFragen";

/**
 * Ticket 204, ADR 0009: die zwei Blockarten, die nur in der Mitschrift vorkommen. Beide fehlen im Menü "/": Die
 * Abschnitte sind fest, Diagramme schreibt Turny.
 */
export const ABSCHNITT_SCHLUESSEL = { faehigkeiten: "mitschrift.faehigkeiten", konzepte: "mitschrift.konzepte", fakten: "mitschrift.fakten" } as const;

/** Einer der drei festen Abschnitte. Ohne Text, der Name steht in der Sprache der Oberfläche da. */
export const abschnittBlock = createReactBlockSpec(
  { type: ABSCHNITT_BLOCK, propSchema: { abschnitt: { default: "fakten" } }, content: "none" },
  { render: (props) => <Abschnittsname abschnitt={props.block.props.abschnitt} /> },
);

function Abschnittsname(props: { abschnitt: string }) {
  const t = useT();
  const schluessel = props.abschnitt in ABSCHNITT_SCHLUESSEL ? ABSCHNITT_SCHLUESSEL[props.abschnitt as keyof typeof ABSCHNITT_SCHLUESSEL] : ABSCHNITT_SCHLUESSEL.fakten;
  return (
    <span className="mitschrift-abschnitt-name" role="heading" aria-level={2} contentEditable={false}>
      {t(schluessel)}
    </span>
  );
}

/** Ein Mermaid-Diagramm, wie Turny es in die Mitschrift schreibt. */
export const diagrammBlock = createReactBlockSpec(
  { type: DIAGRAMM_BLOCK, propSchema: { mermaid: { default: "" } }, content: "none" },
  { render: (props) => <Diagramm quelltext={props.block.props.mermaid} /> },
);

/** Ticket 555: eine Formel, Strukturformel oder Notenzeile, wie Turny sie in die Mitschrift schreibt. */
export const fachzeichenBlock = createReactBlockSpec(
  { type: FACHZEICHEN_BLOCK, propSchema: { art: { default: "formel", values: FACHZEICHEN_ARTEN }, quelltext: { default: "" } }, content: "none" },
  { render: (props) => <Fachzeichenbild art={props.block.props.art} quelltext={props.block.props.quelltext} /> },
);
