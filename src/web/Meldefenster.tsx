import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { MELDEKATEGORIEN, MELDEKONTEXT_FELDER, type Fehlergrund, type Meldekategorie, type Meldekontext, type MeldungEingabe } from "../shared/schemas";
import { URHEBER } from "../shared/betreiber";
import { entwicklungMelden, frischerGrund, meldungLeserLaden, meldungSenden, meldungVorschau, type Ergebnis } from "./api";
import { letzteAktion } from "./letzteAktion";
import { de } from "../shared/woerterbuch/de";
import { useT } from "./sprache";
import { SCHAUFENSTER } from "./Einrichten";
import { Icon } from "./Icon";
import { DialogHintergrund } from "./DialogHintergrund";

/**
 * Ticket 72: Wo das Fenster aufgeht und worauf sich die Meldung bezieht. Den Wortlaut einer Nachricht oder eines Versuchs
 * kopiert der Server selbst, nur wenn das Häkchen gesetzt ist. Die ID speichert er nicht.
 */
export type Meldeanlass =
  | { ort: "turny"; nachrichtId: string }
  | { ort: "loesung"; versuchId: string }
  | { ort: "feedback" }
  | { ort: "fehler"; fehlertext: string; fehlercode?: string; grund?: Fehlergrund };

// Ohne Anbieter null: Login, Erster Login, Zustimmung nachholen und die Administrator-Seite liegen ausserhalb.
const MeldenKontext = createContext<((anlass: Meldeanlass) => void) | null>(null);

/** Öffnet das Feedback-Fenster über der aktuellen Ansicht. */
export function useMelden(): (anlass: Meldeanlass) => void {
  return useContext(MeldenKontext) ?? (() => undefined);
}

/** Fehlercode für die Meldung: HTTP-Status und, falls der Server einen nennt, sein Code, etwa "404 nicht_gefunden". */
export function fehlercodeAus(ergebnis: { status: number; code: string | null }): string {
  return ergebnis.code ? `${String(ergebnis.status)} ${ergebnis.code}` : String(ergebnis.status);
}

/**
 * Ticket 333: Herkunft, Wortlaut und ID eines Fehlers für die Meldung. Die Herkunft als lesbarer Text, etwa "OpenRouter
 * meldet:", damit der Administrator sie ohne Wörterbuch versteht.
 */
function grundFuerMeldung(grund: Fehlergrund, t: ReturnType<typeof useT>): Pick<MeldungEingabe, "fehlerherkunft" | "fehlerwortlaut" | "fehlerId" | "modell"> {
  const details = [grund.modell && t("fehlergrund.modell", { modell: grund.modell }), grund.status !== undefined && t("fehlergrund.status", { status: String(grund.status) })]
    .filter(Boolean)
    .join(", ");
  return {
    fehlerherkunft: `${herkunftText(grund, t)}${details ? ` (${details})` : ""}`.slice(0, 100),
    fehlerwortlaut: grund.wortlaut.slice(0, 2000),
    fehlerId: grund.id.slice(0, 40),
    // Ticket 357: Anbieter und Name des Modells der gescheiterten Anfrage.
    ...(grund.modell ? { modell: (grund.quelle ? `${grund.quelle}/${grund.modell}` : grund.modell).slice(0, 200) } : {}),
  };
}

/**
 * Ticket 357, entschieden am 22.12.2026 vom Gründer: Betriebssystem und Art des Geräts aus dem Browser, ohne Gerätemodell.
 * Chromium nennt die Plattform in `userAgentData`, die übrigen Browser nur im User-Agent. Ein iPad gibt sich als Mac aus
 * und verrät sich nur durch den Touchscreen.
 */
export function geraetLesen(ua: string, plattform: string | undefined, beruehrungspunkte: number): { betriebssystem: string; geraet: "handy" | "tablet" | "computer" } {
  const ipad = /iPad/.test(ua) || (/Macintosh/.test(ua) && beruehrungspunkte > 1);
  const betriebssystem = ipad
    ? "iPadOS"
    : /iPhone|iPod/.test(ua)
      ? "iOS"
      : /Android/.test(ua)
        ? "Android"
        : /CrOS/.test(ua)
          ? "ChromeOS"
          : /Windows/.test(ua)
            ? "Windows"
            : /Macintosh|Mac OS X/.test(ua)
              ? "macOS"
              : /Linux/.test(ua)
                ? "Linux"
                : plattform || "unbekannt";
  const geraet = ipad || (/Android/.test(ua) && !/Mobile/.test(ua)) || /Tablet/.test(ua) ? "tablet" : /Mobi|iPhone|iPod/.test(ua) ? "handy" : "computer";
  return { betriebssystem, geraet };
}

/** "OpenRouter meldet:" mit Quelle, sonst der Satz der Herkunft, etwa "Fehler in Turned:". */
function herkunftText(grund: Fehlergrund, t: ReturnType<typeof useT>): string {
  return grund.quelle ? t("fehlergrund.von.quelle", { quelle: grund.quelle }) : t(`fehlergrund.von.${grund.herkunft}`);
}

/**
 * Ticket 333, entschieden am 21.12.2026 vom Gründer: der Grund unter dem ersten Satz einer Fehlermeldung, für jeden
 * Fehler gleich. Woher die Ursache kommt und ihr Wortlaut, ein Satz, was hilft, nach Herkunft, und die ID.
 */
function Grundzeilen(props: { grund: Fehlergrund }) {
  const t = useT();
  const { grund } = props;
  const details = [
    grund.modell && t("fehlergrund.modell", { modell: grund.modell }),
    grund.status !== undefined && t("fehlergrund.status", { status: String(grund.status) }),
    t("fehlergrund.id", { id: grund.id }),
  ].filter(Boolean);
  return (
    <span className="fehler-grund">
      <span className="fehler-ursache">
        {herkunftText(grund, t)} <q>{grund.wortlaut}</q>
      </span>
      <span className="fehler-hilft">{t(`fehlergrund.hilft.${grund.herkunft}`)}</span>
      <span className="fehler-id">{details.join(" · ")}</span>
    </span>
  );
}

/**
 * Eine Fehlermeldung der Oberfläche mit dem Knopf "Melden" (Ticket 72). Den Knopf gibt es nur nach der Anmeldung, also
 * innerhalb des Anbieters, entschieden am 15.12.2026 vom Gründer (04-oberflaeche.md, Feedback). Und nur bei Störungen:
 * `meldbar={false}` für Hinweise, die die Person selbst behebt oder die einen bekannten Zustand nennen, etwa ein fehlendes
 * Pflichtfeld oder das Kostenlimit (KI-Entscheid, Ticket 72). `children` stehen zwischen Text und Knopf, etwa ein Knopf
 * "Erneut versuchen".
 */
export function Fehlermeldung(props: {
  text: string;
  code?: string | undefined;
  /**
   * Ticket 333: der Grund des Fehlers. Ohne Angabe der Grund der letzten gescheiterten Anfrage, wenn er frisch ist, siehe
   * `frischerGrund`. Hinweise mit `meldbar={false}` zeigen keinen Grund: Die Person behebt sie selbst.
   */
  grund?: Fehlergrund | undefined;
  als?: "p" | "span" | "div";
  klasse?: string;
  meldbar?: boolean;
  children?: ReactNode;
}) {
  const Element = props.als ?? "p";
  // Beim Erscheinen festgehalten: Spätere Fehler anderer Anfragen ändern die Meldung nicht.
  const [frisch] = useState(() => (props.meldbar === false || props.grund ? undefined : frischerGrund()));
  const grund = props.meldbar === false ? undefined : (props.grund ?? frisch);
  return (
    <Element className={props.klasse ? `fehler ${props.klasse}` : "fehler"} role="alert">
      {props.text}
      {props.children}
      {grund && <Grundzeilen grund={grund} />}
      {props.meldbar !== false && (
        <>
          {" "}
          <MeldenKnopf fehlertext={props.text} fehlercode={props.code} grund={grund} />
        </>
      )}
    </Element>
  );
}

/** Der Knopf "Melden" einer Störung. Öffnet das Feedback-Fenster mit dem Ort `fehler`. Ausserhalb des Anbieters nichts. */
export function MeldenKnopf(props: { fehlertext: string; fehlercode?: string | undefined; grund?: Fehlergrund | undefined }) {
  const t = useT();
  const oeffnen = useContext(MeldenKontext);
  if (!oeffnen) return null;
  return (
    <button
      type="button"
      className="link fehler-melden"
      onClick={() => {
        oeffnen({
          ort: "fehler",
          fehlertext: props.fehlertext,
          ...(props.fehlercode ? { fehlercode: props.fehlercode } : {}),
          ...(props.grund ? { grund: props.grund } : {}),
        });
      }}
    >
      {t("melden.knopf")}
    </button>
  );
}

/**
 * Hält das eine Feedback-Fenster für alle Orte. `ansicht`: Name der aktuellen Ansicht, geht beim Feedback und bei
 * Fehlermeldungen als Kontext mit. `bestaetigen` zeigt nach dem Absenden kurz "Danke, gemeldet.".
 */
export function MeldenAnbieter(props: {
  ansicht: string;
  /** Ticket 316: das offene Thema oder die offene Session, für den Kontext beim Feedback. */
  bezug?: { themaId?: string; sessionId?: string };
  bestaetigen: (text: string) => void;
  children: ReactNode;
}) {
  const t = useT();
  const [anlass, setAnlass] = useState<Meldeanlass | null>(null);
  const oeffnen = useCallback((neu: Meldeanlass) => {
    setAnlass(neu);
  }, []);
  return (
    <MeldenKontext.Provider value={oeffnen}>
      {props.children}
      {anlass && (
        <Meldefenster
          // Ein neuer Anlass beginnt mit leerem Fenster.
          key={JSON.stringify(anlass)}
          anlass={anlass}
          ansicht={props.ansicht}
          {...(props.bezug ? { bezug: props.bezug } : {})}
          schliessen={() => {
            setAnlass(null);
          }}
          gesendet={() => {
            setAnlass(null);
            props.bestaetigen(t("melden.danke"));
          }}
        />
      )}
    </MeldenKontext.Provider>
  );
}

/**
 * Ticket 663, entschieden am 29.12.2026 vom Gründer: der Text an die Entwicklung von Turned. Nur Technisches und was die
 * Person selbst schreibt, keine Ansicht, kein Thema, keine Session und keine Lerninhalte. Immer Deutsch, wie die Meldungen.
 */
export function entwicklungstext(e: MeldungEingabe, fassung: string): string {
  const zeilen: [string, string | undefined][] = [
    ["Fehler", e.fehlertext],
    ["Code", e.fehlercode],
    ["Herkunft", e.fehlerherkunft],
    ["Wortlaut", e.fehlerwortlaut],
    ["Fehler-ID", e.fehlerId],
    ["Modell", e.modell],
    ["Betriebssystem", e.betriebssystem],
  ];
  return [
    e.freitext?.trim(),
    e.kategorien.length > 0 && `Kategorien: ${e.kategorien.map((k) => de[`melden.kategorie.${k}`]).join(", ")}`,
    ...(e.kontextMitschicken ? zeilen.map(([name, wert]) => wert && `${name}: ${wert}`) : []),
    `Fassung: ${fassung}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Die vorbereitete E-Mail. Mailprogramme schneiden lange Links ab, der ganze Text geht über "Text kopieren". */
function mailLink(text: string): string {
  return `mailto:${URHEBER.kontakt}?subject=${encodeURIComponent("Turned-Meldung")}&body=${encodeURIComponent(text.slice(0, 1200))}`;
}

/**
 * Das Fenster wie im Screenshot des Tickets: Kategorien zum Anklicken, Mehrfachauswahl, Freitext freiwillig, Häkchen
 * "Kontext mitschicken" vorausgewählt mit einer Zeile, was mitgeht, und "Absenden". Absenden ist aktiv, sobald eine
 * Kategorie gewählt oder Text eingegeben ist. Die Seite dahinter bleibt, wie sie ist.
 */
function Meldefenster(props: {
  anlass: Meldeanlass;
  ansicht: string;
  bezug?: { themaId?: string; sessionId?: string };
  schliessen: () => void;
  gesendet: () => void;
}) {
  const t = useT();
  const { anlass } = props;
  const kategorien: readonly Meldekategorie[] = MELDEKATEGORIEN[anlass.ort];
  const [gewaehlt, setGewaehlt] = useState<Meldekategorie[]>([]);
  const [freitext, setFreitext] = useState("");
  const [kontext, setKontext] = useState(true);
  // Ticket 357: zweites Häkchen, nicht vorausgewählt. Ohne Häkchen geht die gewählte Datei nicht mit.
  const [anhaengen, setAnhaengen] = useState(false);
  const [datei, setDatei] = useState<File | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  // Ticket 663: nicht vorausgewählt. Die übrigen Orte handeln von Lerninhalten, das Schaufenster hat keinen Server.
  const entwicklungMoeglich = !SCHAUFENSTER && (anlass.ort === "fehler" || anlass.ort === "feedback");
  const [entwicklung, setEntwicklung] = useState(false);
  /** Die Meldung liegt beim Administrator, aber turned.ch war nicht erreichbar. */
  const [gescheitert, setGescheitert] = useState<string | null>(null);
  const [kopiert, setKopiert] = useState(false);
  const bereit = gewaehlt.length > 0 || freitext.trim() !== "";
  // Ticket 316: Uhrzeit und letzte Aktion beim Öffnen, bevor Klicks im Fenster sie überschreiben.
  const [erhoben] = useState(() => ({
    zeit: new Date().toLocaleString(),
    ...(letzteAktion() ? { letzteAktion: letzteAktion() } : {}),
    appFassung: (import.meta.env.VITE_APP_FASSUNG as string | undefined) ?? "unbekannt",
    browser: navigator.userAgent.slice(0, 300),
    fensterbreite: `${String(window.innerWidth)} px`,
  }));
  // Ticket 357: an allen Orten.
  const [geraet] = useState(() => {
    const plattform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform;
    const g = geraetLesen(navigator.userAgent, plattform, navigator.maxTouchPoints);
    return { betriebssystem: g.betriebssystem.slice(0, 40), geraet: t(`melden.geraet.${g.geraet}`) };
  });
  const [leser, setLeser] = useState<string[] | null>(null);
  useEffect(() => {
    void meldungLeserLaden().then((ergebnis) => {
      setLeser(ergebnis.ok ? ergebnis.wert.administratoren : []);
    });
  }, []);

  function eingabe(): MeldungEingabe {
    return {
      ort: anlass.ort,
      kategorien: gewaehlt,
      freitext,
      kontextMitschicken: kontext,
      ...geraet,
      ...(anlass.ort === "turny" ? { nachrichtId: anlass.nachrichtId } : {}),
      ...(anlass.ort === "loesung" ? { versuchId: anlass.versuchId } : {}),
      ...(anlass.ort === "feedback" || anlass.ort === "fehler" ? { ansicht: props.ansicht } : {}),
      ...(anlass.ort === "feedback" ? (props.bezug ?? {}) : {}),
      ...(anlass.ort === "fehler"
        ? {
            fehlertext: anlass.fehlertext,
            ...(anlass.fehlercode ? { fehlercode: anlass.fehlercode } : {}),
            ...(anlass.grund ? grundFuerMeldung(anlass.grund, t) : {}),
            ...erhoben,
          }
        : {}),
    };
  }

  async function anEntwicklung(text: string) {
    setLaeuft(true);
    const code = anlass.ort === "fehler" ? (anlass.fehlercode ?? "") : "";
    const ergebnis = await entwicklungMelden({ text, fassung: erhoben.appFassung.slice(0, 40), code: code.slice(0, 100) });
    setLaeuft(false);
    if (ergebnis.ok) props.gesendet();
    else setGescheitert(text);
  }

  async function absenden() {
    setLaeuft(true);
    setFehler(null);
    const ergebnis: Ergebnis<null> = await meldungSenden(eingabe(), anhaengen ? datei : null);
    setLaeuft(false);
    if (ergebnis.ok && entwicklung) await anEntwicklung(entwicklungstext(eingabe(), erhoben.appFassung));
    else if (ergebnis.ok) props.gesendet();
    else setFehler(ergebnis.code === "datei_zu_gross" || ergebnis.code === "format_unbekannt" ? t(`melden.anhang.${ergebnis.code}`) : t("fehler.allgemein"));
  }

  if (gescheitert !== null) {
    return (
      <DialogHintergrund>
        <div className="dialog schmal meldefenster" role="dialog" aria-modal="true" aria-labelledby="meldefenster-titel">
          <div className="dialog-kopf">
            <h3 id="meldefenster-titel">{t("melden.entwicklung.gescheitert")}</h3>
            <button type="button" className="symbol" onClick={props.schliessen} aria-label={t("melden.schliessen")}>
              <Icon name="close" groesse={18} />
            </button>
          </div>
          <p role="alert">{t("melden.entwicklung.gescheitert_hilfe", { adresse: URHEBER.kontakt })}</p>
          <pre className="meldefenster-text">{gescheitert}</pre>
          <div className="planung-knoepfe">
            <button type="button" className="haupt" disabled={laeuft} onClick={() => void anEntwicklung(gescheitert)}>
              {t("melden.entwicklung.nochmal")}
            </button>
            <button
              type="button"
              className="neben"
              onClick={() => {
                void navigator.clipboard.writeText(gescheitert).then(() => {
                  setKopiert(true);
                });
              }}
            >
              {t(kopiert ? "melden.entwicklung.kopiert" : "melden.entwicklung.kopieren")}
            </button>
            <a href={mailLink(gescheitert)}>{t("melden.entwicklung.mail")}</a>
          </div>
        </div>
      </DialogHintergrund>
    );
  }

  return (
    <DialogHintergrund>
      <div className="dialog schmal meldefenster" role="dialog" aria-modal="true" aria-labelledby="meldefenster-titel">
        <div className="dialog-kopf">
          <h3 id="meldefenster-titel">{t(`melden.titel.${anlass.ort}`)}</h3>
          <button type="button" className="symbol" onClick={props.schliessen} aria-label={t("melden.schliessen")}>
            <Icon name="close" groesse={18} />
          </button>
        </div>
        {kategorien.length > 0 && (
          <div className="meldefenster-frage">
            <strong>{t("melden.frage")}</strong>
            <span className="leise">{t("melden.mehrfach")}</span>
            <div className="meldefenster-kategorien">
              {kategorien.map((k) => {
                const an = gewaehlt.includes(k);
                return (
                  <button
                    key={k}
                    type="button"
                    className={an ? "chip an" : "chip"}
                    aria-pressed={an}
                    onClick={() => {
                      setGewaehlt((alt) => (an ? alt.filter((x) => x !== k) : [...alt, k]));
                    }}
                  >
                    {t(`melden.kategorie.${k}`)}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <textarea
          rows={4}
          value={freitext}
          placeholder={t("melden.freitext")}
          aria-label={t("melden.freitext")}
          onChange={(e) => {
            setFreitext(e.target.value);
          }}
        />
        <label className="haken klein">
          <input
            type="checkbox"
            checked={kontext}
            onChange={(e) => {
              setKontext(e.target.checked);
            }}
          />
          <span>
            {t("melden.kontext")}
            <span className="leise klein haken-hilfe">{t(`melden.kontext.${anlass.ort}`)}</span>
          </span>
        </label>
        {kontext && <WasMitgeht eingabe={eingabe} />}
        <label className="haken klein">
          <input
            type="checkbox"
            checked={anhaengen}
            onChange={(e) => {
              setAnhaengen(e.target.checked);
            }}
          />
          <span>
            {t("melden.anhang")}
            <span className="leise klein haken-hilfe">{t("melden.anhang.hilfe")}</span>
          </span>
        </label>
        {anhaengen && (
          <label className="dateiwahl">
            {datei ? datei.name : t("melden.anhang.waehlen")}
            <input
              type="file"
              accept=".pdf,.txt,.vtt,.srt,.md,.png,.jpg,.jpeg,.gif,.webp,.svg,image/*"
              onChange={(e) => {
                setDatei(e.target.files?.[0] ?? null);
              }}
            />
          </label>
        )}
        {leser && (
          <p className="leise klein">
            {leser.length === 0
              ? t("melden.leser_keiner")
              : t(leser.length === 1 ? "melden.leser_eins" : "melden.leser_mehr", { namen: leser.join(", ") })}
          </p>
        )}
        {entwicklungMoeglich && (
          <label className="haken klein">
            <input
              type="checkbox"
              checked={entwicklung}
              onChange={(e) => {
                setEntwicklung(e.target.checked);
              }}
            />
            <span>
              {t("melden.entwicklung")}
              <span className="leise klein haken-hilfe">{t("melden.entwicklung.hilfe", { adresse: URHEBER.kontakt })}</span>
            </span>
          </label>
        )}
        {entwicklung && <pre className="meldefenster-text">{entwicklungstext(eingabe(), erhoben.appFassung)}</pre>}
        {fehler && (
          <p className="fehler" role="alert">
            {fehler}
          </p>
        )}
        <button type="button" className="haupt" disabled={!bereit || laeuft || (anhaengen && !datei)} onClick={() => void absenden()}>
          {t("melden.absenden")}
        </button>
      </div>
    </DialogHintergrund>
  );
}

/**
 * Ticket 316, entschieden am 21.12.2026 vom Gründer: "Ansehen, was mitgeht" klappt den echten Kontext auf, den der Server
 * mit dem Häkchen speichern würde. Er wird erst beim Aufklappen geladen und speichert nichts.
 */
function WasMitgeht(props: { eingabe: () => MeldungEingabe }) {
  const t = useT();
  const [kontext, setKontext] = useState<Meldekontext | null | undefined>(undefined);
  return (
    <details
      className="meldefenster-mitgeht klein"
      onToggle={(e) => {
        if (!e.currentTarget.open || kontext !== undefined) return;
        void meldungVorschau({ ...props.eingabe(), kontextMitschicken: true }).then((ergebnis) => {
          setKontext(ergebnis.ok ? ergebnis.wert.kontext : null);
        });
      }}
    >
      <summary>{t("melden.ansehen")}</summary>
      {kontext === undefined ? (
        <p className="leise">{t("melden.ansehen_laedt")}</p>
      ) : !kontext || MELDEKONTEXT_FELDER.every((f) => kontext[f] === undefined) ? (
        <p className="leise">{t("melden.ansehen_leer")}</p>
      ) : (
        <dl className="meldungen-kontext">
          {MELDEKONTEXT_FELDER.filter((f) => kontext[f] !== undefined).map((f) => (
            <div key={f}>
              <dt>{t(`meldungen.feld.${f}`)}</dt>
              <dd>{kontext[f]}</dd>
            </div>
          ))}
        </dl>
      )}
    </details>
  );
}
