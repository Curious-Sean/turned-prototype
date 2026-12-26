import { useEffect, useState } from "react";
import type { Ergebnis, Sicherheit, Zwischenfrage, ZwischenfrageAntwort, ZwischenfrageBewertungEingabe, ZwischenfrageErgebnis } from "../shared/schemas";
import { zwischenfrageAntworten, zwischenfrageBewerten, zwischenfrageLaden } from "./api";
import { Sicherheitsregler, sicherheitAus } from "./Sicherheitsregler";
import { Lesezeichen } from "./Lesezeichen";
import { energiefrageStellen } from "./energiefrage";
import { useEinstellungen } from "./Einstellungen";
import { useT } from "./sprache";
import { Fehlermeldung } from "./Meldefenster";
import { Icon } from "./Icon";

/** Ist Turnys Antwort da, blendet die Karte in so vielen Sekunden aus, wie im Mockup. */
const AUSBLENDEN_SEKUNDEN = 10;

/**
 * Die Zwischenfrage, Ticket 26. `wartet`: Turny schreibt gerade. Ticket 154: Was sie anbietet, hängt nicht davon ab,
 * worauf die Person wartet. Die Karte liegt über dem Gespräch und hält nichts auf: Sie ist ein
 * Angebot und verschwindet, sobald Turnys Antwort da ist, ausser die Person behält sie. Die Energiefrage stellt nicht die
 * Karte, sondern Turny in seinem Fenster im Pomodoro, bis seine Antwort da ist (Ticket 140).
 * Ticket 40: Die Wartezeit ist "Erscheint nach" in den Einstellungen. Ist "Zwischenfrage beim Warten" aus, fragt die
 * Karte den Server nicht und kommt nie.
 */
/**
 * Ticket 222: was die Karte dem Nebenfenster meldet. `da`: Eine Zwischenfrage steht da. `wartet`: Die Person hat sie
 * behalten und noch nicht fertig beantwortet. `versuchId`: der Versuch, den die Karte gerade zeigt, sobald er feststeht.
 */
export interface Zwischenfragestand {
  da: boolean;
  wartet: boolean;
  versuchId: string | null;
}

export function Zwischenfragekarte(props: { sessionId: string; wartet: boolean; melden?: (stand: Zwischenfragestand) => void }) {
  const t = useT();
  const [frage, setFrage] = useState<Zwischenfrage | null>(null);
  const [behalten, setBehalten] = useState(false);
  const [sekunden, setSekunden] = useState(0);
  const [ausblenden, setAusblenden] = useState<number | null>(null);
  /** Ticket 222: der Versuch nach dem Antworten, und ob die Person sich schon bewertet hat. */
  const [versuchId, setVersuchId] = useState<string | null>(null);
  const [bewertet, setBewertet] = useState(false);
  const { zwischenfrage, zwischenfrageSekunden } = useEinstellungen();
  const laeuft = props.wartet && zwischenfrage;

  const melden = props.melden;
  const da = frage !== null;
  const offen = da && behalten && !bewertet;
  useEffect(() => {
    melden?.({ da, wartet: offen, versuchId });
  }, [melden, da, offen, versuchId]);

  // Ab dem Start von Turnys Antwort zählen. Nach der Wartezeit fragt die Karte den Server, was sie anbieten kann.
  useEffect(() => {
    if (!laeuft) return;
    setSekunden(0);
    setAusblenden(null);
    let abgebrochen = false;
    const takt = setInterval(() => {
      setSekunden((s) => s + 1);
    }, 1000);
    const zeitgeber = setTimeout(() => {
      void zwischenfrageLaden(props.sessionId).then((ergebnis) => {
        if (abgebrochen || !ergebnis.ok || !ergebnis.wert) return;
        const neu = ergebnis.wert;
        if (neu.art === "energie") energiefrageStellen(true);
        else setFrage((bisher) => bisher ?? neu);
      });
    }, zwischenfrageSekunden * 1000);
    return () => {
      abgebrochen = true;
      clearInterval(takt);
      clearTimeout(zeitgeber);
      energiefrageStellen(false);
    };
  }, [laeuft, props.sessionId, zwischenfrageSekunden]);

  // Turnys Antwort ist da: ausblenden, ausser die Person behält die Karte.
  useEffect(() => {
    if (laeuft || !frage || behalten) {
      setAusblenden(null);
      return;
    }
    setAusblenden(AUSBLENDEN_SEKUNDEN);
    const takt = setInterval(() => {
      setAusblenden((s) => (s === null ? null : s - 1));
    }, 1000);
    return () => {
      clearInterval(takt);
    };
  }, [laeuft, frage, behalten]);

  useEffect(() => {
    if (ausblenden !== null && ausblenden <= 0) schliessen();
  }, [ausblenden]);

  function schliessen() {
    setFrage(null);
    setBehalten(false);
    setAusblenden(null);
    setVersuchId(null);
    setBewertet(false);
  }

  if (!frage) return null;
  const status = laeuft
    ? t("zwischenfrage.schreibt_noch", { n: String(sekunden) })
    : ausblenden !== null
      ? t("zwischenfrage.schliesst_in", { n: String(ausblenden) })
      : "";
  return (
    <div
      className="zwischenfrage"
      role="dialog"
      aria-label={t("zwischenfrage.titel")}
      style={{ opacity: ausblenden === null ? 1 : Math.min(1, 0.35 + ausblenden / AUSBLENDEN_SEKUNDEN) }}
    >
      <div className="zwischenfrage-inhalt">
        <div className="zwischenfrage-kopf">
          <span className="zwischenfrage-titel">{t("zwischenfrage.titel")}</span>
          <span className="wachsen" />
          <button
            type="button"
            className={behalten ? "zwischenfrage-behalten an" : "zwischenfrage-behalten"}
            aria-pressed={behalten}
            title={t("zwischenfrage.behalten_erklaert")}
            onClick={() => {
              setBehalten((b) => !b);
            }}
          >
            {t("zwischenfrage.behalten")}
          </button>
          <button type="button" className="zwischenfrage-zu" aria-label={t("zwischenfrage.schliessen")} title={t("zwischenfrage.schliessen")} onClick={schliessen}>
            <Icon name="close" groesse={18} />
          </button>
        </div>
        {(frage.art === "karteikarte" || frage.art === "abfrage") && (
          <Seitenzweig
            sessionId={props.sessionId}
            frage={frage}
            tippt={() => {
              setBehalten(true);
            }}
            beantwortet={setVersuchId}
            bewertet={() => {
              setBewertet(true);
            }}
          />
        )}
        {status && <span className="zwischenfrage-status">{status}</span>}
      </div>
      {ausblenden !== null && (
        <div className="zwischenfrage-balken">
          <div style={{ width: `${String(((ausblenden - 1) / AUSBLENDEN_SEKUNDEN) * 100)}%` }} />
        </div>
      )}
    </div>
  );
}

/**
 * Fällige Karteikarte oder Abfrage (Ticket 86, im Mockup "Wiederholung:"): Die Person antwortet kurz und sagt, wie sicher sie
 * ist. Ticket 156: Danach bewertet sie sich selbst, ohne Modell. Bei der Abfrage hakt sie die Bewertungspunkte ab, die
 * ihre Antwort traf, bei der Karteikarte sieht sie die Rückseite und wählt wie beim Wiederholen. Das Ergebnis setzt den
 * Stand; ein zweiter Versuch in der Karte entfällt.
 */
function Seitenzweig(props: {
  sessionId: string;
  frage: Extract<Zwischenfrage, { art: "karteikarte" | "abfrage" }>;
  tippt: () => void;
  /** Ticket 222: Die Antwort ist gespeichert, unter diesem Versuch. */
  beantwortet: (versuchId: string) => void;
  /** Ticket 222: Die Person hat sich bewertet, die Zwischenfrage ist fertig. */
  bewertet: () => void;
}) {
  const t = useT();
  const [text, setText] = useState("");
  const [stufe, setStufe] = useState<number | null>(null);
  const [antwort, setAntwort] = useState<ZwischenfrageAntwort | null>(null);
  const [abgehakt, setAbgehakt] = useState<number[]>([]);
  const [ergebnis, setErgebnis] = useState<ZwischenfrageErgebnis | null>(null);
  const [sendet, setSendet] = useState(false);
  const [fehler, setFehler] = useState(false);

  async function senden(sicherheit: Sicherheit | null) {
    if (sendet) return;
    // "Weiss nicht" sendet sofort, wie im Gespräch und beim Wiederholen; ohne eigenen Text steht "Weiss nicht" als Antwort.
    const inhalt = text.trim() === "" ? t("schritt.weiss_nicht") : text.trim();
    setSendet(true);
    setFehler(false);
    const zurueck = await zwischenfrageAntworten(
      props.sessionId,
      props.frage.art === "abfrage"
        ? { versuchId: props.frage.versuchId, text: inhalt, sicherheit }
        : { karteId: props.frage.karteId, text: inhalt, sicherheit },
    );
    setSendet(false);
    if (!zurueck.ok) {
      setFehler(true);
      return;
    }
    setAntwort(zurueck.wert);
    props.beantwortet(zurueck.wert.versuchId);
  }

  async function bewerten(eingabe: ZwischenfrageBewertungEingabe) {
    if (sendet) return;
    setSendet(true);
    setFehler(false);
    const zurueck = await zwischenfrageBewerten(props.sessionId, eingabe);
    setSendet(false);
    if (!zurueck.ok) {
      setFehler(true);
      return;
    }
    setErgebnis(zurueck.wert);
    props.bewertet();
  }

  return (
    <>
      <span className="zwischenfrage-klein">
        {t(props.frage.art === "abfrage" ? "zwischenfrage.abfrage" : "zwischenfrage.karteikarte")}
        {props.frage.art === "abfrage" && <Lesezeichen versuchId={props.frage.versuchId} gesetzt={props.frage.lesezeichen} />}
      </span>
      <span className="zwischenfrage-frage">{props.frage.frage}</span>
      {antwort === null ? (
        <form
          className="zwischenfrage-antwort"
          onSubmit={(e) => {
            e.preventDefault();
            if (stufe !== null && text.trim() !== "") void senden(sicherheitAus(stufe));
          }}
        >
          <div className="zwischenfrage-zeile">
            <input
              value={text}
              placeholder={t("zwischenfrage.kurze_antwort")}
              aria-label={t("zwischenfrage.kurze_antwort")}
              onChange={(e) => {
                setText(e.target.value);
                props.tippt();
              }}
            />
            <button type="submit" disabled={sendet || stufe === null || text.trim() === ""}>
              {t("zwischenfrage.senden")}
            </button>
          </div>
          <Sicherheitsregler
            beschriftet
            stufe={stufe}
            waehlen={(s) => {
              setStufe(s);
              props.tippt();
            }}
            weissNicht={() => void senden(null)}
          />
        </form>
      ) : ergebnis === null ? (
        props.frage.art === "abfrage" ? (
          <div className="zwischenfrage-bewertung">
            <span className="klein leise">{t("zwischenfrage.punkte_abhaken")}</span>
            {antwort.punkte.map((p, i) => (
              <label key={p} className="zwischenfrage-punkt">
                <input
                  type="checkbox"
                  checked={abgehakt.includes(i + 1)}
                  onChange={() => {
                    setAbgehakt((a) => (a.includes(i + 1) ? a.filter((n) => n !== i + 1) : [...a, i + 1]));
                  }}
                />
                {p}
              </label>
            ))}
            <button type="button" disabled={sendet} onClick={() => void bewerten({ versuchId: antwort.versuchId, abgehakt })}>
              {t("zwischenfrage.bewerten")}
            </button>
          </div>
        ) : (
          <div className="zwischenfrage-bewertung">
            <span className="klein leise">{t("karten.antwort")}</span>
            <span className="zwischenfrage-rueckseite">{antwort.punkte.join(" ")}</span>
            <div className="zwischenfrage-zeile" role="group" aria-label={t("wiederholen.selbst")}>
              {(["richtig", "teilweise", "falsch"] as const).map((e) => (
                <button key={e} type="button" disabled={sendet} onClick={() => void bewerten({ versuchId: antwort.versuchId, ergebnis: e })}>
                  {t(`wiederholen.ergebnis.${e}`)}
                </button>
              ))}
            </div>
          </div>
        )
      ) : (
        <div className="zwischenfrage-ergebnis">
          <span className={`stand ${ERGEBNIS_FARBE[ergebnis.ergebnis]}`}>{t(`zwischenfrage.ergebnis.${ergebnis.ergebnis}`)}</span>
          {t("zwischenfrage.seitenzweig")}
          {ergebnis.wackelig && <span className="klein">{t("wiederholen.wackelig")}</span>}
        </div>
      )}
      {fehler && <Fehlermeldung text={t("zwischenfrage.fehler")} />}
    </>
  );
}

const ERGEBNIS_FARBE: Record<Ergebnis, string> = { richtig: "stand-unaided", teilweise: "stand-hinted", falsch: "stand-wrong" };
