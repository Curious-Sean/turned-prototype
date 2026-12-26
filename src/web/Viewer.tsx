import {
  useCallback,
  useEffect,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { kontextAendern, notizAnlegen, notizenLaden } from "./api";
import { Kontextschalter } from "./Kontextschalter";
import {
  Quellansicht,
  type Fundstelle,
  type Gezeigt,
  type Sprungziel,
} from "./Dokumentansicht";
import { useLeistensuche } from "./Leistensuche";
import { useEinstellungen } from "./Einstellungen";
import { Fehlermeldung } from "./Meldefenster";
import { DokumentnameKontext } from "./Anstreichen";
import { Mitschriftbereich } from "./Mitschrift";
import { Notizansicht } from "./Notizansicht";
import { useT } from "./sprache";
import type {
  Kontext,
  KontextAendern,
  LinkZiele,
  NotizKurz,
} from "../shared/schemas";
import type { ZielLink } from "../shared/notiz-links";
import { Icon } from "./Icon";
import { useEscape } from "./escape";

/** Die drei Abschnitte der Übersicht. */
type Abschnittname = "mitschriften" | "quellen" | "notizen";

/** Unter diesem Schlüssel plus Session-Id merkt sich der Browser, welche Abschnitte eingeklappt sind (Ticket 244). */
const ZU_SPEICHER = "turned.viewer.zu.";

function eingeklapptLesen(sessionId: string): Abschnittname[] {
  try {
    const wert: unknown = JSON.parse(
      localStorage.getItem(ZU_SPEICHER + sessionId) ?? "[]",
    );
    return Array.isArray(wert)
      ? wert.filter(
          (a): a is Abschnittname =>
            a === "mitschriften" || a === "quellen" || a === "notizen",
        )
      : [];
  } catch {
    return [];
  }
}

/** Welche Abschnitte der Übersicht eingeklappt sind. Der Zustand bleibt je Session erhalten, auch nach dem Neuladen. */
function useEingeklappt(sessionId: string) {
  const [zu, setZu] = useState(() => eingeklapptLesen(sessionId));
  const umschalten = (a: Abschnittname) => {
    const neu = zu.includes(a) ? zu.filter((x) => x !== a) : [...zu, a];
    if (neu.length > 0)
      localStorage.setItem(ZU_SPEICHER + sessionId, JSON.stringify(neu));
    else localStorage.removeItem(ZU_SPEICHER + sessionId);
    setZu(neu);
  };
  return { zu, umschalten };
}

/** Ein Dokument an einer Stelle. `schluessel` wechselt mit jedem neuen Ziel, etwa einem neuen Beleg. */
export interface Ansicht {
  dokument: Gezeigt;
  ziel: Sprungziel;
  fundstelle?: Fundstelle;
  schluessel: string;
}

/** Was der Viewer im ganzen Feld zeigt: die Mitschrift der Session, ein Dokument an einer Stelle oder eine eigene Notiz. */
export type ViewerEintrag =
  | { art: "mitschrift" }
  | { art: "dokument"; ansicht: Ansicht }
  | { art: "notiz"; id: string };

/** So viele andere Einträge bietet die Kopfzeile zum direkten Wechsel an. */
const ZULETZT = 3;

function gleich(a: ViewerEintrag, b: ViewerEintrag): boolean {
  if (a.art === "mitschrift" || b.art === "mitschrift") return a.art === b.art;
  if (a.art === "dokument")
    return (
      b.art === "dokument" && a.ansicht.dokument.id === b.ansicht.dokument.id
    );
  return b.art === "notiz" && a.id === b.id;
}

/**
 * Der Zustand des Viewers, gehalten von der Session, damit Belege, "In der Mitschrift" und "Öffnen" unter Inhalte ihn
 * am richtigen Eintrag öffnen. `offen` null: die Übersicht. `zuletzt`: die zuletzt geöffneten Einträge, der neueste
 * zuerst, nur solange die Session offen ist.
 */
export function useViewer(start: ViewerEintrag | null = null) {
  const [offen, setOffen] = useState<ViewerEintrag | null>(start);
  const [zuletzt, setZuletzt] = useState<ViewerEintrag[]>(start ? [start] : []);
  const oeffnen = useCallback((eintrag: ViewerEintrag) => {
    setOffen(eintrag);
    setZuletzt((alt) =>
      [eintrag, ...alt.filter((e) => !gleich(e, eintrag))].slice(
        0,
        ZULETZT + 1,
      ),
    );
  }, []);
  /** Ticket 219: Der offene Eintrag liegt über der ganzen Session. Die Übersicht kennt kein Vollbild. */
  const [vollbild, setVollbild] = useState(false);
  const zurUebersicht = useCallback(() => {
    setOffen(null);
    setVollbild(false);
  }, []);
  return { offen, zuletzt, oeffnen, zurUebersicht, vollbild, setVollbild };
}

export type ViewerZustand = ReturnType<typeof useViewer>;

/**
 * Der Reiter "Viewer" der Session, Ticket 217 (04-oberflaeche.md, "Seitenbereiche"). Er ersetzt die Reiter
 * "Mitschrift", "Dokumente" und "Notizen". Die Übersicht zeigt drei einklappbare Abschnitte untereinander, je mit Anzahl
 * und einem Plus (Ticket 244): "Mitschriften", "Quellen" und "Notizen in der Session". Ein Klick öffnet den Eintrag im
 * ganzen Feld. Die Kopfzeile darüber nennt ihn, führt zurück zur Übersicht und bietet die zuletzt geöffneten Einträge
 * zum direkten Wechsel.
 */
export function Viewer(props: {
  sessionId: string;
  zustand: ViewerZustand;
  kontext: Kontext | null;
  geaendert: (k: Kontext) => void;
  /** Alles für die Mitschrift der Session, wie `Mitschriftbereich` es braucht. */
  mitschrift: ComponentProps<typeof Mitschriftbereich>;
}) {
  const t = useT();
  const { offen, zuletzt, oeffnen, zurUebersicht, vollbild, setVollbild } =
    props.zustand;
  const [notizen, setNotizen] = useState<NotizKurz[]>([]);
  const [meldung, setMeldung] = useState<string | null>(null);
  /** Ticket 413: der Satz zu einem Dokument, das ein Link in einer Notiz geöffnet hat. Er gilt für diese eine Öffnung. */
  const [hinweis, setHinweis] = useState<{
    schluessel: string;
    text: string;
  } | null>(null);
  const offeneNotiz = offen?.art === "notiz" ? offen.id : null;

  // Neu bei jedem Wechsel der Notiz: Eine verlassene Notiz ohne Titel heisst danach "Unbenannt" (Ticket 153).
  useEffect(() => {
    let aktuell = true;
    void notizenLaden().then((e) => {
      if (aktuell && e.ok) setNotizen(e.wert);
    });
    return () => {
      aktuell = false;
    };
  }, [offeneNotiz]);

  // Ticket 219: Escape verlässt das Vollbild.
  const imVollbild = vollbild && offen !== null;
  useEscape(imVollbild, () => {
    setVollbild(false);
  });

  const titelGeaendert = useCallback(
    (titel: string) => {
      setNotizen((alt) =>
        alt.map((n) => (n.id === offeneNotiz ? { ...n, titel } : n)),
      );
    },
    [offeneNotiz],
  );

  const name = (e: ViewerEintrag): string => {
    if (e.art === "mitschrift") return t("viewer.mitschrift_eintrag");
    if (e.art === "dokument") return e.ansicht.dokument.dateiname;
    const titel =
      notizen.find((n) => n.id === e.id)?.titel ??
      props.kontext?.notizen.find((n) => n.id === e.id)?.titel;
    return titel || t("kontext.notiz_ohne_titel");
  };

  /**
   * Ticket 413: Ein Link auf eine Dokumentseite oder Markierung in einer Notiz öffnet das Dokument hier im Viewer. Liegt
   * es noch nicht in der Session, nimmt der Klick es eingeschaltet auf, wie "Zur Session hinzufügen" (Ticket 200). Liegt es
   * schon darin, bleibt sein Zustand. Darf die Session es nicht lesen, öffnet es sich nur zum Ansehen.
   */
  async function zielOeffnen(link: ZielLink, ziele: LinkZiele) {
    if (link.art !== "dokumentseite" && link.art !== "markierung") return;
    const markierung =
      link.art === "markierung"
        ? ziele.markierungen.find((x) => x.id === link.zielId)
        : undefined;
    const d = ziele.dokumente.find(
      (x) => x.id === (markierung ? markierung.dokumentId : link.zielId),
    );
    if (!d || (link.art === "markierung" && !markierung)) return;
    const seite = markierung ? markierung.seite : link.seite;
    const schluessel = `${d.id}-link-${String(Date.now())}`;
    setMeldung(null);
    setHinweis(null);
    let text: string | null = null;
    if (!props.kontext?.dokumente.some((x) => x.id === d.id)) {
      const e = await kontextAendern(props.sessionId, {
        art: "dokument",
        id: d.id,
        zustand: "an",
      });
      if (e.ok) {
        props.geaendert(e.wert);
        text = t("viewer.link.aufgenommen", { datei: d.dateiname });
      } else text = t("viewer.link.nur_ansehen", { datei: d.dateiname });
    }
    oeffnen({
      art: "dokument",
      ansicht: {
        dokument: { id: d.id, dateiname: d.dateiname, art: "pdf" },
        ziel: { seite },
        schluessel,
      },
    });
    if (text) setHinweis({ schluessel, text });
  }

  function notizOeffnen(id: string) {
    setMeldung(null);
    oeffnen({ art: "notiz", id });
  }

  /** Ticket 244: Das Plus legt eine Notiz in dieser Session an. Sie liegt damit im Viewer, und Turny liest sie mit. */
  async function neueNotiz() {
    const e = await notizAnlegen();
    if (!e.ok) {
      setMeldung(t("fehler.allgemein"));
      return;
    }
    const k = await kontextAendern(props.sessionId, {
      art: "notiz",
      id: e.wert.id,
      zustand: "an",
    });
    if (k.ok) props.geaendert(k.wert);
    notizOeffnen(e.wert.id);
    if (!k.ok) setMeldung(t("notizen.reiter.fehler"));
  }

  if (offen === null) {
    return (
      <Uebersicht
        sessionId={props.sessionId}
        kontext={props.kontext}
        geaendert={props.geaendert}
        mitschriftLesen={props.mitschrift.lesen}
        oeffnen={oeffnen}
        notizOeffnen={notizOeffnen}
        notiztitel={(id) => notizen.find((n) => n.id === id)?.titel}
        neueNotiz={() => void neueNotiz()}
        meldung={meldung}
      />
    );
  }

  const andere = zuletzt.filter((e) => !gleich(e, offen)).slice(0, ZULETZT);
  // Ticket 372: Der Schalter steht nur in der Zeile der Übersicht. Ist er aus, trägt der geöffnete Eintrag daneben das Kreuz.
  // Die Mitschrift der Session lässt sich nicht entfernen.
  const eintrag =
    offen.art === "dokument"
      ? props.kontext?.dokumente.find((d) => d.id === offen.ansicht.dokument.id)
      : offen.art === "notiz"
        ? props.kontext?.notizen.find((n) => n.id === offen.id)
        : undefined;
  const ausgeschaltet = eintrag !== undefined && !eintrag.an;
  return (
    <div
      className={`viewer-reiter${vollbild ? " vollbild" : ""}`}
      role="tabpanel"
      aria-label={t("schritt.reiter.viewer")}
    >
      <div className="viewer-kopf">
        <button
          type="button"
          className="viewer-zurueck"
          title={t("viewer.zur_uebersicht")}
          aria-label={t("viewer.zur_uebersicht")}
          onClick={() => {
            setHinweis(null);
            zurUebersicht();
          }}
        >
          <Icon name="arrow_back" groesse={20} />
        </button>
        <h3 className="viewer-titel">{name(offen)}</h3>
        {ausgeschaltet && offen.art !== "mitschrift" && (
          <Entfernen
            name={name(offen)}
            entfernen={() => {
              const id =
                offen.art === "dokument" ? offen.ansicht.dokument.id : offen.id;
              void kontextAendern(props.sessionId, {
                art: offen.art,
                id,
                zustand: "entfernt",
              }).then((k) => {
                if (!k.ok) {
                  setMeldung(t("fehler.allgemein"));
                  return;
                }
                props.geaendert(k.wert);
                zurUebersicht();
              });
            }}
          />
        )}
        {andere.length > 0 && (
          <div
            className="viewer-zuletzt"
            role="group"
            aria-label={t("viewer.zuletzt")}
            title={t("viewer.zuletzt")}
          >
            {andere.map((e) => (
              <button
                key={
                  e.art === "mitschrift"
                    ? "mitschrift"
                    : e.art === "dokument"
                      ? e.ansicht.dokument.id
                      : e.id
                }
                type="button"
                className="viewer-wechsel"
                onClick={() => {
                  setMeldung(null);
                  setHinweis(null);
                  oeffnen(e);
                }}
              >
                {name(e)}
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          className="viewer-zurueck"
          title={t(vollbild ? "viewer.vollbild_verlassen" : "viewer.vollbild")}
          aria-label={t(
            vollbild ? "viewer.vollbild_verlassen" : "viewer.vollbild",
          )}
          aria-pressed={vollbild}
          onClick={() => {
            setVollbild(!vollbild);
          }}
        >
          <Icon
            name={vollbild ? "close_fullscreen" : "open_in_full"}
            groesse={20}
          />
        </button>
      </div>
      {offen.art === "mitschrift" ? (
        <div
          className="viewer-eintrag mitschrift-reiter"
          data-anstreichbar="mitschrift"
        >
          <Mitschriftbereich {...props.mitschrift} />
        </div>
      ) : offen.art === "dokument" ? (
        <div className="viewer-eintrag quelle">
          {hinweis?.schluessel === offen.ansicht.schluessel && (
            <p className="klein leise viewer-hinweis" role="status">
              {hinweis.text}
            </p>
          )}
          <DokumentnameKontext value={name(offen)}>
            <Quellansicht
              key={offen.ansicht.schluessel}
              dokument={offen.ansicht.dokument}
              ziel={offen.ansicht.ziel}
              {...(offen.ansicht.fundstelle
                ? { fundstelle: offen.ansicht.fundstelle }
                : {})}
            />
          </DokumentnameKontext>
        </div>
      ) : (
        <Notizeintrag
          key={offen.id}
          id={offen.id}
          sessionId={props.sessionId}
          kontext={props.kontext}
          geaendert={props.geaendert}
          meldung={meldung}
          melden={setMeldung}
          titelGeaendert={titelGeaendert}
          notizOeffnen={notizOeffnen}
          zielOeffnen={(link, ziele) => void zielOeffnen(link, ziele)}
          name={name(offen)}
        />
      )}
    </div>
  );
}

/**
 * Ein Abschnitt der Übersicht, Ticket 244: Die Überschrift klappt ihn ein und aus und nennt die Anzahl seiner Einträge,
 * daneben steht ein dezentes Plus mit Tooltip.
 */
function Abschnitt(props: {
  name: string;
  anzahl: number;
  zu: boolean;
  umschalten: () => void;
  plus: { name: string; klick: () => void } | null;
  children: ReactNode;
}) {
  return (
    <section className="dokumente-liste" aria-label={props.name}>
      <div className="abschnitt-kopf">
        <h3 className="dokumente-kopf">
          <button
            type="button"
            className="abschnitt-klappen"
            aria-expanded={!props.zu}
            onClick={props.umschalten}
          >
            <Icon
              name={props.zu ? "chevron_right" : "expand_more"}
              groesse={18}
            />
            {props.name}{" "}
            <span className="abschnitt-anzahl">{props.anzahl}</span>
          </button>
        </h3>
        {props.plus && (
          <button
            type="button"
            className="leise-symbol abschnitt-plus"
            title={props.plus.name}
            aria-label={props.plus.name}
            onClick={props.plus.klick}
          >
            <Icon name="add" groesse={20} />
          </button>
        )}
      </div>
      {!props.zu && props.children}
    </section>
  );
}

/**
 * Eine Zeile der Übersicht, Ticket 244 (03-lernablauf.md, "Kontext abwählen"). Im Standard liest Turny, was im Viewer
 * liegt: Die Zeile zeigt nur das Kreuz, das den Eintrag nach einer Warnung aus der Session nimmt. Den Schalter zeigt sie
 * mit der Einstellung "Kontext getrennt bestimmen" und immer, solange der Eintrag ausgeschaltet ist: So bleibt in einer
 * älteren Session aus, was aus war. `oeffnen` fehlt bei Einträgen, die der Viewer nicht zeigen kann.
 */
export function Zeile(props: {
  name: string;
  an: boolean;
  /** Ticket 256: der Grund hinter dem Namen, die Farbe der Fundstellen des Dokuments. */
  grund?: string;
  getrennt: boolean;
  /** Ticket 303: Ein Fund aus "Externe Evidenz suchen" zeigt das Symbol der Webquelle, es öffnet die Seite. */
  webadresse?: string | null;
  oeffnen?: () => void;
  schalten: (an: boolean) => void;
  entfernen: () => void;
}) {
  const t = useT();
  return (
    <div className={`dokumente-zeile${props.an ? "" : " aus"}`}>
      {props.oeffnen ? (
        <button
          type="button"
          className="dokumente-name"
          onClick={props.oeffnen}
        >
          <Name name={props.name} grund={props.grund} />
        </button>
      ) : (
        <span className="dokumente-name">
          <Name name={props.name} grund={props.grund} />
        </span>
      )}
      {props.webadresse && (
        <a
          className="leise-symbol"
          href={props.webadresse}
          target="_blank"
          rel="noopener noreferrer"
          title={t("evidenz.webquelle")}
        >
          <Icon name="public" groesse={17} />
        </a>
      )}
      {(props.getrennt || !props.an) && (
        <Kontextschalter
          an={props.an}
          name={props.name}
          setzen={props.schalten}
        />
      )}
      <Entfernen name={props.name} entfernen={props.entfernen} />
    </div>
  );
}

/**
 * Das Kreuz, das einen Eintrag nach einer Warnung ganz aus der Session nimmt: in der Zeile der Übersicht und, Ticket 372,
 * in der Kopfzeile eines geöffneten Eintrags, dessen Schalter aus ist.
 */
function Entfernen(props: { name: string; entfernen: () => void }) {
  const t = useT();
  const [warnung, setWarnung] = useState(false);
  return (
    <>
      <button
        type="button"
        className="leise-symbol zeile-entfernen"
        title={t("kontext.entfernen")}
        aria-label={`${t("kontext.entfernen")}: ${props.name}`}
        onClick={() => {
          setWarnung(true);
        }}
      >
        <Icon name="close" groesse={18} />
      </button>
      {warnung && (
        <div className="kontext-warnung" role="alert">
          <strong>
            {t("kontext.warnung.entfernen_frage", { name: props.name })}
          </strong>
          <p>{t("kontext.warnung.entfernen_grund")}</p>
          <div className="kontext-knoepfe">
            <button
              type="button"
              className="neben"
              onClick={() => {
                setWarnung(false);
              }}
            >
              {t("kontext.abbrechen")}
            </button>
            <button
              type="button"
              className="haupt"
              onClick={() => {
                setWarnung(false);
                props.entfernen();
              }}
            >
              {t("kontext.entfernen")}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

/** Ticket 256: Mit Farbe steht der Name als dunkler Text auf dem Grund seiner Fundstellen, wie eine hervorgehobene Stelle. */
function Name(props: { name: string; grund: string | undefined }) {
  if (!props.grund) return <>{props.name}</>;
  return (
    <span className="name-farbe" style={{ background: props.grund }}>
      {props.name}
    </span>
  );
}

/**
 * Die Übersicht des Viewers, Ticket 244. "Mitschriften": die Mitschrift der Session, die sich nicht entfernen lässt und
 * darum immer ihren Schalter trägt, und Mitschriften anderer Sessions (Ticket 200). "Quellen": Material und "Von dir
 * hinzugefügt" wie im Mockup (Ticket 174). "Notizen in der Session": nur die Notizen dieser Session, entschieden am
 * 20.12.2026 vom Gründer; ihr Plus legt eine neue an. Die anderen beiden Plus öffnen die Suche der Seitenleiste im
 * Vollbild (Ticket 200), dort holt die Person auch ältere Notizen.
 */
function Uebersicht(props: {
  sessionId: string;
  kontext: Kontext | null;
  geaendert: (k: Kontext) => void;
  mitschriftLesen: { an: boolean; setzen: (an: boolean) => void } | undefined;
  oeffnen: (e: ViewerEintrag) => void;
  notizOeffnen: (id: string) => void;
  /** Der aktuelle Titel einer Notiz, falls die Person ihn eben im Viewer geändert hat. */
  notiztitel: (id: string) => string | undefined;
  neueNotiz: () => void;
  meldung: string | null;
}) {
  const t = useT();
  const leistensuche = useLeistensuche();
  const getrennt = useEinstellungen().kontextGetrennt;
  const { zu, umschalten } = useEingeklappt(props.sessionId);
  const k = props.kontext;

  const aendern = (aenderung: KontextAendern) => {
    void kontextAendern(props.sessionId, aenderung).then((e) => {
      if (e.ok) props.geaendert(e.wert);
    });
  };
  const suchen = () => {
    leistensuche("", {
      sessionId: props.sessionId,
      geaendert: props.geaendert,
    });
  };
  const kopf = (abschnitt: Abschnittname) => ({
    zu: zu.includes(abschnitt),
    umschalten: () => {
      umschalten(abschnitt);
    },
  });

  const material = k?.dokumente.filter((d) => !d.hinzugefuegt) ?? [];
  const hinzugefuegt = k?.dokumente.filter((d) => d.hinzugefuegt) ?? [];
  const dokumentZeile = (d: Kontext["dokumente"][number]) => (
    <Zeile
      key={d.id}
      name={d.dateiname}
      webadresse={d.webadresse}
      an={d.an}
      getrennt={getrennt}
      oeffnen={() => {
        props.oeffnen({
          art: "dokument",
          ansicht: {
            dokument: d,
            ziel: { seite: 1 },
            schluessel: `${d.id}-liste-${String(Date.now())}`,
          },
        });
      }}
      schalten={(an) => {
        aendern({ art: "dokument", id: d.id, zustand: an ? "an" : "aus" });
      }}
      entfernen={() => {
        aendern({ art: "dokument", id: d.id, zustand: "entfernt" });
      }}
    />
  );

  return (
    <div
      className="viewer-reiter"
      role="tabpanel"
      aria-label={t("schritt.reiter.viewer")}
    >
      <div className="viewer-uebersicht">
        <Abschnitt
          name={t("viewer.mitschrift")}
          anzahl={1 + (k?.mitschriften.length ?? 0)}
          {...kopf("mitschriften")}
          plus={
            k
              ? { name: t("viewer.mitschrift_hinzufuegen"), klick: suchen }
              : null
          }
        >
          <div
            className={`dokumente-zeile${props.mitschriftLesen && !props.mitschriftLesen.an ? " aus" : ""}`}
          >
            <button
              type="button"
              className="dokumente-name"
              onClick={() => {
                props.oeffnen({ art: "mitschrift" });
              }}
            >
              {t("viewer.mitschrift_eintrag")}
            </button>
            {props.mitschriftLesen && (
              <Kontextschalter
                an={props.mitschriftLesen.an}
                name={t("mitschrift.name")}
                setzen={props.mitschriftLesen.setzen}
              />
            )}
          </div>
          {k?.mitschriften.map((m) => (
            <Zeile
              key={m.id}
              name={m.titel}
              an={m.an}
              getrennt={getrennt}
              schalten={(an) => {
                aendern({
                  art: "andere_mitschrift",
                  id: m.id,
                  zustand: an ? "an" : "aus",
                });
              }}
              entfernen={() => {
                aendern({
                  art: "andere_mitschrift",
                  id: m.id,
                  zustand: "entfernt",
                });
              }}
            />
          ))}
        </Abschnitt>
        <Abschnitt
          name={t("kontext.titel")}
          anzahl={k?.dokumente.length ?? 0}
          {...kopf("quellen")}
          plus={k ? { name: t("kontext.hinzufuegen"), klick: suchen } : null}
        >
          {material.length > 0 && hinzugefuegt.length > 0 && (
            <div className="dokumente-gruppe">{t("kontext.material")}</div>
          )}
          {material.map(dokumentZeile)}
          {hinzugefuegt.length > 0 && (
            <div className="dokumente-gruppe">{t("kontext.hinzugefuegt")}</div>
          )}
          {hinzugefuegt.map(dokumentZeile)}
        </Abschnitt>
        <Abschnitt
          name={t("notizen.reiter.liste")}
          anzahl={k?.notizen.length ?? 0}
          {...kopf("notizen")}
          plus={
            k
              ? { name: t("leiste.inhalte.neue_notiz"), klick: props.neueNotiz }
              : null
          }
        >
          {k?.notizen.map((n) => (
            <Zeile
              key={n.id}
              name={
                (props.notiztitel(n.id) ?? n.titel) ||
                t("kontext.notiz_ohne_titel")
              }
              an={n.an}
              getrennt={getrennt}
              oeffnen={() => {
                props.notizOeffnen(n.id);
              }}
              schalten={(an) => {
                aendern({ art: "notiz", id: n.id, zustand: an ? "an" : "aus" });
              }}
              entfernen={() => {
                aendern({ art: "notiz", id: n.id, zustand: "entfernt" });
              }}
            />
          ))}
          {props.meldung && <Fehlermeldung als="p" text={props.meldung} />}
        </Abschnitt>
      </div>
    </div>
  );
}

/**
 * Eine eigene Notiz im Viewer, wie unter Inhalte im Editor (Ticket 103). Ein Link in der Notiz öffnet die verlinkte
 * Notiz hier im Viewer. Liest Turny die Notiz, steht darüber "Bei Turny" (03-lernablauf.md, "Kontext abwählen"). Sonst
 * steht dort "An Turny schicken": bei einer ausgeschalteten Notiz und bei einer, die über einen Link geöffnet wurde und
 * nicht in der Session liegt. Der Knopf legt sie unter "Notizen in der Session" und schaltet sie ein.
 */
function Notizeintrag(props: {
  id: string;
  sessionId: string;
  kontext: Kontext | null;
  geaendert: (k: Kontext) => void;
  meldung: string | null;
  melden: (text: string | null) => void;
  titelGeaendert: (titel: string) => void;
  notizOeffnen: (id: string) => void;
  /** Ticket 413: öffnet das Dokument, auf dessen Seite oder Markierung ein Link in der Notiz zeigt. */
  zielOeffnen: (link: ZielLink, ziele: LinkZiele) => void;
  /** Ticket 263: der Titel der Notiz, als Quelle eines Zitats. */
  name: string;
}) {
  const t = useT();
  const beiTurny =
    props.kontext?.notizen.some((n) => n.id === props.id && n.an) ?? false;

  async function schicken() {
    props.melden(null);
    const e = await kontextAendern(props.sessionId, {
      art: "notiz",
      id: props.id,
      zustand: "an",
    });
    if (e.ok) props.geaendert(e.wert);
    else props.melden(t("notizen.reiter.fehler"));
  }

  return (
    <div
      className="viewer-eintrag notizen-reiter"
      data-anstreichbar="notiz"
      data-name={props.name}
    >
      {(props.kontext || props.meldung) && (
        <div className="notizen-schicken">
          {props.kontext &&
            (beiTurny ? (
              <span
                className="klein bei-turny"
                title={t("notizen.reiter.an_turny_hilfe")}
              >
                <Icon name="check" groesse={14} />{" "}
                {t("notizen.reiter.bei_turny")}
              </span>
            ) : (
              <button
                type="button"
                className="haupt"
                title={t("notizen.reiter.an_turny_hilfe")}
                onClick={() => void schicken()}
              >
                {t("notizen.reiter.an_turny")}
              </button>
            ))}
          {props.meldung && <Fehlermeldung als="p" text={props.meldung} />}
        </div>
      )}
      <Notizansicht
        id={props.id}
        eingebettet
        melden={props.melden}
        titelGeaendert={props.titelGeaendert}
        notizOeffnen={(id) => {
          props.notizOeffnen(id);
        }}
        zielOeffnen={props.zielOeffnen}
      />
    </div>
  );
}
