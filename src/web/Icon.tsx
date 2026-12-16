import type { CSSProperties } from "react";
import { ICON_PFADE, type IconName } from "./icon-pfade";

export type { IconName };

/**
 * Ein Icon wie die "Material Symbols Outlined" im Mockup (Ticket 232), als SVG aus `icon-pfade.ts`, ohne Schrift von
 * Google. Es übernimmt Farbe und Grösse der Schrift um es herum, ausser `groesse` oder `farbe` sind gesetzt. Für
 * Bildschirmleser ist es unsichtbar: Den Namen trägt der Knopf, als Text daneben oder als `aria-label` und `title`.
 */
export function Icon(props: { name: IconName; groesse?: number; farbe?: string; className?: string }) {
  const stil: CSSProperties = {};
  if (props.groesse !== undefined) stil.fontSize = `${String(props.groesse)}px`;
  if (props.farbe !== undefined) stil.color = props.farbe;
  return (
    <svg
      className={props.className ? `icon ${props.className}` : "icon"}
      style={stil}
      viewBox="0 -960 960 960"
      aria-hidden="true"
      focusable="false"
    >
      <path d={ICON_PFADE[props.name]} />
    </svg>
  );
}
