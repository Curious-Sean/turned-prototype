import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FUER_THEMA_ALLE, LEISTENNAME_MAX, sessionSchema, sitzt, type Abschluss, type Lernziel, type Lernzielplan, type Materialtreue, type PlanSchritt, type Session, type SessionPfeile, type Themenplan } from "../shared/schemas";
import type { Schluessel } from "../shared/woerterbuch";
import {
  abrufLaden,
  abrufVormerken,
  kontextAendern,
  lernzielAendern,
  lernzieleLaden,
  lernzielLoeschen,
  lernzielplanLaden,
  lernzielplanSpeichern,
  sessionPfeileLaden,
  sessionPfeileSpeichern,
  pfadSetzen,
  planErstellen,
  planmodusSchalten,
  sessionAnpassen,
  sessionLaden,
  sessionUmbenennen,
  sessionUnterbrechen,
  sessionVerlassen,
  sessionZuordnen,
} from "./api";
import { planZeichnen } from "./plandiagramm";
import { planStand, pfeilUmschalten } from "./lernzielplan";
import { Netz } from "./Netz";
import { sessionNetz } from "./sessionnetz";
import { Planpfad } from "./Planpfad";
import { Kontextschalter } from "./Kontextschalter";
import { Schrittgespraech } from "./Schrittgespraech";
import { SessionAnpassen } from "./SessionAnpassen";
import { SessionLoeschen } from "./SessionLoeschen";
import { SessionZuordnen, ZuordnenKontext, type Zielthema } from "./SessionZuordnen";
import { useEscape } from "./escape";
import { useRueckgaengig } from "./rueckgaengig";
import { useSprache, useT } from "./sprache";
import { useImHintergrund } from "./hintergrund";
import type { Ergebnis } from "./api";
import { useBeiAenderung } from "./aenderungen";
import { Fehlermeldung } from "./Meldefenster";
import { Icon } from "./Icon";
import { SESSION_SYMBOL } from "./inhalt-symbole";
import { abruffrageText } from "../shared/abruf";
import { FotoVomHandy, type Handyfotoablage } from "./FotoVomHandy";
import { Planabruf, type Abrufantwort } from "./Planabruf";
import { Randgriff } from "./Uebersichtsgriffe";

type Zustand =
  | { art: "laedt" }
  | { art: "plant"; session: Session }
  | { art: "da"; session: Session }
  | { art: "fehler"; session: Session | null; text: Schluessel };

/**
 * Eine laufende Session. Oben der Name, über dem Gespräch der Kopf des Schritts (Ticket 243), der Plan im Reiter "Plan"
 * neben dem Viewer (Ticket 550). Hat die Session noch keinen Plan, bittet die Ansicht Turny darum. Darunter das Gespräch im
 * laufenden Schritt (Ticket 13). Der Knopf "Anpassen" öffnet "Session anpassen" (Ticket 18).
 * Eine Session ohne Thema zeigt unter dem Namen die Auswahl "Thema" wie in "Neue Session", mit "Keine" gewählt. Wählt
 * die Person ein Thema, liegt die Session samt Material danach dort, und die Auswahl verschwindet (Ticket 68).
 * Ticket 27 und 252: Pause und "Abschliessen" stehen im Pomodoro (`Sessionsteuerung`). Unterbrochen steht ein Hinweis
 * mit "Fortsetzen" über dem Gespräch. Nach "Abschliessen" führt das Gespräch durch Nacherzählung und Reibungsfrage.
 * Verlässt die Person die Session dabei, ist sie unterbrochen (Entscheid vom 14.12.2026), ebenso beim Schliessen der Seite.
 * Ticket 83: "Plan ändern" im Reiter "Plan" schaltet den Planmodus. Nach jeder Antwort von Turny im Planmodus lädt
 * die Ansicht den Plan neu. Ticket 346: "Weiter lernen" steht in der Karte "Plan ändern", nicht mehr über dem Gespräch.
 */
/**
 * Ticket 252, entschieden am 20.12.2026 vom Gründer: Pause und Abschliessen stehen im Pomodoro, nicht im Kopf der
 * Session. Damit steuert der Pomodoro die offene Session.
 */
export interface Sessionsteuerung {
  /** Die Session läuft. Dann unterbricht das Pausezeichen sie. */
  laeuft: boolean;
  /** "Abschliessen" ist möglich: nicht abgeschlossen und nicht schon im Abschluss. */
  abschliessbar: boolean;
  /** Ticket 327: Die Session ist abgeschlossen. "Weiter" im Pomodoro führt dann nicht mehr zu ihr zurück. */
  abgeschlossen: boolean;
  /** Unterbricht die Session und führt zu ihrem Thema, ohne Thema zur Übersicht. */
  pausieren: () => void;
  /** Startet nach der Rückfrage im Pomodoro die Nacherzählung. */
  abschliessen: () => void;
  /** Ticket 631: Es ist ein Durchgang mit Karten, keine Session. Der Pomodoro nennt es dann so. */
  karten?: true;
}

export function SessionAnsicht(props: {
  id: string;
  themen: { id: string; name: string }[];
  melden: (text: string, stoerung?: boolean) => void;
  /** Sekunden pro Lernzielfrage bei eingeschaltetem Countdown, sonst null (Ticket 37). */
  countdown: number | null;
  /** Ticket 27: true, solange die Session unterbrochen oder fertig ist. Dann steht der Pomodoro still. */
  ruht?: (ruht: boolean) => void;
  /**
   * Ticket 227: Die Person bricht mit "Abschliessen" ab. Die Stille-Pause und ein Fehler der App melden nichts, sie
   * kosten Turny sein Strickstück nicht. Das Pausezeichen zählt der Pomodoro selbst.
   */
  abgebrochen?: () => void;
  zurUebersicht?: () => void;
  /** Ticket 503: öffnet "Neues Thema" und meldet das angelegte, ohne die Session zu verlassen. */
  neuesThema: (angelegt: (thema: Zielthema) => void) => void;
  /** Ticket 503: Die Session liegt jetzt in einem Thema, die Übersicht liest neu. */
  zugeordnet: () => void;
  /** Ticket 110: öffnet die Einstellungen, wenn Turny nach einer Abweichung auf Countdown und XP verweist. */
  einstellungenOeffnen?: () => void;
  /** Ticket 104: Das Gespräch springt zu dieser Nachricht, etwa über die Herkunft einer Notiz. */
  nachrichtId?: string;
  /** Ticket 152: Der Reiter "Mitschrift" steht offen, etwa nach "Öffnen" unter Inhalte, Mitschriften. */
  mitschriftZeigen?: boolean;
  /** Ticket 709: siehe Schrittgespraech. */
  evidenzNr?: number;
  /** Ticket 198: Die Person hat die Session gelöscht, `name` ist ihr Name. */
  geloescht?: (name: string) => void;
  /** Ticket 172: Der Pomodoro steht in der Pause. Dann fragt Turny bei Stille nicht nach, und nichts pausiert. */
  pomodoroPause?: boolean;
  /** Ticket 252: gibt dem Pomodoro Pause und Abschliessen dieser Session. null, sobald die Ansicht schliesst. */
  steuern?: (steuerung: Sessionsteuerung | null) => void;
  /** Ticket 252 und 479: Die Session ist pausiert, im Pomodoro oder nach Stille. `themaId`: ihr Thema, null ohne. */
  pausiert?: (themaId: string | null) => void;
}) {
  const t = useT();
  const [zustand, setZustand] = useState<Zustand>({ art: "laedt" });
  const [anpassen, setAnpassen] = useState(false);
  /** Ticket 702: der QR-Code für Fotos vom Handy. "zu": Er gilt weiter, nur das Fenster ist geschlossen. */
  const [handycode, setHandycode] = useState<"keiner" | "offen" | "zu">("keiner");
  const [handyfotos, setHandyfotos] = useState<Blob[]>([]);
  const handyfotosUebernommen = useCallback(() => {
    setHandyfotos([]);
  }, []);
  const handyfoto: Handyfotoablage = {
    offen: handycode === "offen",
    oeffnen: () => {
      setHandycode("offen");
    },
    fotos: handyfotos,
    uebernommen: handyfotosUebernommen,
  };
  /** Ticket 407: der Name im Feld, solange die Person ihn ändert, sonst null. */
  const [neuerName, setNeuerName] = useState<string | null>(null);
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

  // Ticket 252: Der Pomodoro pausiert und schliesst die Session ab. Die Funktionen lesen den Stand beim Aufruf.
  // Ticket 479, entschieden am 24.12.2026 vom Gründer: Die Stille-Pause führt ebenso aus der Session und kostet die Socke.
  const themaId = zustand.art === "da" ? zustand.session.themaId : null;
  const pausierenRef = useRef(() => {});
  pausierenRef.current = () => {
    void sessionUnterbrechen(props.id, false).then((ergebnis) => {
      if (!ergebnis.ok) {
        props.melden(t("fehler.allgemein"), true);
        return;
      }
      statusSetzen("unterbrochen");
      props.pausiert?.(themaId);
    });
  };
  const abschliessenRef = useRef(() => {});
  abschliessenRef.current = () => {
    setAbschliessen((n) => n + 1);
    props.abgebrochen?.();
  };
  const steuern = props.steuern;
  const abschliessbar = status !== null && status !== "abgeschlossen" && abschluss === null && abschliessen === 0;
  useEffect(() => {
    steuern?.({
      laeuft: status === "laeuft",
      abschliessbar,
      abgeschlossen: status === "abgeschlossen",
      pausieren: () => {
        pausierenRef.current();
      },
      abschliessen: () => {
        abschliessenRef.current();
      },
    });
  }, [steuern, status, abschliessbar]);
  useEffect(
    () => () => {
      steuern?.(null);
    },
    [steuern],
  );

  /**
   * Ticket 356: der Abruf während der Planerstellung, nur beim ersten Plan einer neuen Session. null: Es gibt keinen,
   * oder die Antwort ist abgegangen. Ist der Plan fertig und hat die Person nichts begonnen, gilt der gewohnte Ablauf.
   */
  const [abruf, setAbruf] = useState<{ antwort: Abrufantwort | null; beschaeftigt: boolean } | null>(null);
  const beschaeftigt = useCallback((ja: boolean) => {
    setAbruf((alt) => alt && { ...alt, beschaeftigt: ja });
  }, []);
  const planDa = zustand.art === "da";
  const abrufOffen = abruf !== null && abruf.antwort === null && !abruf.beschaeftigt;
  useEffect(() => {
    if (planDa && abrufOffen) setAbruf(null);
  }, [planDa, abrufOffen]);
  /** Der Abruf steht noch da: Der Plan fehlt, oder die Person schreibt oder bearbeitet. */
  const abrufZeigen = abruf !== null && !(planDa && abruf.antwort !== null && !abruf.beschaeftigt) && !(planDa && abrufOffen);

  /**
   * Ticket 650: Wer die Session verlässt, während Turny plant, bricht nichts ab. Turned meldet, wenn der Plan steht. Ein
   * zweiter Aufruf beim Zurückkommen wartet auf dem Server auf den ersten.
   */
  const planAngekommen = useCallback((ergebnis: Ergebnis<Session>) => {
    if (ergebnis.ok) setZustand({ art: "da", session: ergebnis.wert });
    else {
      const text =
        ergebnis.status === 429
          ? "session.plan_kostenlimit"
          : "session.plan_fehler";
      setZustand((alt) => ({ art: "fehler", session: alt.art === "laedt" ? null : alt.session, text }));
    }
  }, []);
  const { starten } = useImHintergrund(`/sessions/${props.id}/plan`, sessionSchema, planAngekommen, false);
  const planen = useCallback(async (session: Session) => {
    setAbruf((alt) => alt ?? { antwort: null, beschaeftigt: false });
    setZustand({ art: "plant", session });
    const ergebnis = await starten(() => planErstellen(session.id), { fertig: "hintergrund.plan_da", fehler: "session.plan_fehler", aufheben: false });
    if (ergebnis) planAngekommen(ergebnis);
  }, [starten, planAngekommen]);

  useEffect(() => {
    // Ticket 366: Die vorgemerkte Antwort liegt auf dem Server und erscheint nach einem Neuladen wieder.
    void Promise.all([sessionLaden(props.id), abrufLaden(props.id)]).then(([ergebnis, vorgemerkt]) => {
      if (vorgemerkt.ok && vorgemerkt.wert !== null) {
        const antwort = vorgemerkt.wert;
        setAbruf({ antwort, beschaeftigt: false });
      }
      if (!ergebnis.ok)
        setZustand({ art: "fehler", session: null, text: "session.fehlt" });
      else if (ergebnis.wert.plan === null) void planen(ergebnis.wert);
      else {
        setZustand({ art: "da", session: ergebnis.wert });
        // Ticket 338, entschieden am 21.12.2026 vom Gründer: Wer eine pausierte Session öffnet, lernt weiter. Sie läuft
        // sofort, der Timer zählt, ohne Klick auf "Fortsetzen". Die Stille-Pause in der offenen Session bleibt.
        if (ergebnis.wert.status === "unterbrochen")
          void sessionUnterbrechen(ergebnis.wert.id, true).then((weiter) => {
            if (weiter.ok) setZustand((alt) => (alt.art === "da" ? { ...alt, session: { ...alt.session, status: "laeuft" } } : alt));
          });
      }
    });
  }, [props.id, planen]);

  async function planmodus(an: boolean) {
    const ergebnis = await planmodusSchalten(props.id, an);
    if (!ergebnis.ok) {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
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

  /** Ticket 593: das Lernziel, zu dem die Person springt, bis das Gespräch den Sprung übernimmt. */
  const [sprung, setSprung] = useState<string | null>(null);
  const planNeuLaden = useCallback(async () => {
    const ergebnis = await sessionLaden(props.id);
    if (ergebnis.ok)
      setZustand((alt) =>
        alt.art === "da" ? { art: "da", session: ergebnis.wert } : alt,
      );
  }, [props.id]);

  // Tickets 221 und 407: Name, Thema und Plan der offenen Session, geändert in der Seitenleiste.
  useBeiAenderung(["sessions", "themen"], () => void planNeuLaden());

  /**
   * Ticket 256: Die Liste am Knopf "Quellen" ändert die Materialtreue wie "Session anpassen", die übrigen Werte bleiben.
   * Sie gilt ab der nächsten Frage.
   */
  async function materialtreueSetzen(materialtreue: Materialtreue, fuerThema: boolean): Promise<boolean> {
    if (zustand.art !== "da") return false;
    const { fokus, tiefe, abfrageAbstand, regler } = zustand.session;
    const ergebnis = await sessionAnpassen(zustand.session.id, {
      fokus,
      tiefe,
      abfrageAbstand,
      regler,
      materialtreue,
      fuerThema: { ...FUER_THEMA_ALLE, materialtreue: fuerThema },
    });
    if (!ergebnis.ok) return false;
    setZustand({ art: "da", session: ergebnis.wert });
    return true;
  }

  /** Ticket 503: die Themenwahl aus dem Hinweis neben dem Lesezeichen. `ziel`: ein eben angelegtes Thema. */
  const [zuordnenOffen, setZuordnenOffen] = useState<{ ziel: Zielthema | null } | null>(null);
  const fokusZurueck = useRef<HTMLElement | null>(null);
  const zuordnenOeffnen = useCallback((zurueck: HTMLElement | null) => {
    fokusZurueck.current = zurueck;
    setZuordnenOffen({ ziel: null });
  }, []);
  function zuordnenSchliessen() {
    setZuordnenOffen(null);
    fokusZurueck.current?.focus();
  }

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

  /** Ticket 407: speichert den Namen von Hand. Leer oder unverändert bleibt der alte Name. */
  async function nameFertig(aktuell: Session) {
    const neu = (neuerName ?? "").trim();
    setNeuerName(null);
    if (neu === "" || neu === aktuell.name) return;
    const ergebnis = await sessionUmbenennen(props.id, neu);
    if (!ergebnis.ok) {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    setZustand((alt) => (alt.art === "da" ? { ...alt, session: { ...alt.session, name: ergebnis.wert.name } } : alt));
  }

  if (zustand.art === "laedt") return <main className="seite session-seite" />;
  const session = zustand.session;
  return (
    <main className="seite session-seite">
      <div className="session-rand">
        <Randgriff ort="session" />
      </div>
      <div className="seiten-kopf session-kopf">
        <div className="seiten-titel">
          {session && neuerName === null && (
            <h1 className="session-name-kurz" title={session.name}>
              <Icon name={SESSION_SYMBOL} className="titel-symbol" />
              {session.name}
              <button
                type="button"
                className="thema-umbenennen"
                title={t("session.umbenennen")}
                aria-label={t("session.umbenennen")}
                onClick={() => {
                  setNeuerName(session.name);
                }}
              >
                <Icon name="edit" groesse={18} />
              </button>
            </h1>
          )}
          {session && neuerName !== null && (
            <input
              className="thema-name-feld"
              value={neuerName}
              maxLength={LEISTENNAME_MAX}
              aria-label={t("session.name")}
              autoFocus
              onChange={(e) => {
                setNeuerName(e.target.value);
              }}
              onBlur={() => void nameFertig(session)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void nameFertig(session);
                if (e.key !== "Escape") return;
                e.stopPropagation();
                setNeuerName(null);
              }}
            />
          )}
        </div>
        {zustand.art === "da" && props.geloescht && (
          <SessionLoeschen
            id={props.id}
            geloescht={() => {
              props.geloescht?.(zustand.session.name);
            }}
          />
        )}
      </div>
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
      {zustand.art === "plant" && (
        <>
          <p className="leise">{t("session.plant")}</p>
          <p className="leise klein">{t("hintergrund.session_verlassen")}</p>
        </>
      )}
      {abrufZeigen && session && (
        <Planabruf
          sessionId={session.id}
          frage={abruffrageText(t, props.themen.find((th) => th.id === session.themaId)?.name ?? null, session.abrufMaterial)}
          planFertig={planDa}
          plant={zustand.art === "plant"}
          antwort={abruf.antwort}
          vormerken={(antwort) => {
            setAbruf((alt) => alt && { ...alt, antwort });
            // Steht der Plan schon, geht die Antwort sofort ab und muss kein Neuladen überstehen.
            if (!planDa)
              void abrufVormerken(session.id, antwort).then((ergebnis) => {
                if (!ergebnis.ok && ergebnis.status !== 409) props.melden(t("fehler.allgemein"), true);
              });
          }}
          beschaeftigt={beschaeftigt}
          handyfoto={handyfoto}
        />
      )}
      {zustand.art === "fehler" && (
        <Fehlermeldung
          als="div"
          text={t(zustand.text)}
          meldbar={zustand.text === "session.plan_fehler"}
          {...(zustand.text === "session.plan_kostenlimit" ? { klasse: "turny-gesperrt" } : {})}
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
      {zustand.art === "da" && !abrufZeigen && (
        <ZuordnenKontext value={zustand.session.themaId === null ? zuordnenOeffnen : null}>
        <Schrittgespraech
          handyfoto={handyfoto}
          sessionId={zustand.session.id}
          {...(abruf?.antwort ? { vorgemerkt: abruf.antwort } : {})}
          vorgemerktGesendet={() => {
            setAbruf(null);
          }}
          kopf={<Schrittkopf plan={zustand.session.plan ?? []} />}
          plan={
            <Planreiter
              session={zustand.session}
              planSetzen={(an) => void planUmschalten(an)}
              neuLaden={() => void planNeuLaden()}
              melden={(text) => {
                props.melden(text, true);
              }}
              sprung={sprung}
              springen={setSprung}
              planmodusSetzen={
                zustand.session.status === "laeuft" && abschluss === null && abschliessen === 0
                  ? (an) => {
                      void planmodus(an);
                    }
                  : null
              }
            />
          }
          anpassen={() => {
            setAnpassen(true);
          }}
          materialtreue={{ wert: zustand.session.materialtreue, setzen: materialtreueSetzen }}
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
          stillePause={() => {
            pausierenRef.current();
          }}
          frei={!zustand.session.planAn}
          planGeaendert={planNeuLaden}
          sprung={sprung}
          sprungBegonnen={() => {
            setSprung(null);
          }}
          schonAnDerReihe={() => {
            props.melden(t("netz.schon_an_der_reihe"), true);
          }}
          planAnpassen={() => void planmodus(true)}
          planBeenden={() => void planmodus(false)}
          {...(props.einstellungenOeffnen ? { einstellungenOeffnen: props.einstellungenOeffnen } : {})}
          {...(props.nachrichtId ? { nachrichtId: props.nachrichtId } : {})}
          {...(props.mitschriftZeigen ? { mitschriftZeigen: true } : {})}
          {...(props.evidenzNr === undefined ? {} : { evidenzNr: props.evidenzNr })}
          {...(props.zurUebersicht
            ? { zurUebersicht: props.zurUebersicht }
            : {})}
        />
        </ZuordnenKontext>
      )}
      {handycode !== "keiner" && status !== "unterbrochen" && status !== "abgeschlossen" && (
        <FotoVomHandy
          sessionId={props.id}
          offen={handycode === "offen"}
          angekommen={(neue) => {
            setHandyfotos((alt) => [...alt, ...neue]);
          }}
          schliessen={() => {
            setHandycode("zu");
          }}
        />
      )}
      {zustand.art === "da" && zuordnenOffen && (
        <SessionZuordnen
          key={zuordnenOffen.ziel?.id ?? ""}
          session={zustand.session}
          themen={props.themen}
          vorgabe={zuordnenOffen.ziel}
          neuesThema={() => {
            zuordnenSchliessen();
            props.neuesThema((ziel) => {
              setZuordnenOffen({ ziel });
            });
          }}
          schliessen={zuordnenSchliessen}
          zugeordnet={(neu, ziel) => {
            zuordnenSchliessen();
            // Kurznummern und Plan können sich im Thema ändern, darum gilt die Session, wie der Server sie jetzt hat.
            setZustand({ art: "da", session: neu });
            props.melden(t("session.zugeordnet", { name: ziel.name }));
            props.zugeordnet();
          }}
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

/**
 * Der Kopf des laufenden Schritts über dem Gespräch, wie im Mockup (Ticket 243): ein Strich je Schritt und der Name des
 * Schritts. Der Plan steht seit Ticket 550 im Reiter "Plan" neben dem Viewer.
 */
function Schrittkopf({ plan }: { plan: PlanSchritt[] }) {
  return (
    <div className="schritt-kopf">
      <div className="schritt-kopf-zeile">
        <span className="schritt-balken" aria-hidden="true">
          {plan.map((p) => (
            <span key={p.nr} className={p.status} />
          ))}
        </span>
        <span className="schritt-kopf-name">{plan.find((p) => p.status === "laeuft")?.name}</span>
      </div>
    </div>
  );
}

/**
 * Ticket 550, entschieden am 27.12.2026 vom Gründer (Variante D, `work/prototyp-plan-ort.html`): der Reiter "Plan" zeigt den
 * Lernpfad vereinfacht, eine Zeile je Schritt. "Plan vergrössern" oder ein Klick auf einen Schritt öffnet das Netz. Auf der
 * Leiste stehen der Schalter "Nach Plan" und "Plan ändern" (Ticket 347). Ist der Plan aus, steht statt des Pfads, dass die
 * Person frei lernt. `planmodusSetzen` ist null, solange die Person den Plan nicht ändern kann, etwa in einer unterbrochenen Session.
 */
function Planreiter(props: {
  session: Session;
  planSetzen: (an: boolean) => void;
  planmodusSetzen: ((an: boolean) => void) | null;
  /** Lädt die Session neu, etwa nach einem neuen Namen eines Lernziels. */
  neuLaden: () => void;
  melden: (text: string) => void;
  /** Ticket 593: siehe `Planpfad`. */
  sprung: string | null;
  springen: (lernziel: string | null) => void;
}) {
  const t = useT();
  const { session, planmodusSetzen } = props;
  const plan = session.plan ?? [];
  /** Das vergrösserte Netz und das Lernziel, das darin zuerst gewählt ist. */
  const [gross, setGross] = useState<{ lernziel: string | null } | null>(null);
  const ausloeser = useRef<HTMLElement | null>(null);
  // Ticket 591: Farben der Gruppen und fehlende Grundlagen. Nach dem Schliessen des Netzes und nach jedem Schritt neu, weil
  // sich Pfeile und Stände geändert haben können. Lädt es nicht, bleibt der Reiter ohne Farben und Sprung benutzbar.
  const { netz } = useSessionnetz(session, () => undefined, `${String(gross === null)}:${plan.map((p) => p.status).join()}`);
  return (
    <div className="plan-reiter" role="tabpanel" aria-label={t("schritt.reiter.plan")}>
      <div className="plan-reiter-leiste">
        <Kontextschalter
          an={session.planAn}
          name={t("session.diese_session")}
          setzen={props.planSetzen}
          grund={t("session.diese_session_warnung_grund")}
        />
        <span title={t("session.diese_session_hilfe")}>{t("session.diese_session")}</span>
        <span className="wachsen" />
        {planmodusSetzen && (
          <button
            type="button"
            className={`plan-knopf netz-symbol${session.planmodus ? " an" : ""}`}
            title={t("planmodus.knopf_hilfe")}
            aria-label={t("planmodus.knopf_hilfe")}
            aria-pressed={session.planmodus}
            onClick={() => {
              planmodusSetzen(!session.planmodus);
            }}
          >
            <Icon name="alt_route" />
          </button>
        )}
        {session.planAn && (
          <button
            type="button"
            className="plan-knopf netz-symbol"
            title={t("session.plan_vergroessern")}
            aria-label={t("session.plan_vergroessern")}
            onClick={(e) => {
              ausloeser.current = e.currentTarget;
              setGross({ lernziel: null });
            }}
          >
            <Icon name="open_in_full" />
          </button>
        )}
      </div>
      {session.planAn ? (
        <Planpfad
          session={session}
          netz={netz}
          oeffnen={(element, lernziel) => {
            ausloeser.current = element;
            setGross({ lernziel });
          }}
          neuLaden={props.neuLaden}
          melden={props.melden}
          sprung={props.sprung}
          springen={props.springen}
        />
      ) : (
        <p className="leise klein">{t("session.plan_aus")}</p>
      )}
      {gross && session.planAn && (
        <Sessionplan
          session={session}
          neuLaden={props.neuLaden}
          melden={props.melden}
          zuerstGewaehlt={gross.lernziel}
          sprung={props.sprung}
          springen={props.springen}
          schliessen={() => {
            setGross(null);
            ausloeser.current?.focus();
          }}
        />
      )}
    </div>
  );
}

/**
 * Plan und Lernziele hinter der Session, dazu das Netz daraus. `netz`: undefined, solange es lädt, null ohne Lernziele im
 * Plan. Ein anderer Wert in `neu` lädt noch einmal.
 */
function useSessionnetz(session: Session, fehler: () => void, neu = "") {
  const ladefehler = useRef(() => {});
  ladefehler.current = fehler;
  const themaId = session.themaId;
  const [thema, setThema] = useState<{ plan: Themenplan; ziele: Lernziel[] } | null>(null);
  const [eigen, setEigen] = useState<SessionPfeile | null>(null);
  const lernziele = (session.plan ?? []).flatMap((p) => p.lernziele.map((l) => `${l.id}:${l.wortlaut}`)).join(",");

  useEffect(() => {
    if (themaId) return;
    let aktuell = true;
    // Mit dem Stand des Plans ändern sich die Pfeile, die Turny im Planmodus setzt (Ticket 381).
    void sessionPfeileLaden(session.id).then((e) => {
      if (!aktuell) return;
      if (e.ok) setEigen(e.wert);
      else ladefehler.current();
    });
    return () => {
      aktuell = false;
    };
  }, [themaId, session.id, lernziele, session.planStand, neu]);

  useEffect(() => {
    if (!themaId) return;
    let aktuell = true;
    // Mit den Lernzielen der Session ändern sich auch die des Themas, etwa durch eine neue Grundlage. Mit dem Stand des
    // Plans ändern sich die Pfeile, die Turny im Planmodus setzt (Ticket 378).
    void Promise.all([lernzielplanLaden(themaId), lernzieleLaden(themaId)]).then(([plan, ziele]) => {
      if (!aktuell) return;
      if (plan.ok && ziele.ok) setThema({ plan: plan.wert, ziele: ziele.wert });
      else ladefehler.current();
    });
    return () => {
      aktuell = false;
    };
  }, [themaId, lernziele, session.planStand, neu]);

  const netz = useMemo(() => {
    if (themaId ? !thema : !eigen) return undefined;
    return sessionNetz(session.plan ?? [], thema, eigen?.pfeile);
  }, [session.plan, themaId, thema, eigen]);
  return { thema, setThema, eigen, setEigen, netz };
}

/**
 * Ticket 302: der vergrösserte Plan als Netz wie auf der Themenseite, siehe `sessionnetz.ts`. Pfeil und Name eines
 * Lernziels ändert die Geste im Plan des Themas, ohne Thema in der Session, siehe `eigen`.
 * Ticket 223: Pfad und Gruppen ändert die Person hier auch, der Server schneidet die Session ab dem laufenden Stück neu
 * und ordnet das Thema mit, siehe `src/server/pfad-von-hand.ts`. Lernziele erledigter und ausgelassener Stücke sind fest.
 * Ohne Lernziele im Plan bleibt das Diagramm von Pele.
 * Ticket 377: Pfeile und Namen ändert die Person auch ohne Thema. Die Pfeile gehören dann der Session (`eigen`).
 */
function Sessionplan(props: {
  session: Session;
  neuLaden: () => void;
  melden: (text: string) => void;
  schliessen: () => void;
  zuerstGewaehlt: string | null;
  sprung: string | null;
  springen: (lernziel: string | null) => void;
}) {
  const t = useT();
  const { session } = props;
  const { thema, setThema, eigen, setEigen, netz } = useSessionnetz(session, () => {
    props.melden(t("fehler.allgemein"));
    props.schliessen();
  });
  const themaId = session.themaId;
  // Die Stände vor den letzten Änderungen an den Pfeilen, für den Pfeil zurück. Nur solange der Plan offen ist.
  const { aendern, zurueck } = useRueckgaengig<Lernzielplan>();
  if (netz === undefined) return null;
  if (netz === null) return <Plandiagramm session={session} schliessen={props.schliessen} />;

  // Ticket 223: die offenen Lernziele in neuer Reihenfolge an den Server. Ohne laufendes Stück ist nichts mehr zu ändern.
  const veraenderbar = (session.plan ?? []).some((p) => p.status === "laeuft") && session.status === "laeuft";
  const n = netz;
  const offen = sortiertNachPfad(n.plan.schritte).filter((id) => !n.status.has(id));
  async function pfadSenden(folge: string[], gruppen?: { lernziel: string; gruppe: string }[]): Promise<boolean> {
    const ergebnis = await pfadSetzen(session.id, { folge, ...(gruppen ? { gruppen } : {}), stand: session.planStand });
    if (!ergebnis.ok) props.melden(t(ergebnis.code === "geaendert" ? "netz.plan_geaendert" : "fehler.allgemein"));
    props.neuLaden();
    return ergebnis.ok;
  }
  // Ticket 304: "Ganz löschen" nimmt das Lernziel erst aus dem Pfad, wie "Aus dieser Session entfernen", und legt es dann
  // in den Papierkorb. So bleibt kein leeres Stück in der Session.
  async function ganzLoeschen(id: string) {
    if (!(await pfadSenden(offen.filter((x) => x !== id)))) return;
    const ergebnis = await lernzielLoeschen(id);
    if (!ergebnis.ok) props.melden(t("fehler.allgemein"));
    props.neuLaden();
  }
  const imPlan = new Set(Object.keys(n.plan.schritte));
  const hinzu = thema ? thema.ziele.filter((z) => !imPlan.has(z.id)) : [];
  const themengruppe = new Set(thema?.plan.gruppen.map((g) => g.id) ?? []);

  async function pfeilSpeichern(neu: Lernzielplan): Promise<boolean> {
    if (!themaId) {
      if (!eigen) return false;
      const vorherEigen = eigen;
      setEigen({ ...eigen, pfeile: neu.pfeile });
      const gespeichert = await sessionPfeileSpeichern(session.id, neu.pfeile);
      if (gespeichert.ok) setEigen(gespeichert.wert);
      else {
        setEigen(vorherEigen);
        props.melden(t("fehler.allgemein"));
      }
      return gespeichert.ok;
    }
    if (!thema) return false;
    const vorher = thema;
    setThema({ ...thema, plan: { ...neu, wieVorschlag: thema.plan.wieVorschlag } });
    const ergebnis = await lernzielplanSpeichern(themaId, neu);
    if (ergebnis.ok) setThema((alt) => (alt ? { ...alt, plan: ergebnis.wert } : alt));
    else {
      setThema(vorher);
      props.melden(t("fehler.allgemein"));
    }
    return ergebnis.ok;
  }

  return (
      <Netz
        schliessen={props.schliessen}
        zuerstGewaehlt={props.zuerstGewaehlt}
        ziele={netz.ziele}
        plan={netz.plan}
        aktuell={netz.aktuell}
        status={netz.status}
        farbstellen={netz.farbstellen}
        alsNaechstes={
          veraenderbar
            ? {
                lernziel: props.sprung,
                // Ticket 593: Turny beginnt sofort. Das Netz schliesst, damit die Person ihn im Gespräch sieht.
                setzen: (id) => {
                  props.springen(id);
                  if (id !== null) props.schliessen();
                },
                sitzt: (id) => (thema?.ziele ?? eigen?.ziele ?? []).some((z) => z.id === id && sitzt(z.stand)),
              }
            : undefined
        }
        onPfad={
          veraenderbar
            ? (folge) => {
                void pfadSenden(folge.filter((id) => !n.status.has(id)));
              }
            : undefined
        }
        onGruppe={
          veraenderbar && thema
            ? (id, gruppeId) => {
                if (n.status.has(id) || !themengruppe.has(gruppeId)) return;
                void pfadSenden(offen, [{ lernziel: id, gruppe: gruppeId }]);
              }
            : undefined
        }
        onHerausnehmen={
          // Ticket 304: Ohne Thema gehört das Lernziel der Session. Herausgenommen bliebe es unsichtbar zurück, darum
          // bietet das Minus dort nur "Ganz löschen".
          veraenderbar && thema
            ? (id) => {
                void pfadSenden(offen.filter((x) => x !== id));
              }
            : undefined
        }
        onLoeschen={
          veraenderbar
            ? (id) => {
                void ganzLoeschen(id);
              }
            : undefined
        }
        hinzu={hinzu}
        onHinzuholen={
          veraenderbar && thema
            ? (id) => {
                void pfadSenden([...offen, id]);
              }
            : undefined
        }
        onPfeil={(von, nach) => {
          // Ohne Thema steht der Plan im Netz der Session, ihre Lernziele sind alle, die es zeigt.
          const stand = thema ? planStand(thema.ziele, thema.plan) : planStand(n.ziele, n.plan);
          void aendern(stand, () => pfeilSpeichern(pfeilUmschalten(stand, von, nach)));
        }}
        // "Daran erkennst du es" bleibt, wie es ist: Der neue Name schickt es mit.
        onUmbenennen={
          thema ?? eigen
            ? (id, wortlaut) => {
                const z = (thema?.ziele ?? eigen?.ziele ?? []).find((l) => l.id === id);
                if (!z) return;
                void lernzielAendern(id, { wortlaut, erkennbarAn: z.erkennbarAn }).then((ergebnis) => {
                  if (!ergebnis.ok) props.melden(t("fehler.allgemein"));
                  else props.neuLaden();
                });
              }
            : undefined
        }
        onZurueck={zurueck && (() => void zurueck(pfeilSpeichern))}
      />
  );
}

/** Die Lernziel-IDs nach ihrer Stelle im Pfad. */
function sortiertNachPfad(schritte: Record<string, number | null>): string[] {
  return Object.entries(schritte)
    .filter((e): e is [string, number] => e[1] !== null)
    .sort((a, b) => a[1] - b[1])
    .map(([id]) => id);
}

/** Der Plan als Diagramm mit Legende. Zeichnet Pele ihn nicht, steht der Mermaid-Text da (04-oberflaeche.md). */
function Plandiagramm({ session, schliessen }: { session: Session; schliessen: () => void }) {
  const t = useT();
  useEscape(true, schliessen);
  const { sprache } = useSprache();
  const zeichnung = useMemo(
    () => planZeichnen(session.plan ?? [], sprache),
    [session.plan, sprache],
  );
  return (
    <section className="netz gross plan-diagramm-gross">
      <div className="netz-leiste">
        <button
          type="button"
          className="plan-knopf netz-symbol netz-gross-knopf"
          title={t("netz.verkleinern")}
          aria-label={t("netz.verkleinern")}
          autoFocus
          onClick={schliessen}
        >
          <Icon name="close_fullscreen" />
        </button>
      </div>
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
