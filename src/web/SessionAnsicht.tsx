import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Abschluss, Session } from "../shared/schemas";
import type { Schluessel } from "../shared/woerterbuch";
import {
  kontextAendern,
  planErstellen,
  planmodusSchalten,
  sessionLaden,
  sessionUnterbrechen,
  sessionVerlassen,
  sessionZuordnen,
} from "./api";
import { planZeichnen } from "./plandiagramm";
import { Kontextschalter } from "./Kontextschalter";
import { Schrittgespraech } from "./Schrittgespraech";
import { SessionAnpassen } from "./SessionAnpassen";
import { SessionLoeschen } from "./SessionLoeschen";
import { useSprache, useT } from "./sprache";
import { Fehlermeldung } from "./Meldefenster";
import { Icon } from "./Icon";

type Zustand =
  | { art: "laedt" }
  | { art: "plant"; session: Session }
  | { art: "da"; session: Session }
  | { art: "fehler"; session: Session | null; text: Schluessel };

/**
 * Eine laufende Session. Oben der Name und der Plan als Diagramm, wie im Mockup oben im Gespräch, mit dem Knopf "Plan"
 * zum Ein- und Ausklappen. Hat die Session noch keinen Plan, bittet die Ansicht Turny darum. Darunter das Gespräch im
 * laufenden Schritt (Ticket 13). Der Knopf "Anpassen" öffnet "Session anpassen" (Ticket 18).
 * Eine Session ohne Thema zeigt unter dem Namen die Auswahl "Thema" wie in "Neue Session", mit "Keine" gewählt. Wählt
 * die Person ein Thema, liegt die Session samt Material danach dort, und die Auswahl verschwindet (Ticket 68).
 * Ticket 27: "Unterbrechen" und "Abschliessen" oben rechts wie im Mockup. Unterbrochen steht ein Hinweis mit "Fortsetzen"
 * über dem Gespräch. "Abschliessen" fragt einmal nach, danach führt das Gespräch durch Nacherzählung und Reibungsfrage.
 * Verlässt die Person die Session dabei, ist sie unterbrochen (Entscheid vom 14.12.2026), ebenso beim Schliessen der Seite.
 * Ticket 83: "Plan ändern" schaltet den Planmodus und klappt den Plan auf. Über dem Gespräch steht dann ein Hinweis mit
 * "Weiter lernen". Nach jeder Antwort von Turny im Planmodus lädt die Ansicht den Plan neu.
 */
export function SessionAnsicht(props: {
  id: string;
  themen: { id: string; name: string }[];
  melden: (text: string, stoerung?: boolean) => void;
  /** Sekunden pro Lernzielfrage bei eingeschaltetem Countdown, sonst null (Ticket 37). */
  countdown: number | null;
  /** Ticket 27: true, solange die Session unterbrochen oder fertig ist. Dann steht der Pomodoro still. */
  ruht?: (ruht: boolean) => void;
  /**
   * Ticket 227: Die Person bricht ab, mit "Unterbrechen" oder "Abschliessen". Die Stille-Pause und ein Fehler der App
   * melden nichts, sie kosten Turny sein Strickstück nicht.
   */
  abgebrochen?: () => void;
  zurUebersicht?: () => void;
  /** Ticket 110: öffnet die Einstellungen, wenn Turny nach einer Abweichung auf Countdown und XP verweist. */
  einstellungenOeffnen?: () => void;
  /** Ticket 104: Das Gespräch springt zu dieser Nachricht, etwa über die Herkunft einer Notiz. */
  nachrichtId?: string;
  /** Ticket 152: Der Reiter "Mitschrift" steht offen, etwa nach "Öffnen" unter Inhalte, Mitschriften. */
  mitschriftZeigen?: boolean;
  /** Ticket 198: Die Person hat die Session gelöscht, `name` ist ihr Name. */
  geloescht?: (name: string) => void;
  /** Ticket 172: Der Pomodoro steht in der Pause. Dann fragt Turny bei Stille nicht nach, und nichts pausiert. */
  pomodoroPause?: boolean;
}) {
  const t = useT();
  const [zustand, setZustand] = useState<Zustand>({ art: "laedt" });
  /** Ticket 195: Der Plan startet eingeklappt, auch direkt nach dem Erstellen, damit Turnys erste Frage im Blick steht. */
  const [planOffen, setPlanOffen] = useState(false);
  const [anpassen, setAnpassen] = useState(false);
  const [abschliessenFragen, setAbschliessenFragen] = useState(false);
  const [abschliessen, setAbschliessen] = useState(0);
  /** Ticket 27: wo der Abschluss steht, wie das Gespräch ihn meldet. null vor dem Abschliessen. */
  const [abschluss, setAbschluss] = useState<Abschluss | null>(null);
  const status = zustand.art === "da" ? zustand.session.status : null;
  const imAbschluss =
    (abschluss?.phase === "nacherzaehlung" || abschluss?.phase === "reibung") &&
    status === "laeuft";
  const ruht = props.ruht;
  const abschlussMelden = useCallback((a: Abschluss | null) => {
    setAbschluss(a);
    // Nach der Reibungsfrage ist die Session abgeschlossen.
    if (a?.phase === "fertig")
      setZustand((alt) =>
        alt.art === "da"
          ? { ...alt, session: { ...alt.session, status: "abgeschlossen" } }
          : alt,
      );
  }, []);

  useEffect(() => {
    ruht?.(
      status === "unterbrochen" ||
        status === "abgeschlossen" ||
        abschluss?.phase === "fertig",
    );
  }, [ruht, status, abschluss?.phase]);

  // Entscheid vom 14.12.2026: Verlässt die Person die Session während Nacherzählung oder Reibungsfrage, ist sie
  // unterbrochen und ohne Nacherzählung. Das gilt für den Wechsel in eine andere Ansicht und für das Schliessen der Seite.
  const verlassen = useRef(false);
  verlassen.current = imAbschluss;
  useEffect(() => {
    const id = props.id;
    const beimSchliessen = () => {
      if (verlassen.current) sessionVerlassen(id);
    };
    window.addEventListener("pagehide", beimSchliessen);
    return () => {
      window.removeEventListener("pagehide", beimSchliessen);
      beimSchliessen();
    };
  }, [props.id]);

  /** Setzt den Status der Session, wie der Server ihn jetzt hat. */
  function statusSetzen(status: Session["status"]) {
    setZustand((alt) =>
      alt.art === "da" ? { ...alt, session: { ...alt.session, status } } : alt,
    );
  }

  /** `vonPerson`: Die Person hat "Unterbrechen" gedrückt, nicht die Stille-Pause (Ticket 227). */
  async function unterbrechen(weiter: boolean, vonPerson = false) {
    const ergebnis = await sessionUnterbrechen(props.id, weiter);
    if (ergebnis.ok) {
      statusSetzen(weiter ? "laeuft" : "unterbrochen");
      if (vonPerson) props.abgebrochen?.();
    } else props.melden(t("fehler.allgemein"), true);
  }

  const planen = useCallback(async (session: Session) => {
    setZustand({ art: "plant", session });
    const ergebnis = await planErstellen(session.id);
    if (ergebnis.ok) setZustand({ art: "da", session: ergebnis.wert });
    else {
      const text =
        ergebnis.status === 429
          ? "session.plan_kostenlimit"
          : "session.plan_fehler";
      setZustand({ art: "fehler", session, text });
    }
  }, []);

  useEffect(() => {
    void sessionLaden(props.id).then((ergebnis) => {
      if (!ergebnis.ok)
        setZustand({ art: "fehler", session: null, text: "session.fehlt" });
      else if (ergebnis.wert.plan === null) void planen(ergebnis.wert);
      else setZustand({ art: "da", session: ergebnis.wert });
    });
  }, [props.id, planen]);

  async function planmodus(an: boolean) {
    const ergebnis = await planmodusSchalten(props.id, an);
    if (!ergebnis.ok) {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    if (an) setPlanOffen(true);
    setZustand({ art: "da", session: ergebnis.wert });
  }

  /** Ticket 180: schaltet Plan und Lernziele der Session zusammen an oder aus. Aus: Die Person lernt frei. */
  async function planUmschalten(an: boolean) {
    if (zustand.art !== "da") return;
    const ergebnis = await kontextAendern(zustand.session.id, { art: "plan", zustand: an ? "an" : "aus" });
    if (!ergebnis.ok) {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    setZustand({ art: "da", session: { ...zustand.session, planAn: ergebnis.wert.planAn } });
  }

  const planNeuLaden = useCallback(async () => {
    const ergebnis = await sessionLaden(props.id);
    if (ergebnis.ok)
      setZustand((alt) =>
        alt.art === "da" ? { art: "da", session: ergebnis.wert } : alt,
      );
  }, [props.id]);

  async function zuordnen(session: Session, themaId: string) {
    const ergebnis = await sessionZuordnen(session.id, themaId);
    if (!ergebnis.ok) {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    const neu = ergebnis.wert;
    setZustand((alt) =>
      alt.art === "laedt" || alt.session?.id !== neu.id
        ? alt
        : {
            ...alt,
            session: {
              ...alt.session,
              themaId: neu.themaId,
              dokumentIds: neu.dokumentIds,
            },
          },
    );
    props.melden(
      t("session.zugeordnet", {
        name: props.themen.find((th) => th.id === themaId)?.name ?? "",
      }),
    );
  }

  if (zustand.art === "laedt") return <main className="seite" />;
  const session = zustand.session;
  return (
    <main className="seite">
      <div className="seiten-kopf">
        <div className="seiten-titel">{session && <h1>{session.name}</h1>}</div>
        {zustand.art === "da" && (
          <button
            type="button"
            className={planOffen ? "neben an" : "neben"}
            aria-expanded={planOffen}
            onClick={() => {
              setPlanOffen(!planOffen);
            }}
          >
            <Icon name="account_tree" groesse={16} />
            {t("session.plan")}
            <Icon name={planOffen ? "expand_less" : "expand_more"} groesse={17} />
          </button>
        )}
        {zustand.art === "da" &&
          zustand.session.status === "laeuft" &&
          abschluss === null &&
          abschliessen === 0 && (
            <button
              type="button"
              className={zustand.session.planmodus ? "neben an" : "neben"}
              title={t("planmodus.knopf_hilfe")}
              aria-pressed={zustand.session.planmodus}
              onClick={() => void planmodus(!zustand.session.planmodus)}
            >
              <Icon name="alt_route" groesse={16} />
              {t("planmodus.knopf")}
            </button>
          )}
        {zustand.art === "da" && (
          <button
            type="button"
            className="icon-knopf"
            title={t("anpassen.knopf_hilfe")}
            aria-label={t("anpassen.knopf")}
            onClick={() => {
              setAnpassen(true);
            }}
          >
            <Icon name="instant_mix" groesse={19} />
          </button>
        )}
        {zustand.art === "da" && props.geloescht && (
          <SessionLoeschen
            id={props.id}
            geloescht={() => {
              props.geloescht?.(zustand.session.name);
            }}
          />
        )}
        {zustand.art === "da" && zustand.session.status === "laeuft" && (
          <button
            type="button"
            className="icon-knopf"
            title={t("abschluss.unterbrechen_hilfe")}
            aria-label={t("abschluss.unterbrechen")}
            onClick={() => void unterbrechen(false, true)}
          >
            <Icon name="pause" groesse={20} />
          </button>
        )}
        {zustand.art === "da" &&
          zustand.session.status !== "abgeschlossen" &&
          abschluss === null &&
          abschliessen === 0 && (
            <span className="abschliessen-ort">
              <button
                type="button"
                className="icon-knopf abschliessen-knopf"
                title={t("abschluss.abschliessen_hilfe")}
                aria-label={t("abschluss.abschliessen")}
                aria-expanded={abschliessenFragen}
                onClick={() => {
                  setAbschliessenFragen(!abschliessenFragen);
                }}
              >
                <Icon name="task_alt" groesse={20} />
              </button>
              {abschliessenFragen && (
                <div
                  className="abschliessen-frage"
                  role="dialog"
                  aria-label={t("abschluss.frage")}
                >
                  <strong className="klein">{t("abschluss.frage")}</strong>
                  <span className="klein">{t("abschluss.frage_text")}</span>
                  <div className="zug-knoepfe">
                    <span className="wachsen" />
                    <button
                      type="button"
                      className="neben"
                      onClick={() => {
                        setAbschliessenFragen(false);
                      }}
                    >
                      {t("abschluss.zurueck")}
                    </button>
                    <button
                      type="button"
                      className="abschliessen-knopf"
                      onClick={() => {
                        setAbschliessenFragen(false);
                        setAbschliessen((n) => n + 1);
                        props.abgebrochen?.();
                      }}
                    >
                      {t("abschluss.abschliessen")}
                    </button>
                  </div>
                </div>
              )}
            </span>
          )}
      </div>
      {zustand.art === "da" && zustand.session.status === "unterbrochen" && (
        <div className="hinweis pausiert" role="status">
          <span className="wachsen">
            <strong>{t("abschluss.pausiert")}</strong> ·{" "}
            {t("abschluss.pausiert_text")}
          </span>
          <button
            type="button"
            className="haupt"
            onClick={() => void unterbrechen(true)}
          >
            {t("abschluss.fortsetzen")}
          </button>
        </div>
      )}
      {zustand.art === "da" &&
        zustand.session.planmodus &&
        zustand.session.status === "laeuft" && (
          <div className="hinweis planmodus" role="status">
            <span className="wachsen">
              <strong>{t("planmodus.titel")}</strong> · {t("planmodus.text")}
            </span>
            <button
              type="button"
              className="haupt"
              onClick={() => void planmodus(false)}
            >
              {t("planmodus.weiter")}
            </button>
          </div>
        )}
      {session?.themaId === null && (
        <label className="feld session-thema">
          <span className="feldname">{t("session.thema")}</span>
          <select
            value=""
            onChange={(e) => {
              if (e.target.value !== "") void zuordnen(session, e.target.value);
            }}
          >
            <option value="">{t("neue_session.thema_keine")}</option>
            {props.themen.map((th) => (
              <option key={th.id} value={th.id}>
                {th.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {zustand.art === "plant" && <p className="leise">{t("session.plant")}</p>}
      {zustand.art === "fehler" && (
        <Fehlermeldung
          als="div"
          text={t(zustand.text)}
          meldbar={zustand.text === "session.plan_fehler"}
        >
          {" "}
          {session && (
            <button
              type="button"
              className="neben"
              onClick={() => void planen(session)}
            >
              {t("session.nochmal")}
            </button>
          )}
        </Fehlermeldung>
      )}
      {zustand.art === "da" && planOffen && zustand.session.plan && (
        <>
          <div className="plan-schalter">
            <Kontextschalter
              an={zustand.session.planAn}
              name={t("session.diese_session")}
              setzen={(an) => void planUmschalten(an)}
              grund={t("session.diese_session_warnung_grund")}
            />
            <span title={t("session.diese_session_hilfe")}>{t("session.diese_session")}</span>
          </div>
          <Plandiagramm session={zustand.session} />
        </>
      )}
      {zustand.art === "da" && (
        <Schrittgespraech
          sessionId={zustand.session.id}
          countdown={props.countdown}
          schritt={
            zustand.session.plan?.find((p) => p.status === "laeuft")?.name ??
            null
          }
          abschliessen={abschliessen}
          schritte={(zustand.session.plan ?? []).map((p) => p.name)}
          abschlussMelden={abschlussMelden}
          planmodus={zustand.session.planmodus}
          ruht={zustand.session.status !== "laeuft" || abschluss?.phase === "fertig"}
          pomodoroPause={props.pomodoroPause ?? false}
          stillePause={() => void unterbrechen(false)}
          frei={!zustand.session.planAn}
          planGeaendert={planNeuLaden}
          planAnpassen={() => void planmodus(true)}
          {...(props.einstellungenOeffnen ? { einstellungenOeffnen: props.einstellungenOeffnen } : {})}
          planmodusGeoeffnet={async () => {
            setPlanOffen(true);
            await planNeuLaden();
          }}
          {...(props.nachrichtId ? { nachrichtId: props.nachrichtId } : {})}
          {...(props.mitschriftZeigen ? { mitschriftZeigen: true } : {})}
          {...(props.zurUebersicht
            ? { zurUebersicht: props.zurUebersicht }
            : {})}
        />
      )}
      {zustand.art === "da" && anpassen && (
        <SessionAnpassen
          session={zustand.session}
          melden={props.melden}
          fertig={(neu) => {
            setAnpassen(false);
            if (neu) setZustand({ art: "da", session: neu });
          }}
        />
      )}
    </main>
  );
}

/** Der Plan als Diagramm mit Legende. Zeichnet Pele ihn nicht, steht der Mermaid-Text da (04-oberflaeche.md). */
function Plandiagramm({ session }: { session: Session }) {
  const t = useT();
  const { sprache } = useSprache();
  const zeichnung = useMemo(
    () => planZeichnen(session.plan ?? [], sprache),
    [session.plan, sprache],
  );
  return (
    <section className="flaeche plan">
      {zeichnung.art === "svg" ? (
        // Pele schreibt jeden Text des Plans maskiert ins SVG, das Diagramm enthält also kein HTML der Person.
        <div
          className="plan-diagramm"
          role="img"
          aria-label={t("session.diagramm")}
          dangerouslySetInnerHTML={{ __html: zeichnung.svg }}
        />
      ) : (
        <>
          <p className="leise">{t("session.quelltext")}</p>
          <pre className="plan-quelltext">{zeichnung.quelltext}</pre>
        </>
      )}
      <div className="plan-legende klein leise">
        <span>
          <span className="legende-kasten grundlage" />{" "}
          {t("session.legende_grundlage")}
        </span>
        <span>
          <span className="legende-kasten ausgelassen" />{" "}
          {t("session.legende_ausgelassen")}
        </span>
      </div>
    </section>
  );
}
