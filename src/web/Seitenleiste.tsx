import { useEffect, useState } from "react";
import { inhaltArtSchema, type InhaltArt } from "../shared/schemas";
import type { Dokument, InhaltEintrag, KontextAendern, MeinFehler, NotizKurz, SkizzeKurz, Suchtreffer, ThemenUebersicht } from "../shared/schemas";
import { inhalteFiltern } from "../shared/inhalte-suche";
import { useMelden } from "./Meldefenster";
import { fehlerLaden, inhalteLaden, kontextAendern, notizenLaden, ordnerAnlegen, sessionLaden, skizzenLaden, suchen } from "./api";
import { HochladenDialog, hochladenMeldung, hochladenStoerung, META, NACHSCHAUEN_MS } from "./Dokumente";
import { SUCHE_WARTET_MS, useZurSession, type ZurSession } from "./Leistensuche";
import { NichtZugeordnetListe } from "./NichtZugeordnet";
import { Ordnerreiter } from "./Ordnerreiter";
import { useT } from "./sprache";
import { Icon } from "./Icon";

/**
 * Seitenleiste über ☰ mit den Reitern "Ordner" und "Inhalte". Im Mockup heisst der erste Reiter "Sessions"; das Glossar
 * nennt ihn "Ordner" (Ticket 98). Er ist vorausgewählt und zeigt alles nach Ort, siehe `Ordnerreiter`. Das + bietet wie
 * im Mockup Thema und Ordner an.
 * "Inhalte" zeigt die Gruppen des Mockups. Das + an "Selbst erstellt" legt wie im Mockup eine Notiz an; solange es nur
 * Notizen gibt, ohne Auswahl dazwischen (Ticket 96). Ein Eintrag mit Seite öffnet sie (Ticket 36).
 * Oben steht wie im Mockup die Suche. Sobald sie eine Anfrage hat, zeigt die Leiste statt der Reiter die Treffer.
 * Ticket 200: Die Suche lässt sich ins Vollbild schalten, dann zeigt die Leiste nur sie, breit wie die Seite "Suche" im
 * Mockup. Aus "Dokument hinzufügen" einer Session öffnet sie gleich so, mit dem Band des Mockups darüber.
 * Ticket 207: Unter dem Suchfeld schränkt der Filter "Nicht zugeordnet" die Suche ein, auch ohne Anfrage, siehe
 * `NichtZugeordnetListe`. Der Reiter "Ordner" zeigt diese Einträge nicht.
 * Unten öffnet "Einstellungen" wie im Mockup das Fenster dazu (Ticket 40).
 */
export function Seitenleiste(props: {
  /** Anfrage beim Öffnen, etwa aus dem Reiter "Alle Dokumente" im Viewer (Ticket 124). */
  anfrage: string;
  /** Ticket 200: Die Leiste öffnet mit der Suche im Vollbild. */
  vollbild?: boolean;
  /** Ticket 200: Die Suche kam aus "Dokument hinzufügen" dieser Session. Im Vollbild fügt sie Treffer hinzu. */
  zurSession?: ZurSession | null;
  uebersicht: ThemenUebersicht;
  /** Die Übersicht hat sich auf dem Server geändert. */
  geaendert: () => void;
  oeffnen: (themaId: string) => void;
  /** Öffnet ein Dokument unter "Nicht zugeordnet" oder in einem Ordner im Viewer. */
  dokumentOeffnen: (d: Dokument) => void;
  /** Öffnet eine Session, mit `mitschrift` gleich ihre Mitschrift (Ticket 98). */
  sessionOeffnen: (id: string, mitschrift: boolean) => void;
  /** Öffnet einen Treffer der Suche im Viewer, an seiner Stelle. */
  trefferOeffnen: (treffer: Suchtreffer) => void;
  /** Öffnet eine eigene Notiz zum Schreiben. */
  notizOeffnen: (id: string) => void;
  /** Legt eine eigene Notiz an und öffnet sie. */
  neueNotiz: () => void;
  /** Ticket 36: öffnet die Seite einer Art unter Inhalte. Ticket 187: mit `anfrage` steht sie dort schon im Suchfeld. */
  inhalteOeffnen: (art: InhaltArt, anfrage?: string) => void;
  /** Ticket 187: öffnet einen Treffer der Suche unter den eigenen Inhalten, wie ein Klick auf der Seite seiner Art. */
  eintragOeffnen: (art: InhaltArt, eintrag: InhaltEintrag) => void;
  /** Ticket 33: öffnet "Meine Fehler". Ticket 164: mit `aufgeklappt` steht dieser Fehler aufgeklappt da. */
  fehlerOeffnen: (aufgeklappt?: string) => void;
  /** Öffnet "Neues Thema". */
  neuesThema: () => void;
  /** Ticket 99: öffnet den Papierkorb. */
  papierkorbOeffnen: () => void;
  /** Öffnet "Einstellungen", unten in der Leiste wie im Mockup (Tickets 38 und 40). */
  einstellungenOeffnen: () => void;
  melden: (text: string, stoerung?: boolean) => void;
  schliessen: () => void;
}) {
  const t = useT();
  const [reiter, setReiter] = useState<Reiter>("ordner");
  const [neuAuswahlOffen, setNeuAuswahlOffen] = useState(false);
  const [formOffen, setFormOffen] = useState(false);
  const [neuerName, setNeuerName] = useState("");
  const [notizen, setNotizen] = useState<NotizKurz[]>([]);
  const [anfrage, setAnfrage] = useState(props.anfrage);
  const [vollbild, setVollbild] = useState(props.vollbild ?? false);
  /** Ticket 207: Die Suche zeigt nur, was unter "Nicht zugeordnet" liegt. */
  const [nurNichtZugeordnet, setNurNichtZugeordnet] = useState(false);
  /** Ticket 200: Treffer lassen sich nur im Vollbild zur Session hinzufügen. */
  const zurSession = vollbild ? props.zurSession : null;

  const [skizzen, setSkizzen] = useState<SkizzeKurz[]>([]);
  const meldenOeffnen = useMelden();

  // Die Seitenleiste entsteht bei jedem Öffnen neu und liest Notizen und Skizzen dann frisch, mit geänderten Titeln.
  useEffect(() => {
    void notizenLaden().then((ergebnis) => {
      if (ergebnis.ok) setNotizen(ergebnis.wert);
    });
    void skizzenLaden().then((ergebnis) => {
      if (ergebnis.ok) setSkizzen(ergebnis.wert);
    });
  }, []);

  async function anlegen() {
    const name = neuerName.trim();
    if (name === "") return;
    const ergebnis = await ordnerAnlegen(name);
    if (!ergebnis.ok) {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    setFormOffen(false);
    setNeuerName("");
    props.melden(t("leiste.ordner_angelegt", { name }));
    props.geaendert();
  }

  return (
    <>
      <div className="leiste-hintergrund" onClick={props.schliessen} />
      <nav className={vollbild ? "leiste vollbild" : "leiste"} aria-label={t("kopf.menue")}>
        <div className="leiste-kopf">
          <span className="marke">{t("app.name")}</span>
          <button
            type="button"
            className="symbol"
            onClick={props.schliessen}
            title={t("leiste.schliessen")}
            aria-label={t("leiste.schliessen")}
          >
            <Icon name="close" groesse={20} />
          </button>
        </div>
        {zurSession && <SessionBand zurSession={zurSession} melden={props.melden} fertig={props.schliessen} />}
        <div className="leiste-suche">
          <label>
            <Icon name="search" groesse={18} className="leiste-suche-lupe" />
            <input
              type="search"
              value={anfrage}
              placeholder={t("leiste.suche")}
              aria-label={t("leiste.suche")}
              onChange={(e) => {
                setAnfrage(e.target.value);
              }}
            />
            {anfrage !== "" && (
              <button
                type="button"
                className="leiste-suche-leeren"
                title={t("leiste.suche.leeren")}
                aria-label={t("leiste.suche.leeren")}
                onClick={() => {
                  setAnfrage("");
                }}
              >
                <Icon name="close" groesse={16} />
              </button>
            )}
          </label>
          <button
            type="button"
            className="leiste-suche-gross"
            title={t(vollbild ? "leiste.suche.klein" : "leiste.suche.gross")}
            aria-label={t(vollbild ? "leiste.suche.klein" : "leiste.suche.gross")}
            onClick={() => {
              setVollbild(!vollbild);
            }}
          >
            <Icon name={vollbild ? "close_fullscreen" : "open_in_full"} groesse={18} />
          </button>
        </div>
        <div className="leiste-filter">
          <button
            type="button"
            className={nurNichtZugeordnet ? "chip an" : "chip"}
            aria-pressed={nurNichtZugeordnet}
            title={t("leiste.suche.filter_nicht_zugeordnet")}
            onClick={() => {
              setNurNichtZugeordnet(!nurNichtZugeordnet);
            }}
          >
            {t("leiste.nicht_zugeordnet")}
          </button>
        </div>
        {nurNichtZugeordnet ? (
          <NichtZugeordnetListe
            anfrage={anfrage.trim()}
            themen={props.uebersicht.themen}
            ordner={props.uebersicht.ordner}
            {...(zurSession ? { zurSession } : {})}
            oeffnen={props.dokumentOeffnen}
            trefferOeffnen={props.trefferOeffnen}
            notizOeffnen={props.notizOeffnen}
            geaendert={props.geaendert}
            melden={props.melden}
          />
        ) : anfrage.trim() !== "" ? (
          <Trefferliste
            anfrage={anfrage.trim()}
            {...(zurSession ? { zurSession } : {})}
            melden={props.melden}
            oeffnen={props.trefferOeffnen}
            eintragOeffnen={(art, eintrag) => {
              // Karten und Skizzen öffnen sich nur auf ihrer Seite. Dort steht die Anfrage dann im Suchfeld.
              if (art === "karten" || art === "skizzen") props.inhalteOeffnen(art, anfrage.trim());
              else props.eintragOeffnen(art, eintrag);
            }}
          />
        ) : vollbild ? (
          <div className="leiste-inhalt" />
        ) : (
          <div className="leiste-inhalt">
            <div className="leiste-reiterzeile">
              <div className="leiste-reiter" role="tablist">
                {REITER.map((r) => (
                  <button
                    key={r}
                    type="button"
                    role="tab"
                    aria-selected={reiter === r}
                    onClick={() => {
                      setReiter(r);
                      if (r !== "ordner") setNeuAuswahlOffen(false);
                    }}
                  >
                    {t(`leiste.reiter.${r}`)}
                  </button>
                ))}
              </div>
              {reiter === "ordner" && (
                <button
                  type="button"
                  className="symbol"
                  title={t("leiste.neu")}
                  aria-label={t("leiste.neu")}
                  aria-expanded={neuAuswahlOffen}
                  onClick={() => {
                    setNeuAuswahlOffen(!neuAuswahlOffen);
                  }}
                >
                  <Icon name="add" groesse={20} />
                </button>
              )}
            </div>
            {reiter === "inhalte" && (
              <>
                <InhalteGruppen
                  notizen={notizen}
                  skizzen={skizzen}
                  inhalteOeffnen={(art) => {
                    props.inhalteOeffnen(art);
                  }}
                  fehlerOeffnen={() => {
                    props.fehlerOeffnen();
                  }}
                  neueNotiz={props.neueNotiz}
                />
              </>
            )}
            {reiter === "ordner" && (
              <>
                {neuAuswahlOffen && (
                  <div className="auswahl neu-auswahl">
                    <button type="button" onClick={props.neuesThema}>
                      <Icon name="book_2" groesse={18} className="menue-symbol" /> {t("leiste.neu.thema")}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setNeuAuswahlOffen(false);
                        setFormOffen(!formOffen);
                        setNeuerName("");
                      }}
                    >
                      <Icon name="create_new_folder" groesse={18} className="menue-symbol" /> {t("leiste.neu.ordner")}
                    </button>
                  </div>
                )}
                {formOffen && (
                  <form
                    className="ordner-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void anlegen();
                    }}
                  >
                    <input
                      autoFocus
                      value={neuerName}
                      placeholder={t("leiste.ordnername")}
                      aria-label={t("leiste.ordnername")}
                      onChange={(e) => {
                        setNeuerName(e.target.value);
                      }}
                    />
                    <button type="submit" className="dunkel" title={t("leiste.ordner_anlegen")} aria-label={t("leiste.ordner_anlegen")}>
                      <Icon name="check" groesse={18} />
                    </button>
                  </form>
                )}
                <Ordnerreiter
                  uebersicht={props.uebersicht}
                  geaendert={props.geaendert}
                  oeffnen={props.oeffnen}
                  sessionOeffnen={props.sessionOeffnen}
                  dokumentOeffnen={props.dokumentOeffnen}
                  notizOeffnen={props.notizOeffnen}
                  melden={props.melden}
                />
              </>
            )}
          </div>
        )}
        {/* Ticket 99: in der Reihenfolge von 04-oberflaeche.md, "Seitenleiste": Reiter, Papierkorb, Meine Fehler. */}
        {!vollbild && (
          <div className="leiste-papierkorb">
            <button type="button" className="leiste-titel" onClick={props.papierkorbOeffnen}>
              <span>
                <Icon name="delete" groesse={16} />
                {t("papierkorb")}
              </span>
            </button>
          </div>
        )}
        {!vollbild && <FehlerAbschnitt oeffnen={props.fehlerOeffnen} />}
        <div className="leiste-fuss">
          <button type="button" onClick={props.einstellungenOeffnen}>
            <Icon name="settings" groesse={18} className="fuss-symbol" /> {t("einstellungen.titel")}
          </button>
          <button
            type="button"
            onClick={() => {
              props.schliessen();
              meldenOeffnen({ ort: "feedback" });
            }}
          >
            <Icon name="mail" groesse={18} className="fuss-symbol" /> {t("leiste.feedback")}
          </button>
        </div>
      </nav>
    </>
  );
}

/**
 * Ticket 200: das Band über der Suche im Vollbild, wenn sie aus "Dokument hinzufügen" einer Session kommt, wie im Mockup
 * über der Seite "Suche" (`kPickTxt`): Hinweis, "Hochladen" und "Fertig". Hochladen lädt ins Thema der Session, ohne
 * Thema unter "Nicht zugeordnet", und fügt das Dokument hinzu, sobald es eingelesen ist.
 */
function SessionBand(props: { zurSession: ZurSession; melden: (text: string, stoerung?: boolean) => void; fertig: () => void }) {
  const t = useT();
  const [hochladen, setHochladen] = useState(false);
  /** Das Thema der Session, null ohne Thema. undefined, solange die Session noch nicht gelesen ist. */
  const [themaId, setThemaId] = useState<string | null | undefined>(undefined);
  const { zurSession, melden } = props;
  useEffect(() => {
    void sessionLaden(zurSession.sessionId).then((e) => {
      setThemaId(e.ok ? e.wert.themaId : null);
    });
  }, [zurSession.sessionId]);
  return (
    <div className="leiste-zur-session">
      <span className="wachsen">{t("kontext.auswahl.hilfe")}</span>
      <button
        type="button"
        className="neben"
        disabled={themaId === undefined}
        onClick={() => {
          setHochladen(true);
        }}
      >
        {t("upload.hochladen")}
      </button>
      <button type="button" className="haupt" onClick={props.fertig}>
        {t("kontext.auswahl.fertig")}
      </button>
      {hochladen && themaId !== undefined && (
        <HochladenDialog
          themaId={themaId}
          schliessen={() => {
            setHochladen(false);
          }}
          fertig={(ergebnis) => {
            melden(hochladenMeldung(ergebnis, t), hochladenStoerung(ergebnis));
            if (!ergebnis.ok) return;
            setHochladen(false);
            nachEinlesenHinzufuegen(zurSession, ergebnis.wert.id, () => {
              melden(t("kontext.auswahl.fehler", { name: ergebnis.wert.dateiname }));
            });
          }}
        />
      )}
    </div>
  );
}

/**
 * Fügt ein frisch hochgeladenes Dokument der Session hinzu, sobald es eingelesen ist. Bis dahin lehnt der Server mit
 * `material_wird_eingelesen` ab, dann fragt es nach `NACHSCHAUEN_MS` wieder. Es läuft weiter, wenn die Leiste schon zu ist.
 */
function nachEinlesenHinzufuegen(ziel: ZurSession, dokumentId: string, abgelehnt: () => void): void {
  void kontextAendern(ziel.sessionId, { art: "dokument", id: dokumentId, zustand: "an" }).then((e) => {
    if (e.ok) ziel.geaendert(e.wert);
    else if (e.code === "material_wird_eingelesen") {
      window.setTimeout(() => {
        nachEinlesenHinzufuegen(ziel, dokumentId, abgelehnt);
      }, NACHSCHAUEN_MS);
    } else abgelehnt();
  });
}

/** So viele offene Fehler zeigt die Seitenleiste, wie im Mockup. */
const FEHLER_IN_DER_LEISTE = 3;

/**
 * Ticket 164: der Abschnitt "Meine Fehler" unter den Reitern, wie `navFehler` im Mockup: Zahl der offenen Fehler, die
 * drei neuesten mit Punkt rot für Fehlvorstellung und gelb für Lücke, aufklappbar. Neueste zuerst wie die Liste
 * (03-lernablauf.md, "Meine Fehler"), im Mockup Fehlvorstellungen zuerst. Ohne offene Fehler fehlt er wie dort.
 */
function FehlerAbschnitt(props: { oeffnen: (aufgeklappt?: string) => void }) {
  const t = useT();
  const [offene, setOffene] = useState<MeinFehler[]>([]);
  const [zu, setZu] = useState(false);
  useEffect(() => {
    void fehlerLaden().then((ergebnis) => {
      if (ergebnis.ok) setOffene(ergebnis.wert.filter((f) => f.status === "offen"));
    });
  }, []);
  if (offene.length === 0) return null;
  return (
    <section className="leiste-fehler" aria-label={t("leiste.fehler.titel")}>
      <button
        type="button"
        className="leiste-titel leiste-fehler-kopf"
        aria-expanded={!zu}
        title={t("leiste.fehler.aufklappen")}
        onClick={() => {
          setZu(!zu);
        }}
      >
        <span>{t("leiste.fehler.titel")}</span>
        <span className="anzahl">{String(offene.length)}</span>
        <Icon name={zu ? "chevron_right" : "expand_more"} groesse={18} />
      </button>
      {!zu && (
        <>
          <ul>
            {offene.slice(0, FEHLER_IN_DER_LEISTE).map((f) => (
              <li key={f.id}>
                <button
                  type="button"
                  className="leiste-fehler-eintrag"
                  onClick={() => {
                    props.oeffnen(f.id);
                  }}
                >
                  <span className={`leiste-fehler-punkt fehler-punkt-${f.art}`} aria-hidden="true" />
                  <span className="wachsen">
                    <span className="leiste-fehler-frage">{f.frage}</span>
                    <span className="klein leise">
                      {[t(`fehler_seite.art.${f.art}`), ...(f.kurznummer ? [f.kurznummer] : [])].join(" · ")}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {offene.length > FEHLER_IN_DER_LEISTE && (
            <button
              type="button"
              className="leiste-fehler-alle"
              onClick={() => {
                props.oeffnen();
              }}
            >
              {t("leiste.fehler.alle", { anzahl: String(offene.length) })}
            </button>
          )}
        </>
      )}
    </section>
  );
}

/** Zeichen Text vor dem Treffer in der Zeile unter dem Namen, damit der Treffer in die schmale Leiste passt. */
const VOR_HOECHSTENS = 25;

/**
 * Ticket 187: die Arten unter Inhalte, in denen die Seitenleiste ausser in den Dokumenten sucht, in der Reihenfolge der
 * Trefferliste. "quellen" fehlt: Dokumente findet die Suche auf dem Server.
 */
const SUCH_ARTEN = ["notizen", "mitschriften", "sessions", "karten", "lernziele", "diagramme", "skizzen"] as const satisfies readonly InhaltArt[];

/** Höchstens so viele Treffer pro Art, damit die Dokumente darunter sichtbar bleiben. Startwert ohne Evidenz. */
const TREFFER_PRO_ART = 5;

/** Zeichen Text um das erste gefundene Wort in der Zeile unter dem Titel. */
const UMFELD = 60;

/** Der Text um das erste Wort der Anfrage, das im Text steht. Steht keines im Text, sein Anfang. */
function umfeld(text: string, anfrage: string): string {
  const flach = text.replace(/\s+/g, " ").trim();
  const klein = flach.toLocaleLowerCase("de");
  const stellen = anfrage.toLocaleLowerCase("de").split(/\s+/).map((w) => klein.indexOf(w)).filter((i) => i >= 0);
  const von = Math.max(0, Math.min(...stellen, flach.length) - VOR_HOECHSTENS);
  return `${von > 0 ? "… " : ""}${flach.slice(von, von + VOR_HOECHSTENS + UMFELD)}`;
}

/**
 * Die Treffer der Suche. Ticket 187: zuerst die eigenen Inhalte, also Notizen, Mitschriften, Sessions, Karten, Lernziele,
 * Diagramme und Skizzen, gesucht im Browser über Titel und Text wie auf den Seiten unter Inhalte (`inhalteFiltern`).
 * Darunter die Treffer der Suche auf dem Server in allen Dokumenten der Person (Ticket 14), wie die Ergebnisliste im Mockup:
 * Art in Grün, Name, darunter Seite und Ausschnitt als schlichter Text wie die Zeile im Mockup, ohne Gelb (Ticket 124).
 * Ein Klick öffnet das Dokument an der Stelle. Ticket 82: Ein Treffer im Dateinamen zeigt darunter Art und Seitenzahl wie
 * die Quelle im Mockup und öffnet Seite 1. Liegt das Dokument unter "Nicht zugeordnet", steht das vorn in der Zeile, wo
 * das Mockup bei anderen Treffern das Thema nennt. Dieselbe Liste zeigt die Treffer aus dem Reiter "Alle Dokumente" im Viewer.
 */
function Trefferliste(props: {
  anfrage: string;
  oeffnen: (treffer: Suchtreffer) => void;
  eintragOeffnen: (art: InhaltArt, eintrag: InhaltEintrag) => void;
  /** Ticket 200: Treffer lassen sich zu dieser Session hinzufügen. */
  zurSession?: ZurSession;
  melden: (text: string, stoerung?: boolean) => void;
}) {
  const t = useT();
  const zurSession = props.zurSession;
  const hinzufuegen = useZurSession(zurSession, props.melden);
  /**
   * Ticket 200: Die Session liest Dokumente, eigene Notizen und Mitschriften anderer Sessions. Ihre eigene Mitschrift hat
   * den Schalter im Reiter "Mitschrift".
   */
  const aenderungFuer = (art: InhaltArt, eintrag: InhaltEintrag): (KontextAendern & { id: string }) | null => {
    if (art === "notizen") return { art: "notiz", id: eintrag.id, zustand: "an" };
    if (art === "mitschriften" && eintrag.sessionId !== zurSession?.sessionId) return { art: "andere_mitschrift", id: eintrag.id, zustand: "an" };
    return null;
  };
  const [ergebnis, setErgebnis] = useState<{ anfrage: string; treffer: Suchtreffer[] | null; vorbereitet: boolean } | null>(null);
  /** Die eigenen Inhalte pro Art, einmal gelesen, sobald die Person sucht. */
  const [inhalte, setInhalte] = useState<{ art: (typeof SUCH_ARTEN)[number]; eintraege: InhaltEintrag[] }[]>([]);

  useEffect(() => {
    void Promise.all(SUCH_ARTEN.map(async (art) => ({ art, ergebnis: await inhalteLaden(art) }))).then((alle) => {
      setInhalte(alle.flatMap((a) => (a.ergebnis.ok ? [{ art: a.art, eintraege: a.ergebnis.wert }] : [])));
    });
  }, []);
  const eigene = inhalte.flatMap(({ art, eintraege }) =>
    inhalteFiltern(eintraege, props.anfrage).slice(0, TREFFER_PRO_ART).map((eintrag) => ({ art, eintrag })),
  );

  useEffect(() => {
    let gueltig = true;
    const uhr = window.setTimeout(() => {
      void suchen(props.anfrage).then((antwort) => {
        if (gueltig) {
          setErgebnis({
            anfrage: props.anfrage,
            treffer: antwort.ok ? antwort.wert.treffer : null,
            vorbereitet: antwort.ok && antwort.wert.bedeutung === "wird_vorbereitet",
          });
        }
      });
    }, SUCHE_WARTET_MS);
    return () => {
      gueltig = false;
      window.clearTimeout(uhr);
    };
  }, [props.anfrage]);

  if (ergebnis?.anfrage !== props.anfrage) return <div className="leiste-inhalt" />;
  return (
    <div className="leiste-inhalt">
      {/* Ticket 30: Solange ein Dokument noch keine Embeddings hat, findet die Suche dort nur gleiche Wörter. */}
      {ergebnis.vorbereitet && <p className="leiste-nichts">{t("leiste.suche.vorbereitet")}</p>}
      {ergebnis.treffer === null ? (
        <p className="leiste-nichts">{t("leiste.suche.fehler")}</p>
      ) : ergebnis.treffer.length === 0 && eigene.length === 0 ? (
        <p className="leiste-nichts">{t("leiste.suche.keine")}</p>
      ) : (
        <ul className="leiste-treffer" aria-label={t("leiste.suche.treffer")}>
          {eigene.map(({ art, eintrag }) => (
            <li key={`${art}-${eintrag.id}`}>
              <button
                type="button"
                className="treffer-oeffnen"
                onClick={() => {
                  props.eintragOeffnen(art, eintrag);
                }}
              >
                <span className="treffer-art">{t(`leiste.suche.art.${art}`)}</span>
                <span className="treffer-titel">{eintrag.titel.trim() === "" ? t("notiz.unbenannt") : eintrag.titel}</span>
                <span className="treffer-unter">
                  {eintrag.ort !== "" && `${eintrag.ort} · `}
                  {/* Der Mermaid-Code eines Diagramms und die Szene einer Skizze sind kein Lesetext. */}
                  {art !== "diagramme" && umfeld(eintrag.text, props.anfrage)}
                </span>
              </button>
              {hinzufuegen(aenderungFuer(art, eintrag), eintrag.titel.trim() === "" ? t("notiz.unbenannt") : eintrag.titel)}
            </li>
          ))}
          {ergebnis.treffer.map((tr) => {
            const vor = tr.ausschnitt.vor.length > VOR_HOECHSTENS ? `… ${tr.ausschnitt.vor.slice(-VOR_HOECHSTENS).replace(/^\S*\s/, "")}` : tr.ausschnitt.vor;
            return (
              <li key={`${tr.dokumentId}-${String(tr.seite)}`}>
                <button
                  type="button"
                  className="treffer-oeffnen"
                  onClick={() => {
                    props.oeffnen(tr);
                  }}
                >
                  <span className="treffer-art">{t("leiste.suche.quelle")}</span>
                  <span className="treffer-titel">{tr.dateiname}</span>
                  <span className="treffer-unter">
                    {tr.nichtZugeordnet && `${t("leiste.nicht_zugeordnet")} · `}
                    {tr.fundort === "name" ? (
                      t(META[tr.art], { n: String(tr.seitenzahl) })
                    ) : (
                      <>
                        {t("dokument.suche.seite", { n: String(tr.seite) })} · {vor}
                        {tr.ausschnitt.treffer}
                        {tr.ausschnitt.nach}
                      </>
                    )}
                  </span>
                </button>
                {hinzufuegen({ art: "dokument", id: tr.dokumentId, zustand: "an" }, tr.dateiname)}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

const REITER = ["ordner", "inhalte"] as const;
type Reiter = (typeof REITER)[number];

/** Die Gruppen des Reiters "Inhalte" in der Reihenfolge des Mockups. */
const INHALTE_GRUPPEN = [
  { titel: "artefakte", eintraege: ["karten", "mitschriften", "diagramme", "quellen"] },
  { titel: "prozess", eintraege: ["lernziele", "fehler", "sessions"] },
  { titel: "selbst_erstellt", eintraege: ["notizen", "skizzen", "todos"] },
] as const;

/**
 * Reiter "Inhalte": Gruppen und Einträge wie im Mockup. Ein Eintrag mit Seite öffnet sie wie im Mockup (Ticket 36):
 * jede Art in `inhaltArtSchema`, dazu Diagramme (Ticket 152), Quellen und Sessions (Ticket 157). Notizen und Skizzen
 * zeigen ihre Zahl. "Fehler" öffnet "Meine Fehler" (Ticket 33).
 */
function InhalteGruppen(props: {
  notizen: NotizKurz[];
  skizzen: SkizzeKurz[];
  inhalteOeffnen: (art: InhaltArt) => void;
  fehlerOeffnen: () => void;
  neueNotiz: () => void;
}) {
  const t = useT();
  const anzahl: Partial<Record<string, number>> = { notizen: props.notizen.length, skizzen: props.skizzen.length };
  return (
    <>
      {INHALTE_GRUPPEN.map((g) => (
        <div key={g.titel} className="inhalte-gruppe">
          <div className="leiste-titel">
            <span>{t(`leiste.inhalte.${g.titel}`)}</span>
            {g.titel === "selbst_erstellt" && (
              <button
                type="button"
                className="symbol"
                title={t("leiste.inhalte.neue_notiz")}
                aria-label={t("leiste.inhalte.neue_notiz")}
                onClick={props.neueNotiz}
              >
                <Icon name="add" groesse={20} />
              </button>
            )}
          </div>
          {g.eintraege.map((e) => {
            const art = inhaltArtSchema.safeParse(e);
            if (e === "fehler") {
              return (
                <div key={e} className="zeile">
                  <button type="button" className="inhalte-eintrag" onClick={props.fehlerOeffnen}>
                    <span className="text">{t(`leiste.inhalte.${e}`)}</span>
                  </button>
                </div>
              );
            }
            if (!art.success) {
              return (
                <span key={e} className="inhalte-eintrag">
                  {t(`leiste.inhalte.${e}`)}
                </span>
              );
            }
            const zahl = anzahl[e];
            return (
              <div key={e} className="inhalte-notizen">
                <div className="zeile">
                  <button
                    type="button"
                    className="inhalte-eintrag"
                    onClick={() => {
                      props.inhalteOeffnen(art.data);
                    }}
                  >
                    <span className="text">{t(`leiste.inhalte.${e}`)}</span>
                    {zahl !== undefined && <span className="anzahl">{String(zahl)}</span>}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </>
  );
}
