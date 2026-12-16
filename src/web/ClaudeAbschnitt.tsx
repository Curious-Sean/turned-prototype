import { useId } from "react";
import type { Schluessel } from "../shared/woerterbuch";
import { useT } from "./sprache";

/**
 * Der Claude-Abschnitt nach 05-transparenz-datenschutz.md und ADR 0005: ein abgeschlossener Block mit den Zusätzen zu
 * Nutzungsbedingungen und Datenschutzerklärung. Nutzt turned Claude nicht mehr, fällt er ganz weg: diese Datei löschen,
 * ihre Zeile in `Transparenz.tsx` und die Schlüssel `claude_abschnitt.*` in den Wörterbüchern. Kein anderer Abschnitt
 * verweist auf ihn.
 */
export function ClaudeAbschnitt() {
  const t = useT();
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h2 id={id}>{t("claude_abschnitt.titel")}</h2>
      <h3>{t("claude_abschnitt.nutzungsbedingungen")}</h3>
      <ul>
        <li>{t("claude_abschnitt.nb.api")}</li>
        <li>{t("claude_abschnitt.nb.limit")}</li>
        <li>
          <MitLink schluessel="claude_abschnitt.nb.policy" text="Usage Policy" href="https://www.anthropic.com/legal/aup" />
        </li>
      </ul>
      <h3>{t("claude_abschnitt.datenschutz")}</h3>
      <ul>
        <li>{t("claude_abschnitt.ds.senden")}</li>
        <li>
          <MitLink schluessel="claude_abschnitt.ds.auftrag" text="Commercial Terms" href="https://www.anthropic.com/legal/commercial-terms" />
        </li>
      </ul>
    </section>
  );
}

/** Ein Satz aus dem Wörterbuch, dessen Platzhalter {link} ein Link auf eine Seite von Anthropic ist. */
function MitLink(props: { schluessel: Schluessel; text: string; href: string }) {
  const t = useT();
  const [vor = "", nach = ""] = t(props.schluessel).split("{link}");
  return (
    <>
      {vor}
      <a href={props.href} target="_blank" rel="noopener noreferrer">
        {props.text}
      </a>
      {nach}
    </>
  );
}
