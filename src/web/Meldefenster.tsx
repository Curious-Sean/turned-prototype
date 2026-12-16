import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { MELDEKATEGORIEN, type Meldekategorie, type MeldungEingabe } from "../shared/schemas";
import { meldungSenden } from "./api";
import { useT } from "./sprache";
import { Icon } from "./Icon";

/**
 * Ticket 72: Wo das Fenster aufgeht und worauf sich die Meldung bezieht. Den Wortlaut einer Nachricht oder eines Versuchs
 * kopiert der Server selbst, nur wenn das Häkchen gesetzt ist. Die ID speichert er nicht.
 */
export type Meldeanlass =
  | { ort: "turny"; nachrichtId: string }
  | { ort: "loesung"; versuchId: string }
  | { ort: "feedback" }
  | { ort: "fehler"; fehlertext: string; fehlercode?: string };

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
 * Eine Fehlermeldung der Oberfläche mit dem Knopf "Melden" (Ticket 72). Den Knopf gibt es nur nach der Anmeldung, also
 * innerhalb des Anbieters, entschieden am 15.12.2026 vom Gründer (04-oberflaeche.md, Feedback). Und nur bei Störungen:
 * `meldbar={false}` für Hinweise, die die Person selbst behebt oder die einen bekannten Zustand nennen, etwa ein fehlendes
 * Pflichtfeld oder das Kostenlimit (KI-Entscheid, Ticket 72). `children` stehen zwischen Text und Knopf, etwa ein Knopf
 * "Erneut versuchen".
 */
export function Fehlermeldung(props: {
  text: string;
  code?: string | undefined;
  als?: "p" | "span" | "div";
  klasse?: string;
  meldbar?: boolean;
  children?: ReactNode;
}) {
  const Element = props.als ?? "p";
  return (
    <Element className={props.klasse ? `fehler ${props.klasse}` : "fehler"} role="alert">
      {props.text}
      {props.children}
      {props.meldbar !== false && (
        <>
          {" "}
          <MeldenKnopf fehlertext={props.text} fehlercode={props.code} />
        </>
      )}
    </Element>
  );
}

/** Der Knopf "Melden" einer Störung. Öffnet das Feedback-Fenster mit dem Ort `fehler`. Ausserhalb des Anbieters nichts. */
export function MeldenKnopf(props: { fehlertext: string; fehlercode?: string | undefined }) {
  const t = useT();
  const oeffnen = useContext(MeldenKontext);
  if (!oeffnen) return null;
  return (
    <button
      type="button"
      className="link fehler-melden"
      onClick={() => {
        oeffnen({ ort: "fehler", fehlertext: props.fehlertext, ...(props.fehlercode ? { fehlercode: props.fehlercode } : {}) });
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
export function MeldenAnbieter(props: { ansicht: string; bestaetigen: (text: string) => void; children: ReactNode }) {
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
 * Das Fenster wie im Screenshot des Tickets: Kategorien zum Anklicken, Mehrfachauswahl, Freitext freiwillig, Häkchen
 * "Kontext mitschicken" vorausgewählt mit einer Zeile, was mitgeht, und "Absenden". Absenden ist aktiv, sobald eine
 * Kategorie gewählt oder Text eingegeben ist. Die Seite dahinter bleibt, wie sie ist.
 */
function Meldefenster(props: { anlass: Meldeanlass; ansicht: string; schliessen: () => void; gesendet: () => void }) {
  const t = useT();
  const { anlass } = props;
  const kategorien: readonly Meldekategorie[] = MELDEKATEGORIEN[anlass.ort];
  const [gewaehlt, setGewaehlt] = useState<Meldekategorie[]>([]);
  const [freitext, setFreitext] = useState("");
  const [kontext, setKontext] = useState(true);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(false);
  const bereit = gewaehlt.length > 0 || freitext.trim() !== "";

  async function absenden() {
    setLaeuft(true);
    setFehler(false);
    const eingabe: MeldungEingabe = {
      ort: anlass.ort,
      kategorien: gewaehlt,
      freitext,
      kontextMitschicken: kontext,
      ...(anlass.ort === "turny" ? { nachrichtId: anlass.nachrichtId } : {}),
      ...(anlass.ort === "loesung" ? { versuchId: anlass.versuchId } : {}),
      ...(anlass.ort === "feedback" || anlass.ort === "fehler" ? { ansicht: props.ansicht } : {}),
      ...(anlass.ort === "fehler"
        ? { fehlertext: anlass.fehlertext, ...(anlass.fehlercode ? { fehlercode: anlass.fehlercode } : {}) }
        : {}),
    };
    const ergebnis = await meldungSenden(eingabe);
    setLaeuft(false);
    if (ergebnis.ok) props.gesendet();
    else setFehler(true);
  }

  return (
    <div className="dialog-hintergrund">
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
        <p className="leise klein">{t("melden.anonym")}</p>
        {fehler && (
          <p className="fehler" role="alert">
            {t("fehler.allgemein")}
          </p>
        )}
        <button type="button" className="haupt" disabled={!bereit || laeuft} onClick={() => void absenden()}>
          {t("melden.absenden")}
        </button>
      </div>
    </div>
  );
}
