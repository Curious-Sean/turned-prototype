import { createContext, useContext, useEffect, useRef, useState } from "react";
import { quellenartSchema, type Fehlergrund, type Kontext, type Quellenart, type Suchdienst, type Websuche } from "../shared/schemas";
import { Fehlermeldung } from "./Meldefenster";
import type { Ergebnis } from "./api";
import { kontextAendern, kontextLaden, webfundAnlegen, websucheSuchen, websucheVorschlagen } from "./api";
import { NACHSCHAUEN_MS } from "./Dokumente";
import { Icon } from "./Icon";
import { EinstellungenOeffnenKontext, useEinstellungen } from "./Einstellungen";
import { useT } from "./sprache";

// Ticket 303, entschieden am 21.12.2026 vom Gründer: "Externe Evidenz suchen" wie im Mockup, mit "Was suchst du?",
// "Welche Quellen?", "Andere Datenbank" und "Als Quelle hinzufügen". Es steht nicht als eigener Knopf in der
// Quellenauswahl wie im Mockup, sondern aufklappbar im Fenster "Dokument hinzufügen" (Ausnahme vom Mockup, Wunsch des
// Gründers). Die Karte "Widerspruch im Material" und die Bitte um eine Websuche im Chat öffnen dasselbe Fenster schon
// aufgeklappt und ausgefüllt. Turny sucht nie selbst: Gesucht wird erst mit "Suchen".

/** Ticket 303: womit das Fenster aufgeht. Ohne Vorgabe ist "Externe Evidenz suchen" zugeklappt. */
export interface EvidenzVorgabe {
  /** Steht unter "Was suchst du?", etwa der Text der Bitte im Chat. */
  frage?: string;
  /** Ein Widerspruch im Material: Turny schreibt daraus die Frage und wählt Quellenarten vor. */
  widerspruch?: { paar: string; vorschlag: string; stellen: string[] };
}

/** Ticket 303: öffnet "Dokument hinzufügen" mit aufgeklapptem "Externe Evidenz suchen". Das Gespräch stellt es bereit. */
export const EvidenzKontext = createContext<((vorgabe: EvidenzVorgabe) => void) | null>(null);

export function useEvidenzOeffnen(): ((vorgabe: EvidenzVorgabe) => void) | null {
  return useContext(EvidenzKontext);
}

/** Ticket 291: Name des Suchdienstes, wie die Person ihn liest. */
const SUCHDIENSTNAME: Record<Suchdienst, string> = { tavily: "Tavily" };

/**
 * Quellenarten, die die Suche auf ihre Website einschränkt. Nur diese nennt "Sucht …", die übrigen filtern nicht.
 * "Leitlinien & Behörden" nur mit Websites in den Einstellungen (Ticket 305).
 */
const MIT_WEBSITE: readonly Quellenart[] = ["pubmed", "cochrane", "statista"];

/** Der Text zu einem Fehler der Websuche, wie an der Karte aus Ticket 291. */
function fehlertext(ergebnis: Extract<Ergebnis<unknown>, { ok: false }>, t: ReturnType<typeof useT>): string {
  // Ticket 333: Mit Grund steht die Meldung des Suchdienstes darunter, nicht im ersten Satz.
  if (ergebnis.code === "websuche_fehler" && ergebnis.meldung && !ergebnis.grund) return t("websuche.fehler_grund", { grund: ergebnis.meldung });
  return t(
    ergebnis.code === "keine_websuche"
      ? "websuche.keine"
      : ergebnis.code === "kostenlimit_erreicht"
        ? "websuche.kostenlimit"
        : ergebnis.code === "kein_schluessel"
          ? "websuche.kein_modell"
          : "websuche.fehler",
  );
}

type Stand =
  | { art: "zu" }
  | { art: "formular" }
  | { art: "sucht" }
  | { art: "gefunden"; wert: Websuche };

/**
 * Der aufklappbare Teil "Externe Evidenz suchen" unter dem Band von "Dokument hinzufügen". Ein Fund wird mit "Als Quelle
 * hinzufügen" ein Dokument der Session unter "Von dir hinzugefügt", sobald es eingelesen ist.
 */
export function ExterneEvidenz(props: {
  sessionId: string;
  vorgabe: EvidenzVorgabe | undefined;
  geaendert: (k: Kontext) => void;
  melden: (text: string, stoerung?: boolean) => void;
}) {
  const t = useT();
  const { vorgabe, sessionId, melden } = props;
  const { leitlinienWebsites } = useEinstellungen();
  const einstellungenOeffnen = useContext(EinstellungenOeffnenKontext);
  const [stand, setStand] = useState<Stand>(vorgabe ? { art: "formular" } : { art: "zu" });
  const [frage, setFrage] = useState(vorgabe?.frage ?? "");
  const [quellen, setQuellen] = useState<Quellenart[]>([]);
  const [andere, setAndere] = useState("");
  const [fehler, setFehler] = useState<{ text: string; grund?: Fehlergrund; stoerung: boolean } | null>(null);
  /** Turny schreibt die Frage zum Widerspruch noch. */
  const [schreibt, setSchreibt] = useState(vorgabe?.widerspruch !== undefined);
  /** Adressen, die die Session schon als Quelle hat oder die gerade dazukommen. */
  const [drin, setDrin] = useState<ReadonlySet<string>>(new Set());
  const getippt = useRef(false);

  useEffect(() => {
    void kontextLaden(sessionId).then((e) => {
      if (e.ok) setDrin(new Set(e.wert.dokumente.flatMap((d) => (d.webadresse ? [d.webadresse] : []))));
    });
  }, [sessionId]);

  // Am Widerspruch schreibt das günstige Modell die Frage. Scheitert das, steht Turnys Vorschlag im Feld.
  const widerspruch = vorgabe?.widerspruch;
  useEffect(() => {
    if (!widerspruch) return;
    let aktiv = true;
    void websucheVorschlagen(widerspruch.stellen, widerspruch.vorschlag, sessionId).then((e) => {
      if (!aktiv) return;
      setSchreibt(false);
      if (getippt.current) return;
      if (e.ok) {
        setFrage(e.wert.frage);
        setQuellen(e.wert.quellen);
      } else setFrage(widerspruch.vorschlag);
    });
    return () => {
      aktiv = false;
    };
  }, [widerspruch, sessionId]);

  async function suchen() {
    if (frage.trim() === "") {
      melden(t("evidenz.leer"));
      return;
    }
    setFehler(null);
    setStand({ art: "sucht" });
    const ergebnis = await websucheSuchen({ frage: frage.trim(), quellen, andere: andere.trim(), sessionId });
    if (ergebnis.ok) setStand({ art: "gefunden", wert: ergebnis.wert });
    else {
      // Ticket 333: Kein Suchdienst, kein Modell und das Kostenlimit sind bekannte Zustände, kein Grund und kein "Melden".
      const stoerung = !["keine_websuche", "kein_schluessel", "kostenlimit_erreicht"].includes(ergebnis.code ?? "");
      setFehler({ text: fehlertext(ergebnis, t), ...(ergebnis.grund ? { grund: ergebnis.grund } : {}), stoerung });
      setStand({ art: "formular" });
    }
  }

  async function hinzufuegen(wert: Websuche, q: Websuche["quellen"][number]) {
    setDrin((alt) => new Set([...alt, q.url]));
    const angelegt = await webfundAnlegen(sessionId, { ...q, anfrage: wert.anfrage, dienst: wert.dienst });
    if (!angelegt.ok) {
      setDrin((alt) => new Set([...alt].filter((u) => u !== q.url)));
      melden(t("kontext.auswahl.fehler", { name: q.titel }), true);
      return;
    }
    melden(t("evidenz.hinzugefuegt", { name: q.titel }));
    // Erst eingelesen kommt das Dokument in die Session. Bis dahin lehnt der Server ab, dann fragt es wieder.
    const aufnehmen = (): void => {
      void kontextAendern(sessionId, { art: "dokument", id: angelegt.wert.dokumentId, zustand: "an" }).then((e) => {
        if (e.ok) props.geaendert(e.wert);
        else if (e.code === "material_wird_eingelesen") window.setTimeout(aufnehmen, NACHSCHAUEN_MS);
        else melden(t("kontext.auswahl.fehler", { name: q.titel }), true);
      });
    };
    aufnehmen();
  }

  if (stand.art === "zu") {
    return (
      <div className="evidenz">
        <button
          type="button"
          className="evidenz-aufklappen"
          aria-expanded={false}
          title={t("evidenz.aufklappen")}
          onClick={() => {
            setStand({ art: "formular" });
          }}
        >
          <Icon name="travel_explore" groesse={17} />
          {t("schritt.externe_evidenz")}
          <Icon name="expand_more" groesse={17} />
        </button>
      </div>
    );
  }

  const filtert = (q: Quellenart) => MIT_WEBSITE.includes(q) || (q === "leitlinien" && leitlinienWebsites.length > 0);
  const mitWebsite = quellen.filter(filtert).map((q) => t(`evidenz.quelle.${q}`));
  /** Ticket 305: "Leitlinien & Behörden" gewählt, aber keine Website eingetragen. */
  const ohneLeitlinien = quellen.includes("leitlinien") && leitlinienWebsites.length === 0;
  const wo = [...mitWebsite, ...(andere.trim() === "" ? [] : [andere.trim()])];

  return (
    <div className="evidenz">
      {stand.art === "formular" && (
        <section className="evidenz-formular" aria-label={t("schritt.externe_evidenz")}>
          <div className="evidenz-kopf">
            <Icon name="travel_explore" groesse={18} />
            <span className="wachsen">{t("schritt.externe_evidenz")}</span>
            <button
              type="button"
              className="symbol"
              title={t("evidenz.schliessen")}
              aria-label={t("evidenz.schliessen")}
              onClick={() => {
                setStand({ art: "zu" });
              }}
            >
              <Icon name="close" groesse={17} />
            </button>
          </div>
          {widerspruch && (
            <div className="evidenz-widerspruch">
              <Icon name="lightbulb" groesse={17} />
              <span>
                <span className="evidenz-paar">{t("evidenz.widerspruch", { paar: widerspruch.paar })}</span>
                {widerspruch.vorschlag !== "" && <span>{t("evidenz.vorschlag", { text: widerspruch.vorschlag })}</span>}
              </span>
            </div>
          )}
          <label className="evidenz-feld">
            <span>{t("evidenz.frage")}</span>
            <textarea
              value={frage}
              placeholder={schreibt ? t("evidenz.frage.laeuft") : t("evidenz.frage.platzhalter")}
              autoFocus
              onChange={(e) => {
                getippt.current = true;
                setFrage(e.target.value);
              }}
            />
          </label>
          <div className="evidenz-feld" role="group" aria-label={t("evidenz.quellen")}>
            <span>{t("evidenz.quellen")}</span>
            <div className="evidenz-arten">
              {quellenartSchema.options.map((q) => {
                const an = quellen.includes(q);
                return (
                  <button
                    key={q}
                    type="button"
                    className="evidenz-art"
                    aria-pressed={an}
                    onClick={() => {
                      getippt.current = true;
                      setQuellen(an ? quellen.filter((x) => x !== q) : [...quellen, q]);
                    }}
                  >
                    {t(`evidenz.quelle.${q}`)}
                  </button>
                );
              })}
            </div>
            {ohneLeitlinien && (
              <span className="klein leise">
                {t("evidenz.leitlinien_ohne")}
                {einstellungenOeffnen && (
                  <>
                    {" "}
                    <button
                      type="button"
                      className="link"
                      onClick={() => {
                        einstellungenOeffnen({ bereich: "lernen", anker: "einstellungen-evidenz" });
                      }}
                    >
                      {t("evidenz.leitlinien_eintragen")}
                    </button>
                  </>
                )}
              </span>
            )}
            <input
              value={andere}
              placeholder={t("evidenz.andere.platzhalter")}
              aria-label={t("evidenz.andere.platzhalter")}
              maxLength={200}
              onChange={(e) => {
                setAndere(e.target.value);
              }}
            />
          </div>
          {fehler && <Fehlermeldung als="span" klasse="klein" text={fehler.text} grund={fehler.grund} meldbar={fehler.stoerung} />}
          <div className="evidenz-knoepfe">
            <button
              type="button"
              className="neben"
              onClick={() => {
                setStand({ art: "zu" });
              }}
            >
              {t("evidenz.abbrechen")}
            </button>
            <button type="button" className="haupt" onClick={() => void suchen()}>
              <Icon name="search" groesse={16} />
              {t("evidenz.suchen")}
            </button>
          </div>
        </section>
      )}
      {stand.art === "sucht" && (
        <div className="evidenz-sucht" role="status">
          <span className="evidenz-puls" />
          {t("evidenz.sucht", { wo: wo.length > 0 ? wo.join(", ") : t("evidenz.sucht.web") })}
        </div>
      )}
      {stand.art === "gefunden" && (
        <Funde
          wert={stand.wert}
          drin={drin}
          hinzufuegen={(q) => void hinzufuegen(stand.wert, q)}
          schliessen={() => {
            setStand({ art: "zu" });
          }}
        />
      )}
    </div>
  );
}

/** "Gefunden im Netz" wie im Mockup: Was die Session schon hat, fehlt in der Liste. */
function Funde(props: {
  wert: Websuche;
  drin: ReadonlySet<string>;
  hinzufuegen: (q: Websuche["quellen"][number]) => void;
  schliessen: () => void;
}) {
  const t = useT();
  const offen = props.wert.quellen.filter((q) => !props.drin.has(q.url));
  return (
    <section className="evidenz-funde" aria-label={t("evidenz.gefunden")}>
      <div className="evidenz-kopf">
        <span className="wachsen">{t("evidenz.gefunden")}</span>
        <button type="button" className="symbol" title={t("evidenz.schliessen")} aria-label={t("evidenz.schliessen")} onClick={props.schliessen}>
          <Icon name="close" groesse={16} />
        </button>
      </div>
      {props.wert.quellen.length === 0 ? (
        <span className="klein">{t("websuche.nichts")}</span>
      ) : offen.length === 0 ? (
        <span className="klein">{t("evidenz.alle_drin")}</span>
      ) : (
        offen.map((q) => (
          <div key={q.url} className="evidenz-fund">
            <span className="wachsen">
              <a href={q.url} target="_blank" rel="noopener noreferrer">
                {q.titel}
              </a>
              <span className="websuche-ort">{new URL(q.url).hostname}</span>
              {q.auszug !== "" && <span className="websuche-auszug">{q.auszug}</span>}
            </span>
            <button
              type="button"
              className="evidenz-hinzu"
              title={t("evidenz.hinzufuegen")}
              aria-label={`${t("evidenz.hinzufuegen")}: ${q.titel}`}
              onClick={() => {
                props.hinzufuegen(q);
              }}
            >
              <Icon name="add_circle" groesse={21} />
            </button>
          </div>
        ))
      )}
      <span className="klein leise">{t("websuche.hinweis", { dienst: SUCHDIENSTNAME[props.wert.dienst], anfrage: props.wert.anfrage })}</span>
    </section>
  );
}
