import { createContext, useContext, useState } from "react";
import { GUTTUN_LAENGE_MAX, GUTTUN_MAX, type GuttunListe } from "../shared/schemas";
import { EinstellungenOeffnenKontext, useEinstellungen, type Einstellungen } from "./Einstellungen";
import { Atemuebung } from "./Atemuebung";
import { Icon } from "./Icon";
import { useT } from "./sprache";

// Ticket 205: was der Person guttut und wie sie einen Lernerfolg feiert (03-lernablauf.md, "Abweichung").

export const GUTTUN_ANKER = "einstellungen-guttun";

/** Speichert Einstellungen aus einer Ansicht tief unten, etwa aus dem Gespräch. `Start` gibt es weiter. */
export const EinstellungenAendernKontext = createContext<((neu: Partial<Einstellungen>) => void) | null>(null);

/** Eine der zwei Listen in den Einstellungen: anlegen, ändern, löschen, höchstens vier Einträge. */
export function Guttunliste(props: { liste: GuttunListe; eintraege: string[]; aendern: (neu: string[]) => void }) {
  const t = useT();
  const { liste, eintraege } = props;
  const [neu, setNeu] = useState("");
  const voll = eintraege.length >= GUTTUN_MAX;
  return (
    <div className="einstellungen-karte einstellungen-websites">
      <b>{t(`guttun.${liste}`)}</b>
      <span className="klein leise">{t(`guttun.${liste}_hilfe`)}</span>
      <ul aria-label={t(`guttun.${liste}`)}>
        {eintraege.map((eintrag, i) => (
          <li key={eintrag} className="einstellungen-zeile">
            <input
              className="wachsen"
              defaultValue={eintrag}
              maxLength={GUTTUN_LAENGE_MAX}
              aria-label={t("guttun.eintrag", { eintrag })}
              onBlur={(e) => {
                const text = e.currentTarget.value.trim();
                if (text === "" || eintraege.includes(text)) e.currentTarget.value = eintrag;
                else props.aendern(eintraege.map((x, j) => (j === i ? text : x)));
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
            />
            <button
              type="button"
              className="symbol"
              title={t("guttun.loeschen", { eintrag })}
              aria-label={t("guttun.loeschen", { eintrag })}
              onClick={() => {
                props.aendern(eintraege.filter((x) => x !== eintrag));
              }}
            >
              <Icon name="close" groesse={16} />
            </button>
          </li>
        ))}
      </ul>
      {voll ? (
        <span className="klein leise">{t("guttun.voll")}</span>
      ) : (
        <form
          className="einstellungen-zeile"
          onSubmit={(e) => {
            e.preventDefault();
            const text = neu.trim();
            if (text !== "" && !eintraege.includes(text)) props.aendern([...eintraege, text]);
            setNeu("");
          }}
        >
          <input
            className="wachsen"
            value={neu}
            maxLength={GUTTUN_LAENGE_MAX}
            placeholder={t(`guttun.${liste}_platzhalter`)}
            aria-label={t(`guttun.${liste}_neu`)}
            onChange={(e) => {
              setNeu(e.target.value);
            }}
          />
          <button type="submit" className="symbol" title={t(`guttun.${liste}_neu`)} aria-label={t(`guttun.${liste}_neu`)}>
            <Icon name="add" groesse={16} />
          </button>
        </form>
      )}
    </div>
  );
}

/** Unter Turnys Nachricht bei "Angst und Anspannung": die Atemübung und die eigenen Einträge. Ein Klick antwortet Turny. */
export function GuttunWahl({ waehlen }: { waehlen: (text: string) => void }) {
  const t = useT();
  const { ressourcen } = useEinstellungen();
  const [atmen, setAtmen] = useState(false);
  return (
    <div className="abweichung-knoepfe" role="group" aria-label={t("guttun.ressourcen")}>
      <button
        type="button"
        className="neben klein-knopf"
        onClick={() => {
          setAtmen(true);
        }}
      >
        {t("warten.atmen")}
      </button>
      {ressourcen.map((eintrag) => (
        <button
          key={eintrag}
          type="button"
          className="chip"
          onClick={() => {
            waehlen(t("guttun.ressourcen_antwort", { eintrag }));
          }}
        >
          {eintrag}
        </button>
      ))}
      {atmen && (
        <Atemuebung
          meldung={null}
          schliessen={() => {
            setAtmen(false);
          }}
        />
      )}
    </div>
  );
}

/** Unter Turnys Frage nach dem Feiern: die eigenen Einträge. Ohne Einträge nichts, die Person schreibt selbst. */
export function FeiernWahl({ waehlen }: { waehlen: (text: string) => void }) {
  const t = useT();
  const { feiern } = useEinstellungen();
  if (feiern.length === 0) return null;
  return (
    <div className="abweichung-knoepfe" role="group" aria-label={t("guttun.feiern")}>
      {feiern.map((eintrag) => (
        <button
          key={eintrag}
          type="button"
          className="chip"
          onClick={() => {
            waehlen(t("guttun.feiern_antwort", { eintrag }));
          }}
        >
          {eintrag}
        </button>
      ))}
    </div>
  );
}

/** Turny bietet an, etwas Neues zu speichern. Gespeichert wird nur mit dem Klick der Person. */
export function MerkenAngebot({ liste, text }: { liste: GuttunListe; text: string }) {
  const t = useT();
  const eintraege = useEinstellungen()[liste];
  const aendern = useContext(EinstellungenAendernKontext);
  const oeffnen = useContext(EinstellungenOeffnenKontext);
  if (!aendern) return null;
  if (eintraege.includes(text)) return <span className="klein leise">{t("guttun.gespeichert", { eintrag: text })}</span>;
  if (eintraege.length >= GUTTUN_MAX)
    return (
      <span className="klein leise">
        {t("guttun.voll_gespraech", { eintrag: text })}{" "}
        {oeffnen && (
          <button
            type="button"
            className="link"
            onClick={() => {
              oeffnen({ bereich: "lernen", anker: GUTTUN_ANKER });
            }}
          >
            {t("abweichung.einstellungen")}
          </button>
        )}
      </span>
    );
  return (
    <button
      type="button"
      className="neben klein-knopf"
      onClick={() => {
        aendern({ [liste]: [...eintraege, text] });
      }}
    >
      {t(`guttun.${liste}_speichern`, { eintrag: text })}
    </button>
  );
}

/** Im Fenster des Pomodoro während der Pause: die eigenen Einträge als Ideen und die Atemübung. */
export function Pausenideen({ atmen }: { atmen: () => void }) {
  const t = useT();
  const { ressourcen } = useEinstellungen();
  return (
    <div className="pausenideen" role="group" aria-label={t("guttun.pause")}>
      <span className="pomodoro-marke">{t("guttun.pause")}</span>
      {ressourcen.length > 0 && (
        <ul>
          {ressourcen.map((eintrag) => (
            <li key={eintrag}>{eintrag}</li>
          ))}
        </ul>
      )}
      <button type="button" className="neben klein-knopf" onClick={atmen}>
        {t("warten.atmen")}
      </button>
    </div>
  );
}
