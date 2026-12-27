import { useEffect, useState, type ReactNode } from "react";
import { ANWEISUNG_MAX, type AnweisungenStand, type AnweisungSchluessel } from "../shared/schemas";
import { anweisungAendern, anweisungenLaden } from "./api";
import { Icon } from "./Icon";
import { useT } from "./sprache";

type Abschnitt = AnweisungenStand["abschnitte"][number];
type Aendern = (schluessel: AnweisungSchluessel, neu: { text?: string; aktiv: boolean }) => void;

/**
 * Ticket 531: der Bereich "Turnys Anweisungen" in den Einstellungen (04-oberflaeche.md). Fehlt im Mockup. Die Person liest
 * jeden Abschnitt und ersetzt die anpassbaren durch einen eigenen Text. Wie bei "Hintergrund" speichert das Feld beim
 * Verlassen. `children` ist "Turnys Art", sie steht zwischen dem Hinweis und den Abschnitten.
 */
export function Anweisungen(props: { melden: (text: string, stoerung?: boolean) => void; children: ReactNode }) {
  const t = useT();
  const [stand, setStand] = useState<AnweisungenStand | null>(null);
  const [scheitert, setScheitert] = useState(false);
  useEffect(() => {
    void anweisungenLaden().then((ergebnis) => {
      if (ergebnis.ok) setStand(ergebnis.wert);
      else setScheitert(true);
    });
  }, []);
  const aendern: Aendern = (schluessel, neu) => {
    void anweisungAendern(schluessel, neu).then((ergebnis) => {
      if (ergebnis.ok) setStand(ergebnis.wert);
      else props.melden(t("fehler.allgemein"), true);
    });
  };
  const eigene = stand?.abschnitte.find((a) => a.schluessel === "eigene");
  return (
    <>
      <p className="anweisungen-hinweis">{t("anweisungen.hinweis")}</p>
      {props.children}
      {scheitert && <span className="klein fehler">{t("fehler.allgemein")}</span>}
      {stand && (
        <>
          <span className="einstellungen-bereich">{t("anweisungen.eigene")}</span>
          <div className="einstellungen-karte">
            <span className="klein leise">{t("anweisungen.eigene_hilfe")}</span>
            <Textfeld
              name={t("anweisungen.eigene")}
              wert={eigene?.text ?? ""}
              speichern={(text) => {
                aendern("eigene", { text, aktiv: true });
              }}
            />
          </div>
          <span className="einstellungen-bereich">{t("anweisungen.abschnitte")}</span>
          <div className="einstellungen-karte">
            <span className="klein leise">{t("anweisungen.abschnitte_hilfe")}</span>
            {stand.abschnitte.map((a) => (a.schluessel === "eigene" ? null : <Zeile key={a.schluessel} abschnitt={a} aendern={aendern} />))}
          </div>
          <span className="einstellungen-bereich">{t("anweisungen.gesperrt")}</span>
          <div className="einstellungen-karte">
            <span className="klein leise">{t("anweisungen.gesperrt_hilfe")}</span>
            {stand.gesperrt.map((g) => (
              <details key={g.schluessel} className="aufklapp">
                <summary>
                  <Icon name="expand_more" />
                  {t(`anweisungen.${g.schluessel}`)}
                </summary>
                <div className="anweisungen-original">{g.original}</div>
              </details>
            ))}
          </div>
        </>
      )}
    </>
  );
}

/** Ein anpassbarer Abschnitt: das Original zum Lesen, der Schalter und, wenn er an ist, der eigene Text. */
function Zeile({ abschnitt: a, aendern }: { abschnitt: Abschnitt; aendern: Aendern }) {
  const t = useT();
  // Ohne gespeicherten Text öffnet der Schalter nur das Feld, mit dem Original als Anfang.
  const [entwurf, setEntwurf] = useState(false);
  const name = t(`anweisungen.${a.schluessel}`);
  const an = a.aktiv || entwurf;
  return (
    <details className="aufklapp">
      <summary>
        <Icon name="expand_more" />
        <span className="wachsen">{name}</span>
        {a.aktiv && <span className="anweisungen-marke">{t("anweisungen.geaendert")}</span>}
        {a.originalGeaendert && <span className="anweisungen-marke neu">{t("anweisungen.original_geaendert")}</span>}
      </summary>
      <div className="anweisungen-abschnitt">
        <div className="einstellungen-zeile">
          <span className="wachsen">{t("anweisungen.eigener_text")}</span>
          <button
            type="button"
            role="switch"
            className={an ? "schalter an" : "schalter"}
            aria-checked={an}
            aria-label={`${name}: ${t("anweisungen.eigener_text")}`}
            onClick={() => {
              if (a.text === null) setEntwurf(!entwurf);
              else aendern(a.schluessel, { aktiv: !a.aktiv });
            }}
          >
            <span />
          </button>
        </div>
        {an && (
          <Textfeld
            name={name}
            wert={a.text ?? a.original}
            speichern={(text) => {
              setEntwurf(false);
              aendern(a.schluessel, { text, aktiv: true });
            }}
          />
        )}
        {a.originalGeaendert && a.text !== null && (
          <button
            type="button"
            className="link"
            onClick={() => {
              aendern(a.schluessel, { text: a.text ?? "", aktiv: a.aktiv });
            }}
          >
            {t("anweisungen.behalten")}
          </button>
        )}
        <span className="klein leise">{t("anweisungen.original")}</span>
        <div className="anweisungen-original">{a.original}</div>
      </div>
    </details>
  );
}

function Textfeld(props: { name: string; wert: string; speichern: (text: string) => void }) {
  const [text, setText] = useState(props.wert);
  useEffect(() => {
    setText(props.wert);
  }, [props.wert]);
  return (
    <textarea
      className="anweisungen-feld"
      aria-label={props.name}
      value={text}
      maxLength={ANWEISUNG_MAX}
      onChange={(ereignis) => {
        setText(ereignis.target.value);
      }}
      onBlur={() => {
        const neu = text.trim();
        if (neu !== props.wert) props.speichern(neu);
      }}
    />
  );
}
