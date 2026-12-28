import { useState, type SyntheticEvent } from "react";
import {
  reibungspunktSchema,
  type Abschluss,
  type NacherzaehlungEingabe,
  type NacherzaehlungSchritt,
  type Reibungspunkt,
} from "../shared/schemas";
import { nacherzaehlungSenden, reibungSenden, skizzeBildAdresse } from "./api";
import { anhaengen, Mikrofon } from "./Mikrofon";
import { Skizzeneditor } from "./Skizzeneditor";
import { useT } from "./sprache";
import { Fehlermeldung } from "./Meldefenster";
import { Icon } from "./Icon";

// Ticket 27: Nacherzählung, Reibungsfrage und Abschlusskarte im Antwortfeld neben dem Gespräch, wie im Mockup
// (04-oberflaeche.md, "Unterbrechen und Abschliessen"; 03-lernablauf.md, "Ablauf einer Session" Punkte 7 und 8).

/**
 * Das Antwortfeld nach dem Abschliessen. `schritte`: die Namen der Schritte des Plans für die Frage der Nacherzählung.
 * `weiter`: lädt das Gespräch neu, danach steht die nächste Phase da.
 */
export function Abschlusszug(props: {
  sessionId: string;
  abschluss: Abschluss;
  schritte: string[];
  weiter: () => Promise<void>;
  zurUebersicht?: (() => void) | undefined;
  /** Ticket 264: Das gewählte Modell liest keine Bilder. */
  ohneBilder: boolean;
}) {
  const t = useT();
  const a = props.abschluss;
  const [nachholen] = useState(a.phase === "fertig" && a.nacherzaehlungOffen);
  if (a.phase === "nacherzaehlung") return <Nacherzaehlung sessionId={props.sessionId} schritte={props.schritte} weiter={props.weiter} ohneBilder={props.ohneBilder} />;
  // Entscheid vom 14.12.2026: Eine übersprungene Nacherzählung bietet Turny beim nächsten Mal zuerst an. Öffnet die
  // Person die Session wieder, steht sie gleich da. Direkt nach der Reibungsfrage zeigt das Feld den Abschluss.
  if (nachholen && a.nacherzaehlungOffen) {
    return <Nacherzaehlung sessionId={props.sessionId} schritte={props.schritte} weiter={props.weiter} nachholen ohneBilder={props.ohneBilder} />;
  }
  if (a.phase === "reibung") return <Reibungsfrage sessionId={props.sessionId} weiter={props.weiter} />;
  return (
    <div className="abschluss-fertig" role="status">
      <span className="abschluss-marke">{t("abschluss.fertig_marke")}</span>
      <span className="abschluss-titel">{t("abschluss.fertig_titel")}</span>
      {a.ausgelassen.length > 0 && (
        <span className="klein">{t("abschluss.fertig_ausgelassen", { schritte: a.ausgelassen.join(", ") })}</span>
      )}
      <span className="klein">{t("abschluss.fertig_weitermachen")}</span>
      {props.zurUebersicht && (
        <div className="zug-knoepfe">
          <button type="button" className="haupt" onClick={props.zurUebersicht}>
            {t("abschluss.zur_uebersicht")}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Die Frage zur Nacherzählung aus den Namen der Lernzielgruppen, ohne Modell. Derselbe Satz wie `abruf.frage`, während
 * Turny den Plan baut (entschieden am 28.12.2026 vom Gründer, Ticket 628).
 */
export function nacherzaehlfrage(t: ReturnType<typeof useT>, schritte: string[]): string {
  const namen = schritte.map((s) => `„${s}“`);
  const letzter = namen.pop() ?? "";
  return t("abschluss.nacherzaehlung_frage", {
    schritte: namen.length === 0 ? letzter : t("abschluss.nacherzaehlung_und", { vorne: namen.join(", "), letzter }),
  });
}

/**
 * Die Nacherzählung als Text, Skizze oder beides, wie im Mockup. `nachholen`: Die Person holt eine übersprungene
 * Nacherzählung nach, Überspringen gibt es dann nicht mehr. Ticket 33: Beim Wiederholen (`frage` gesetzt) steht die Frage
 * aus dem Mockup da, ohne Marke und ohne Überspringen. `weiter` bekommt den Abschluss mit Turnys Rückmeldung.
 */
export function Nacherzaehlung(props: {
  sessionId: string;
  schritte: string[];
  weiter: (abschluss: Abschluss) => Promise<void> | void;
  nachholen?: boolean;
  frage?: string;
  /** Ticket 264: Das gewählte Modell liest keine Bilder. Der Knopf "Skizze" ist dann aus, der Grund steht darunter. */
  ohneBilder?: boolean;
}) {
  const t = useT();
  const [text, setText] = useState("");
  const [skizzeId, setSkizzeId] = useState<string | null>(null);
  const [zeichnet, setZeichnet] = useState(false);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(false);
  /** Beim Wiederholen sagt erst der Server, dass das Modell keine Bilder liest. */
  const [abgelehnt, setAbgelehnt] = useState(false);
  const ohneBilder = props.ohneBilder === true || abgelehnt;

  async function schicken(eingabe: NacherzaehlungEingabe) {
    setLaeuft(true);
    setFehler(false);
    const ergebnis = await nacherzaehlungSenden(props.sessionId, eingabe);
    if (ergebnis.ok) await props.weiter(ergebnis.wert);
    else if (ergebnis.code === "modell_ohne_bilder") {
      setAbgelehnt(true);
      setSkizzeId(null);
    } else setFehler(true);
    setLaeuft(false);
  }

  function absenden(e: SyntheticEvent) {
    e.preventDefault();
    if ((text.trim() !== "" || skizzeId) && !laeuft) {
      void schicken({
        ...(text.trim() ? { text: text.trim() } : {}),
        ...(skizzeId ? { skizzeId } : {}),
      });
    }
  }

  return (
    <>
      <form className="zug-form abschluss" onSubmit={absenden}>
        {props.frage === undefined && (
          <span className="abschluss-marke">
            {t(
              props.nachholen ? "abschluss.nachholen" : "abschluss.schlussabruf",
            )}
          </span>
        )}
        {!props.nachholen && props.frage === undefined && (
          <span className="klein leise">
            {t("abschluss.schlussabruf_hinweis")}
          </span>
        )}
        <p className="zug-frage">
          {props.frage ??
            nacherzaehlfrage(t, props.schritte)}
        </p>
        <textarea
          aria-label={t("abschluss.nacherzaehlung")}
          rows={6}
          value={text}
          disabled={laeuft}
          onChange={(e) => {
            setText(e.target.value);
          }}
        />
        {laeuft ? (
          <p className="leise">{t("abschluss.bewertet")}</p>
        ) : (
          <div className="zug-knoepfe">
            <button
              type="button"
              className="neben klein-knopf"
              title={t("abschluss.skizze_hilfe")}
              disabled={ohneBilder}
              onClick={() => {
                setZeichnet(true);
              }}
            >
              <Icon name="draw" groesse={17} />
              {t("abschluss.skizze")}
            </button>
            {skizzeId && (
              <span className="klein">{t("abschluss.skizze_dabei")}</span>
            )}
            <Mikrofon
              beiText={(gesprochen) => {
                setText((bisher) => anhaengen(bisher, gesprochen));
              }}
            />
            <span className="wachsen" />
            {!props.nachholen && props.frage === undefined && (
              <button
                type="button"
                className="zug-rund"
                title={t("abschluss.ueberspringen")}
                aria-label={t("abschluss.ueberspringen")}
                onClick={() => void schicken({ ueberspringen: true })}
              >
                <Icon name="skip_next" groesse={20} />
              </button>
            )}
            <button
              className="haupt"
              type="submit"
              disabled={text.trim() === "" && !skizzeId}
            >
              {t("abschluss.senden")}
            </button>
          </div>
        )}
        {ohneBilder && !laeuft && <span className="klein leise">{t("bild.ohne_modell")}</span>}
        {fehler && (
          <Fehlermeldung text={t("fehler.allgemein")} />
        )}
      </form>
      {zeichnet && (
        <Skizzeneditor
          vorlage={null}
          gesendet={(id) => {
            setSkizzeId(id);
            setZeichnet(false);
          }}
          abbrechen={() => {
            setZeichnet(false);
          }}
        />
      )}
    </>
  );
}

function Reibungsfrage(props: { sessionId: string; weiter: () => Promise<void> }) {
  const t = useT();
  const [punkte, setPunkte] = useState<Reibungspunkt[]>([]);
  const [text, setText] = useState("");
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(false);

  async function schicken(eingabe: { punkte: Reibungspunkt[]; text: string } | { ueberspringen: true }) {
    setLaeuft(true);
    setFehler(false);
    const ergebnis = await reibungSenden(props.sessionId, eingabe);
    if (ergebnis.ok) await props.weiter();
    else setFehler(true);
    setLaeuft(false);
  }

  function absenden(e: SyntheticEvent) {
    e.preventDefault();
    if (!laeuft) void schicken({ punkte, text: text.trim() });
  }

  return (
    <form className="zug-form abschluss" onSubmit={absenden}>
      <p className="zug-frage">{t("abschluss.reibung_frage")}</p>
      <div className="zug-hinweise" role="group" aria-label={t("abschluss.reibung_frage")}>
        {reibungspunktSchema.options.map((p) => (
          <button
            key={p}
            type="button"
            className={`neben klein-knopf${punkte.includes(p) ? " an" : ""}`}
            aria-pressed={punkte.includes(p)}
            onClick={() => {
              setPunkte(punkte.includes(p) ? punkte.filter((x) => x !== p) : [...punkte, p]);
            }}
          >
            {t(`abschluss.reibung.${p}`)}
          </button>
        ))}
      </div>
      <textarea
        aria-label={t("abschluss.reibung_text")}
        placeholder={t("abschluss.reibung_text")}
        rows={3}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
        }}
      />
      <div className="zug-knoepfe">
        <span className="wachsen" />
        <button
          type="button"
          className="zug-rund"
          title={t("abschluss.reibung_ueberspringen")}
          aria-label={t("abschluss.reibung_ueberspringen")}
          disabled={laeuft}
          onClick={() => void schicken({ ueberspringen: true })}
        >
          <Icon name="skip_next" groesse={20} />
        </button>
        <button className="haupt" type="submit" disabled={laeuft}>
          {t("abschluss.senden")}
        </button>
      </div>
      {fehler && (
        <Fehlermeldung text={t("fehler.allgemein")} />
      )}
    </form>
  );
}

/**
 * Die Nacherzählung der Person im Gespräch, mit Text und Skizze. Übersprungen steht dort die Zeile aus dem Mockup.
 * Davor nichts.
 */
export function Nacherzaehlungszeile(props: { abschluss: Abschluss }) {
  const t = useT();
  const a = props.abschluss;
  if (a.nacherzaehlung) {
    return (
      <div className="schritt-du">
        <div className="schritt-du-kopf">
          <span className="wer">{t("schritt.du")}</span>
        </div>
        {a.nacherzaehlung.skizzeId && (
          <span className="skizze-bild">
            <img
              src={skizzeBildAdresse(a.nacherzaehlung.skizzeId)}
              alt={t("abschluss.skizze_text")}
            />
          </span>
        )}
        <p>{a.nacherzaehlung.text ?? t("abschluss.skizze_text")}</p>
      </div>
    );
  }
  if (a.phase !== "nacherzaehlung" && a.rueckmeldung === null) {
    return (
      <p className="schritt-zeile">
        {t("abschluss.nacherzaehlung_uebersprungen")}
      </p>
    );
  }
  return null;
}

/**
 * Turnys Rückmeldung zur Nacherzählung im Gespräch: pro Schritt, was kam und was fehlte. `offen`: Schritte, die in der
 * Session ausgelassen waren. Beim Wiederholen tragen sie die Marke "offen" (Ticket 33).
 */
export function Rueckmeldungskarte(props: { rueckmeldung: NacherzaehlungSchritt[]; offen?: number[] }) {
  const t = useT();
  return (
    <section className="ergebnis abschluss-rueckmeldung" aria-label={t("abschluss.rueckmeldung")}>
      <span className="abschluss-marke">{t("abschluss.rueckmeldung")}</span>
      {props.rueckmeldung.map((s) => (
        <div key={s.nr} className="klein">
          <strong>{`${String(s.nr)}. ${s.name}`}</strong>
          {props.offen?.includes(s.nr) && <span className="stand stand-open">{t("wiederholen.session.offen")}</span>}
          <div>
            {t("abschluss.kam")} {s.kam}
          </div>
          <div>
            {t("abschluss.fehlte")} {s.fehlte}
          </div>
        </div>
      ))}
    </section>
  );
}
