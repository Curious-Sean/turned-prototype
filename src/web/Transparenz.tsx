import { useId, type ReactNode } from "react";
import type { Schluessel } from "../shared/woerterbuch";
import { Nutzungsbedingungen } from "./Nutzungsbedingungen";
import { useT } from "./sprache";

/**
 * Alles, was den Computer verlassen kann, getrennt danach, wann es gilt (Ticket 776): immer, nur mit einem verbundenen
 * Dienst oder nur beim Benutzen einer Funktion. Kommt im Code eine Verbindung dazu, kommt hier eine Zeile dazu.
 */
const IMMER = ["version", "modelle"] as const;
const MIT_DIENST = ["turny", "umschrift_ki", "websuche", "bildsuche", "claude_code", "tavily", "jina", "deepgram", "umschrift_lokal", "suche", "bildseiten", "kalender"] as const;
const MIT_FUNKTION = ["handyfoto", "meldung"] as const;

/**
 * Beispiele zum Umgang mit Daten. Die Angaben in `transparenz.beispiel.*` stammen von den verlinkten Seiten. Wer sie neu
 * liest, führt Angaben, Links und das Abrufdatum in `transparenz.beispiele.quelle` zusammen nach.
 */
const BEISPIELE = [
  {
    name: "anthropic_api",
    training: "https://privacy.claude.com/en/articles/7996868-is-my-data-used-for-model-training",
    dauer: "https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data",
  },
  {
    name: "anthropic_abo",
    training: "https://code.claude.com/docs/en/data-usage",
    dauer: "https://privacy.claude.com/en/articles/10023548-how-long-do-you-store-my-data",
  },
  {
    name: "openai_api",
    training: "https://developers.openai.com/api/docs/guides/your-data",
    dauer: "https://developers.openai.com/api/docs/guides/your-data",
  },
  {
    name: "openai_abo",
    training: "https://help.openai.com/en/articles/5722486-how-your-data-is-used-to-improve-model-performance",
    dauer: "https://help.openai.com/en/articles/8983778-chat-and-file-retention-policies-in-chatgpt",
  },
  {
    name: "google",
    training: "https://ai.google.dev/gemini-api/terms",
    dauer: "https://ai.google.dev/gemini-api/docs/usage-policies",
  },
  {
    name: "mistral",
    training: "https://help.mistral.ai/en/articles/347617-do-you-use-my-user-data-to-train-your-artificial-intelligence-models",
    dauer: "https://legal.mistral.ai/terms/privacy-policy",
  },
  {
    name: "openrouter",
    training: "https://openrouter.ai/docs/guides/privacy/provider-logging",
    dauer: "https://openrouter.ai/docs/guides/privacy/data-collection",
  },
  {
    name: "cohere",
    training: "https://cohere.com/privacy",
    dauer: "https://cohere.com/enterprise-data-commitments",
  },
  {
    name: "deepgram",
    training: "https://developers.deepgram.com/docs/the-deepgram-model-improvement-partnership-program",
    dauer: "https://developers.deepgram.com/docs/the-deepgram-model-improvement-partnership-program",
  },
  { name: "tavily", training: "https://www.tavily.com/privacy", dauer: "https://www.tavily.com/privacy" },
] as const;

/**
 * Die Seite "Transparenz und Datenschutz" nach 05-transparenz-datenschutz.md, Abschnitt "Was die Transparenzseite nennen
 * muss" (Ticket 41, neu gegliedert mit Ticket 716). Ändert sich ihr Inhalt, bekommt `ZUSTIMMUNGSFASSUNG.datenschutz` eine
 * neue Fassung.
 */
export function Transparenzseite() {
  const t = useT();
  return (
    <main className="textseite">
      <h1>{t("transparenz.titel")}</h1>

      <Abschnitt titel="transparenz.kurz.titel">
        <ul>
          <li>{t("transparenz.kurz.computer")}</li>
          <li>{t("transparenz.kurz.ki")}</li>
          <li>{t("transparenz.zusagen.sichtbarkeit_inhalt")}</li>
          <li>{t("transparenz.kurz.login")}</li>
        </ul>
      </Abschnitt>

      <Abschnitt titel="transparenz.wege.titel">
        <p>{t("transparenz.wege.einleitung")}</p>
        <h3>{t("transparenz.wege.immer")}</h3>
        <Wegetabelle wege={IMMER} />
        <h3>{t("transparenz.wege.mit_dienst")}</h3>
        <p>{t("transparenz.wege.mit_dienst_text")}</p>
        <Tabelle kopf={["transparenz.wege.dienst", "transparenz.wege.wann", "transparenz.wege.was"]}>
          {MIT_DIENST.map((w) => (
            <tr key={w}>
              <td>{t(`transparenz.weg.${w}.wohin`)}</td>
              <td>{t(`transparenz.weg.${w}.wann`)}</td>
              <td>{t(`transparenz.weg.${w}.was`)}</td>
            </tr>
          ))}
        </Tabelle>
        <h3>{t("transparenz.wege.mit_funktion")}</h3>
        <Wegetabelle wege={MIT_FUNKTION} />
        <ul>
          <li>{t("transparenz.wege.lokal")}</li>
          <li>{t("transparenz.wege.handyfoto")}</li>
        </ul>
      </Abschnitt>

      <Abschnitt titel="transparenz.beispiele.titel">
        <p>{t("transparenz.beispiele.einleitung")}</p>
        <Tabelle kopf={["transparenz.beispiele.anbieter", "transparenz.beispiele.training", "transparenz.beispiele.dauer"]}>
          {BEISPIELE.map((b) => (
            <tr key={b.name}>
              <td>{t(`transparenz.beispiel.${b.name}.name`)}</td>
              <td>
                {t(`transparenz.beispiel.${b.name}.training`)} <Quelle href={b.training} />
              </td>
              <td>
                {t(`transparenz.beispiel.${b.name}.dauer`)} <Quelle href={b.dauer} />
              </td>
            </tr>
          ))}
        </Tabelle>
        <p>{t("transparenz.beispiele.ort")}</p>
        <p className="klein leise">{t("transparenz.beispiele.quelle")}</p>
      </Abschnitt>

      <Abschnitt titel="transparenz.daten.titel">
        <ul>
          <li>{t("transparenz.daten.herunterladen")}</li>
          <li>{t("transparenz.daten.loeschen")}</li>
          <li>{t("transparenz.daten.sicherungen")}</li>
          <li>{t("transparenz.daten.messungen")}</li>
        </ul>
      </Abschnitt>

      <Abschnitt titel="transparenz.attrappen.titel">
        <p>{t("transparenz.attrappen.text")}</p>
      </Abschnitt>

      <Nutzungsbedingungen />

      <p className="klein leise">{t("transparenz.stand")}</p>
    </main>
  );
}

/** Ein Abschnitt mit Überschrift, als benannte Region, damit Tests und Vorleseprogramme ihn finden. */
function Abschnitt(props: { titel: Schluessel; children: ReactNode }) {
  const t = useT();
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h2 id={id}>{t(props.titel)}</h2>
      {props.children}
    </section>
  );
}

function Wegetabelle(props: { wege: readonly ((typeof IMMER)[number] | (typeof MIT_FUNKTION)[number])[] }) {
  const t = useT();
  return (
    <Tabelle kopf={["transparenz.wege.wann", "transparenz.wege.was", "transparenz.wege.wohin"]}>
      {props.wege.map((w) => (
        <tr key={w}>
          <td>{t(`transparenz.weg.${w}.wann`)}</td>
          <td>{t(`transparenz.weg.${w}.was`)}</td>
          <td>{t(`transparenz.weg.${w}.wohin`)}</td>
        </tr>
      ))}
    </Tabelle>
  );
}

function Tabelle(props: { kopf: Schluessel[]; children: ReactNode }) {
  const t = useT();
  return (
    <table className="textseite-tabelle">
      <thead>
        <tr>
          {props.kopf.map((k) => (
            <th key={k}>{t(k)}</th>
          ))}
        </tr>
      </thead>
      <tbody>{props.children}</tbody>
    </table>
  );
}

function Quelle({ href }: { href: string }) {
  const t = useT();
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {t("transparenz.beispiele.nachlesen")}
    </a>
  );
}
