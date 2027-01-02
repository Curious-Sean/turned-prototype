import { useState } from "react";
import type { Schluessel } from "../shared/woerterbuch/de";
import { Icon } from "./Icon";
import { useT } from "./sprache";

/**
 * Entschieden am 31.12.2026 vom Gründer, Ticket 753: das intelligenteste Gratis-Modell, das Bilder liest, sonst das nächste.
 * Reihenfolge nach dem "Intelligence Index" bei OpenRouter, gelesen am 31.12.2026.
 */
export const GRATIS_MODELLE = ["nvidia/nemotron-3.5-super-vl:free", "google/gemma-4-31b-it:free"];

/**
 * Ticket 751, Auftrag des Gründers vom 31.12.2026: führt Personen ohne bezahltes Abo zu einem Schlüssel von OpenRouter.
 * Ändert OpenRouter seine Knöpfe oder Preise, gehören die Texte `openrouter.*` und das Datum darin nachgeführt.
 */
export function OpenRouterAnleitung(props: { anfangsOffen: boolean; geoeffnet: () => void }) {
  const t = useT();
  const [anfangsOffen] = useState(props.anfangsOffen);
  const link = (adresse: string, text: Schluessel) => (
    <a href={`https://openrouter.ai/${adresse}`} target="_blank" rel="noopener noreferrer">
      {t(text)}
    </a>
  );
  return (
    <details className="aufklapp openrouter-anleitung" open={anfangsOffen} onToggle={(e) => { if (e.currentTarget.open) props.geoeffnet(); }}>
      <summary>
        <Icon name="expand_more" />
        {t("openrouter.titel")}
      </summary>
      <p>{t("openrouter.einleitung")}</p>
      <ol>
        <li>{t("openrouter.konto")} {link("sign-up", "openrouter.konto_link")}</li>
        <li>{t("openrouter.seite")} {link("settings/keys", "openrouter.seite_link")}</li>
        <li>
          {t("openrouter.felder")}
          <ul>
            <li>{t("openrouter.feld_name")}</li>
            <li>{t("openrouter.feld_ablauf")}</li>
            <li>{t("openrouter.feld_limit")}</li>
          </ul>
        </li>
        <li>{t("openrouter.kopieren")}</li>
        <li>{t("openrouter.einfuegen")}</li>
      </ol>
      <h4>{t("openrouter.wissen")}</h4>
      <ul>
        <li>{t("openrouter.langsam")}</li>
        <li>{t("openrouter.bilder")}</li>
        <li>{t("openrouter.modelle")} {link("models?order=intelligence-high-to-low&variant=free&input_modalities=image", "openrouter.modelle_link")}</li>
        <li>{t("openrouter.grenze")}</li>
        <li>{t("openrouter.daten")}</li>
        <li>{t("openrouter.sperre")} {link("settings/privacy", "openrouter.sperre_link")}</li>
      </ul>
      <h4>{t("openrouter.tipp")}</h4>
      <p>{t("openrouter.tipp_text")} {link("settings/credits", "openrouter.tipp_link")}</p>
      <p><strong>{t("openrouter.tipp_limit")}</strong></p>
      <p className="klein leise">{t("openrouter.stand")}</p>
    </details>
  );
}
