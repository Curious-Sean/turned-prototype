import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { MELDEKATEGORIEN, type Fehlergrund, type Meldekategorie } from "../shared/schemas";
import { URHEBER } from "../shared/betreiber";
import { entwicklungMelden, frischerGrund } from "./api";
import { de } from "../shared/woerterbuch/de";
import { useT } from "./sprache";
import { Icon } from "./Icon";
import { DialogHintergrund } from "./DialogHintergrund";

/** Ticket 72: wo das Fenster aufgeht. */
export type Meldeanlass =
  | { ort: "turny" | "loesung" | "feedback" }
  | { ort: "fehler"; fehlertext: string; fehlercode?: string; grund?: Fehlergrund };

// Ohne Anbieter null: Login, Erster Login und Zustimmung nachholen liegen ausserhalb.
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
 * Das Betriebssystem aus dem Browser. Chromium nennt die Plattform in `userAgentData`, die übrigen Browser nur im
 * User-Agent. Ein iPad gibt sich als Mac aus und verrät sich nur durch den Touchscreen.
 */
function betriebssystemLesen(): string {
  const ua = navigator.userAgent;
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "iPadOS";
  const [, name] = ([[/iPhone|iPod/, "iOS"], [/Android/, "Android"], [/CrOS/, "ChromeOS"], [/Windows/, "Windows"], [/Mac OS X/, "macOS"], [/Linux/, "Linux"]] as const).find(([muster]) => muster.test(ua)) ?? [];
  return name ?? (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? "unbekannt";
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
 * Hält das eine Feedback-Fenster für alle Orte. `bestaetigen` zeigt nach dem Absenden kurz "Danke, gemeldet.".
 */
export function MeldenAnbieter(props: {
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
 * Tickets 663 und 693: der Text an die Entwicklung von Turned. Nur Technisches und was die Person selbst schreibt, keine
 * Ansicht, kein Thema, keine Session und keine Lerninhalte. Immer Deutsch, wie die Meldungen.
 */
function entwicklungstext(anlass: Meldeanlass, kategorien: Meldekategorie[], freitext: string, kontext: boolean, t: ReturnType<typeof useT>): string {
  const { fehlertext, fehlercode, grund } = anlass.ort === "fehler" ? anlass : {};
  const zeilen: [string, string | false | undefined][] = [
    ["Fehler", fehlertext],
    ["Code", fehlercode],
    ["Herkunft", grund && herkunftText(grund, t)],
    ["Status", grund?.status !== undefined && String(grund.status)],
    ["Wortlaut", grund?.wortlaut.slice(0, 2000)],
    ["Fehler-ID", grund?.id],
    ["Modell", grund?.modell && [grund.quelle, grund.modell].filter(Boolean).join("/")],
    ["Betriebssystem", betriebssystemLesen()],
  ];
  return [
    freitext.trim(),
    kategorien.length > 0 && `Kategorien: ${kategorien.map((k) => de[`melden.kategorie.${k}`]).join(", ")}`,
    ...(kontext ? zeilen.map(([name, wert]) => wert && `${name}: ${wert}`) : []),
    `Fassung: ${APP_FASSUNG}`,
  ]
    .filter(Boolean)
    .join("\n");
}

const APP_FASSUNG = (import.meta.env.VITE_APP_FASSUNG as string | undefined) ?? "unbekannt";

/** Die vorbereitete E-Mail. Mailprogramme schneiden lange Links ab, der ganze Text geht über "Text kopieren". */
function mailLink(text: string): string {
  return `mailto:${URHEBER.kontakt}?subject=${encodeURIComponent("Turned-Meldung")}&body=${encodeURIComponent(text.slice(0, 1200))}`;
}

/**
 * Das Fenster wie im Screenshot des Tickets 72: Kategorien zum Anklicken, Mehrfachauswahl, Freitext freiwillig, Häkchen
 * "Kontext mitschicken" vorausgewählt, darunter genau der Text, der an die Entwicklung von Turned geht (Ticket 693).
 * Absenden ist aktiv, sobald eine Kategorie gewählt oder Text eingegeben ist. Die Seite dahinter bleibt, wie sie ist.
 */
function Meldefenster(props: { anlass: Meldeanlass; schliessen: () => void; gesendet: () => void }) {
  const t = useT();
  const { anlass } = props;
  const kategorien: readonly Meldekategorie[] = MELDEKATEGORIEN[anlass.ort];
  const [gewaehlt, setGewaehlt] = useState<Meldekategorie[]>([]);
  const [freitext, setFreitext] = useState("");
  const [kontext, setKontext] = useState(true);
  const [laeuft, setLaeuft] = useState(false);
  /** Der Text, der turned.ch nicht erreichte. */
  const [gescheitert, setGescheitert] = useState<string | null>(null);
  const [kopiert, setKopiert] = useState(false);
  const bereit = gewaehlt.length > 0 || freitext.trim() !== "";
  const text = entwicklungstext(anlass, gewaehlt, freitext, kontext, t);

  async function absenden() {
    setLaeuft(true);
    const code = anlass.ort === "fehler" && kontext ? (anlass.fehlercode ?? "") : "";
    const ergebnis = await entwicklungMelden({ text, fassung: APP_FASSUNG.slice(0, 40), code: code.slice(0, 100) });
    setLaeuft(false);
    if (ergebnis.ok) props.gesendet();
    else setGescheitert(text);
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
            <button type="button" className="haupt" disabled={laeuft} onClick={() => void absenden()}>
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
        {/* Ticket 710, gewünscht am 30.12.2026 vom Gründer: zuerst, an wen die Meldung geht. */}
        <p>{t(`melden.an.${anlass.ort}`)}</p>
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
            <span className="leise klein haken-hilfe">{t("melden.kontext.hilfe")}</span>
          </span>
        </label>
        <p className="leise klein">{t("melden.entwicklung", { adresse: URHEBER.kontakt })}</p>
        <pre className="meldefenster-text">{text}</pre>
        <button type="button" className="haupt" disabled={!bereit || laeuft} onClick={() => void absenden()}>
          {t("melden.absenden")}
        </button>
      </div>
    </DialogHintergrund>
  );
}
