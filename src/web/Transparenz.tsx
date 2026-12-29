import { useId, type ReactNode } from "react";
import type { Schluessel } from "../shared/woerterbuch";
import { ClaudeAbschnitt } from "./ClaudeAbschnitt";
import { Nutzungsbedingungen } from "./Nutzungsbedingungen";
import { useT } from "./sprache";

/**
 * Ticket 41: die Seite "Transparenz und Datenschutz" nach 05-transparenz-datenschutz.md, Abschnitt "Was die
 * Transparenzseite nennen muss". Aufbau wie die Datenschutzerklärung im Mockup: Titel, Abschnitte mit Überschrift, am Ende
 * der Stand. Die Tabelle "Anbieter und Modelle" nennt jeden Anbieter, an den Texte der Person gehen können: die fünf, aus
 * denen der Administrator die Modelle wählt (ADR 0007, `anbieterSchema`), Cohere (ADR 0004) und TypeSafe (ADR 0002).
 */
export function Transparenzseite() {
  const t = useT();
  return (
    <main className="textseite">
      <h1>{t("transparenz.titel")}</h1>
      <p>{t("transparenz.einleitung")}</p>

      <Abschnitt titel="transparenz.login.titel">
        <ul>
          <li>{t("transparenz.login.konto")}</li>
          <li>{t("transparenz.login.verwaltung")}</li>
          <li>{t("transparenz.login.speichern")}</li>
          <li>{t("transparenz.login.sitzung")}</li>
        </ul>
      </Abschnitt>

      <Abschnitt titel="transparenz.anbieter.titel">
        <p>{t("transparenz.anbieter.einleitung")}</p>
        <p>{t("transparenz.anbieter.eigener")}</p>
        <Tabelle
          kopf={["transparenz.anbieter.zweck", "transparenz.anbieter.modell", "transparenz.anbieter.anbieter"]}
          zeilen={(["lehren", "guenstig", "einlesen", "umschrift", "entscheider", "suche", "websuche"] as const).map((z) => [
            `transparenz.anbieter.${z}.zweck`,
            `transparenz.anbieter.${z}.modell`,
            `transparenz.anbieter.${z}.anbieter`,
          ])}
        />
        <h3>{t("transparenz.cohere.titel")}</h3>
        <Tabelle
          kopf={["transparenz.cohere.frage", "transparenz.cohere.antwort"]}
          zeilen={(["sitz", "ort", "training", "speicherdauer", "missbrauch", "unterauftrag", "vertrag"] as const).map((z) => [
            `transparenz.cohere.${z}.frage`,
            `transparenz.cohere.${z}.antwort`,
          ])}
        />
        <p className="klein leise">{t("transparenz.cohere.quelle")}</p>
        <h3>{t("transparenz.jev.titel")}</h3>
        <p>{t("transparenz.jev.text")}</p>
        <h3>{t("transparenz.deepgram.titel")}</h3>
        <p>{t("transparenz.deepgram.text")}</p>
        <h3>{t("transparenz.tavily.titel")}</h3>
        <p>{t("transparenz.tavily.text")}</p>
        <p>{t("transparenz.weitere.text")}</p>
        <h3>{t("transparenz.github.titel")}</h3>
        <p>{t("transparenz.github.text")}</p>
      </Abschnitt>

      <Abschnitt titel="transparenz.infrastruktur.titel">
        <Tabelle
          kopf={["transparenz.infrastruktur.was", "transparenz.infrastruktur.stand_spalte"]}
          zeilen={[
            ["transparenz.infrastruktur.hoster", "transparenz.infrastruktur.hoster_stand"],
            ["transparenz.infrastruktur.datenbank", "transparenz.infrastruktur.offen"],
            ["transparenz.infrastruktur.backups", "transparenz.infrastruktur.offen"],
            ["transparenz.infrastruktur.zugriff", "transparenz.infrastruktur.offen"],
          ]}
        />
      </Abschnitt>

      <Abschnitt titel="transparenz.zusagen.titel">
        <Tabelle
          kopf={["transparenz.zusagen.bereich", "transparenz.zusagen.inhalt"]}
          zeilen={(["speicherung", "loeschung", "herausgabe", "weitergabe", "verkauf", "sichtbarkeit", "messungen", "meldungen"] as const).map((z) => [
            `transparenz.zusagen.${z}`,
            `transparenz.zusagen.${z}_inhalt`,
          ])}
        />
      </Abschnitt>

      <Abschnitt titel="transparenz.attrappen.titel">
        <p>{t("transparenz.attrappen.text")}</p>
      </Abschnitt>

      <Nutzungsbedingungen />

      <ClaudeAbschnitt />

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

function Tabelle(props: { kopf: Schluessel[]; zeilen: Schluessel[][] }) {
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
      <tbody>
        {props.zeilen.map((zeile) => (
          <tr key={zeile[0]}>
            {zeile.map((k, i) => (
              <td key={i}>{t(k)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
