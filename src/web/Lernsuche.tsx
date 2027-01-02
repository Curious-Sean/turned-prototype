import { useId, useRef, useState, type SyntheticEvent } from "react";
import type { Lernsuche as Ergebnis, Lerntreffer, Suchantwort } from "../shared/schemas";
import { lernsucheLaden, lernsucheMitTurny } from "./api";
import { Suchrueckfragen } from "./ExterneEvidenz";
import { Icon } from "./Icon";
import { SESSION_SYMBOL } from "./inhalt-symbole";
import { Info } from "./Rahmenfelder";
import { Fehlermeldung } from "./Meldefenster";
import { useT } from "./sprache";

/**
 * Ticket 289, entschieden am 20.12.2026 vom Gründer: das Suchfeld zuoberst auf der Übersicht. Kein Chat: Sichtbar sind nur
 * die aktuelle Eingabe, sie bleibt im Feld stehen, und ihr Ergebnis.
 * Ticket 786: Ist ein Sprachmodell verbunden, wählt es die Treffer und fragt zurück, wenn die Eingabe mehrdeutig ist.
 * Ticket 272: Die Anfrage geht erst mit Enter oder dem Knopf hinaus, nicht beim Tippen. Jedes Abschicken löst genau eine
 * Anfrage aus, auch mit derselben Eingabe. Scheitert sie, steht eine Zeile unter dem Feld.
 */
export function Lernsuche(props: {
  /** Ticket 258: öffnet einen Treffer, eine Session oder ein Kartendeck. */
  oeffnen: (treffer: Lerntreffer) => void;
  /** Fehlt auf der Themenseite. */
  neuesThema?: () => void;
  /** Ticket 267: öffnet die Suche im Vollbild mit dieser Anfrage. */
  inAllemSuchen: (anfrage: string) => void;
  /** Ticket 570: Auf der Themenseite findet die Suche nur Sessions und Karten dieses Themas. */
  themaId?: string;
  /** Ticket 697: Cohere ist eingerichtet, die Suche findet auch nach Bedeutung. Feld und "i" sagen es. */
  nachBedeutung: boolean;
  /** Ticket 786: Turny sucht, nur mit verbundenem Sprachmodell. */
  mitTurny: boolean;
}) {
  const t = useT();
  const feld = t(props.themaId !== undefined ? "lernsuche.feld_thema" : props.mitTurny || props.nachBedeutung ? "lernsuche.feld_bedeutung" : "lernsuche.feld");
  const hinweis = t(
    props.themaId === undefined
      ? props.mitTurny ? "lernsuche.hinweis_turny" : props.nachBedeutung ? "lernsuche.hinweis_bedeutung" : "lernsuche.hinweis"
      : props.mitTurny ? "lernsuche.hinweis_thema_turny" : props.nachBedeutung ? "lernsuche.hinweis_thema_bedeutung" : "lernsuche.hinweis_thema",
  );
  const hinweisId = useId();
  const [eingabe, setEingabe] = useState("");
  /** Zählt jedes Abschicken. Nur die Antwort auf das letzte gilt. */
  const laufend = useRef(0);
  const [sucht, setSucht] = useState(false);
  const [fehler, setFehler] = useState(false);
  // Solange die Antwort zur neuen Eingabe aussteht, bleibt die letzte Liste stehen, damit nichts springt.
  const [stand, setStand] = useState<{ anfrage: string; ergebnis: Ergebnis } | null>(null);

  function absenden(e: SyntheticEvent) {
    e.preventDefault();
    const anfrage = eingabe.trim();
    if (anfrage !== "") void suchen(anfrage);
  }

  async function suchen(anfrage: string, antworten?: Suchantwort[]) {
    const nr = ++laufend.current;
    setSucht(true);
    setFehler(false);
    const antwort = props.mitTurny ? await lernsucheMitTurny(anfrage, props.themaId, antworten) : await lernsucheLaden(anfrage, props.themaId);
    if (nr !== laufend.current) return;
    setSucht(false);
    if (antwort.ok) setStand({ anfrage, ergebnis: antwort.wert });
    else {
      setStand(null);
      setFehler(true);
    }
  }

  function leeren() {
    laufend.current += 1;
    setEingabe("");
    setSucht(false);
    setFehler(false);
    setStand(null);
  }

  return (
    <div className="lernfeld">
      <form role="search" className="lernfeld-zeile" onSubmit={absenden} aria-busy={sucht}>
        <input
          type="search"
          aria-label={feld}
          placeholder={feld}
          aria-describedby={hinweisId}
          value={eingabe}
          onChange={(e) => {
            setEingabe(e.target.value);
          }}
        />
        <Info id={hinweisId} text={hinweis} />
        {(eingabe !== "" || stand !== null || fehler) && (
          <button type="button" className="lernfeld-leeren" onClick={leeren} title={t("lernsuche.leeren")} aria-label={t("lernsuche.leeren")}>
            <Icon name="close" groesse={18} />
          </button>
        )}
        <button type="submit" className="lernfeld-los" disabled={sucht || eingabe.trim() === ""} title={t("lernsuche.suchen")} aria-label={t("lernsuche.suchen")}>
          <Icon name="search" groesse={20} />
        </button>
      </form>
      {fehler && <Fehlermeldung text={t("lernsuche.fehler")} klasse="lernfeld-fehler" />}
      {sucht && props.mitTurny && <span className="leise klein" role="status">{t("lernsuche.turny_sucht")}</span>}
      {stand?.ergebnis.rueckfragen && !sucht && (
        <section className="lernsuche" aria-label={t("lernsuche.rueckfragen_titel")}>
          <Suchrueckfragen
            key={stand.anfrage}
            einleitung={t("lernsuche.rueckfragen")}
            fragen={stand.ergebnis.rueckfragen}
            antworten={(liste) => void suchen(stand.anfrage, liste)}
          />
        </section>
      )}
      {stand && !stand.ergebnis.rueckfragen && <Treffer stand={stand} oeffnen={props.oeffnen} neuesThema={props.neuesThema} inAllemSuchen={props.inAllemSuchen} />}
    </div>
  );
}

/**
 * Ticket 258: Was zur Eingabe passt. Die Sessions und Kartendecks der Person, das Passendste zuoberst mit grünem Rahmen
 * und "Empfohlen" wie die empfohlene Session im Mockup, ohne Grossbuchstaben (Ticket 351). Die Reihenfolge kommt vom
 * Server. Passt nichts, sagt die Liste das und bietet "Neues Thema" an.
 * Darunter steht immer "In allem suchen" (Ticket 267): Das Wort kann in einer Folie stehen, ohne dass eine Session so heisst.
 */
function Treffer(props: {
  stand: { anfrage: string; ergebnis: Ergebnis };
  oeffnen: (treffer: Lerntreffer) => void;
  neuesThema: (() => void) | undefined;
  inAllemSuchen: (anfrage: string) => void;
}) {
  const t = useT();
  const { stand } = props;
  const { treffer } = stand.ergebnis;
  // Ticket 712: Die Suche nach Bedeutung findet immer etwas, auch wenn nichts passt.
  const empfohlen = (i: number) => i === 0 && !stand.ergebnis.nurBedeutung;
  return (
    <section className="lernsuche" aria-label={t("lernsuche.titel")}>
      <span className="lernsuche-titel">{t("lernsuche.titel")}</span>
      {stand.ergebnis.turnyAusgefallen && <span className="leise klein" role="status">{t("lernsuche.turny_ausgefallen")}</span>}
      {treffer.length === 0 && (
        <span className="leise klein" role="status">
          {t(props.neuesThema ? "lernsuche.nichts" : "lernsuche.nichts_thema")}{" "}
          {props.neuesThema && (
            <button type="button" className="link" onClick={props.neuesThema}>
              {t("kopf.neu.thema")}
            </button>
          )}
        </span>
      )}
      {treffer.length > 0 && (
        <ul>
          {treffer.map((x, i) => (
            <li key={`${x.art}-${x.id}`}>
              <button
                type="button"
                className={empfohlen(i) ? "lerntreffer empfohlen" : "lerntreffer"}
                onClick={() => {
                  props.oeffnen(x);
                }}
              >
                {empfohlen(i) && <span className="lerntreffer-marke">{t("lernsuche.empfohlen")}</span>}
                <span className="lerntreffer-zeile">
                  <Icon name={x.art === "deck" ? "style" : SESSION_SYMBOL} groesse={18} className="gruen-symbol" />
                  <span className="lerntreffer-name" title={x.name}>{x.name}</span>
                  {x.thema && <span className="lerntreffer-thema">{x.thema}</span>}
                  <span className="lerntreffer-art">
                    {x.art === "deck"
                      ? x.karten === 1
                        ? t("wiederholen.set_eine")
                        : t("wiederholen.set_karten", { anzahl: String(x.karten) })
                      : t(`lernsuche.session.${x.status}`)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        className="link lernsuche-alles"
        onClick={() => {
          props.inAllemSuchen(stand.anfrage);
        }}
      >
        <Icon name="search" groesse={16} />
        {t("lernsuche.in_allem")}
      </button>
    </section>
  );
}
