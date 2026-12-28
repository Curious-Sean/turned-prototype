import { HinweisZaehler } from "./Hinweise";
import { useEffect, useId, useRef, useState } from "react";
import { inhaltArtSchema, type InhaltArt } from "../shared/schemas";
import type { Dokument, InhaltEintrag, KontextAendern, MeinFehler, NotizKurz, SkizzeKurz, Suchtreffer, ThemenUebersicht } from "../shared/schemas";
import { freitextFiltern } from "../shared/inhalte-suche";
import { anfrageZerlegen, ersteStelle, imNamen } from "../shared/freitext";
import { useMelden } from "./Meldefenster";
import { dokumenteLaden, fehlerLaden, inhalteLaden, kontextAendern, notizenLaden, sessionLaden, skizzenLaden, suchen } from "./api";
import { ExterneEvidenz } from "./ExterneEvidenz";
import { hochgeladen, HochladenDialog, hochladenMeldungen, META, NACHSCHAUEN_MS } from "./Dokumente";
import { SUCHE_WARTET_MS, useZurSession, type ELearningMaterial, type ZumELearning, type ZurSession } from "./Leistensuche";
import { NichtZugeordnetListe } from "./NichtZugeordnet";
import { Ordnerreiter, ZeilenAktionen } from "./Ordnerreiter";
import { useLeistenzustand } from "./leistenzustand";
import { useSprache, useT } from "./sprache";
import { mitTagebuchTitel } from "./Tagebuch";
import type { Schluessel } from "../shared/woerterbuch";
import { Icon } from "./Icon";
import { Info } from "./Rahmenfelder";
import { INHALT_SYMBOL } from "./inhalt-symbole";

/**
 * Seitenleiste über ☰ mit den Reitern "Ordner" und "Inhalte". Im Mockup heisst der erste Reiter "Sessions"; das Glossar
 * nennt ihn "Ordner" (Ticket 98). Er ist vorausgewählt und zeigt alles nach Ort, siehe `Ordnerreiter`. Das + bietet wie
 * im Mockup Thema und Ordner an.
 * "Inhalte" zeigt die Gruppen des Mockups. Ticket 358: Die Gruppe "Selbst erstellt" hat kein eigenes +, die Einträge
 * haben je eines (Ticket 350). Ein Eintrag mit Seite öffnet sie (Ticket 36).
 * Oben steht wie im Mockup die Suche. Sobald sie eine Anfrage hat, zeigt die Leiste statt der Reiter die Treffer.
 * Ticket 200: Die Suche lässt sich ins Vollbild schalten, dann zeigt die Leiste nur sie, breit wie die Seite "Suche" im
 * Mockup. Aus "Dokument hinzufügen" einer Session öffnet sie gleich so, mit dem Band des Mockups darüber.
 * Tickets 207 und 247: Im Vollbild schränkt unter dem Suchfeld der Filter "Nicht zugeordnet" die Suche ein, auch ohne Anfrage, siehe
 * `NichtZugeordnetListe`. Der Reiter "Ordner" zeigt diese Einträge nicht. Seit Ticket 320 ist er eine von mehreren
 * Kategorien hinter dem Filter-Symbol im Suchfeld, siehe `Kategoriechips`.
 * Unten öffnet "Einstellungen" wie im Mockup das Fenster dazu (Ticket 40).
 */
export function Seitenleiste(props: {
  /** Anfrage beim Öffnen. */
  anfrage: string;
  /** Ticket 200: Die Leiste öffnet mit der Suche im Vollbild. */
  vollbild?: boolean;
  /** Ticket 200: Die Suche kam aus "Dokument hinzufügen" dieser Session. Im Vollbild fügt sie Treffer hinzu. */
  zurSession?: ZurSession | null;
  /** Ticket 483: Die Suche kam aus "Aus der Suche" im Assistenten zum E-Learning. Im Vollbild wählt sie Material. */
  zumELearning?: ZumELearning | null;
  uebersicht: ThemenUebersicht;
  /** Die Übersicht hat sich auf dem Server geändert. */
  /** Ticket 221: Eine Session ist in ein anderes Thema gezogen, siehe `Ordnerreiter`. */
  sessionUmgezogen: () => void;
  /** Ticket 516: Eine Session liegt im Papierkorb, gelöscht über das Menü ihrer Zeile. */
  sessionGeloescht: (id: string, name: string) => void;
  /** Ticket 576: Ein Thema liegt im Papierkorb. */
  themaGeloescht: (id: string, name: string) => void;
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
  /** Ticket 350: das Plus an einer Art im Reiter "Inhalte". Legt einen neuen Eintrag dieser Art an. */
  neuAnlegen: (art: PlusArt) => void;
  /** Ticket 36: öffnet die Seite einer Art unter Inhalte. Ticket 187: mit `anfrage` steht sie dort schon im Suchfeld. */
  inhalteOeffnen: (art: InhaltArt, anfrage?: string) => void;
  /** Ticket 187: öffnet einen Treffer der Suche unter den eigenen Inhalten, wie ein Klick auf der Seite seiner Art. */
  eintragOeffnen: (art: InhaltArt, eintrag: InhaltEintrag) => void;
  /** Ticket 33: öffnet "Meine Fehler". Ticket 164: mit `aufgeklappt` steht dieser Fehler aufgeklappt da. */
  fehlerOeffnen: (aufgeklappt?: string) => void;
  /** Öffnet "Neues Thema". */
  /** Ticket 309: mit dem Ordner, in den das neue Thema soll, null oberste Ebene. */
  neuesThema: (ordnerId: string | null) => void;
  /** Ticket 309: das Plus an einer Session, mit ihrem Thema. */
  neueSession: (themaId: string | null) => void;
  /** Ticket 99: öffnet den Papierkorb. */
  papierkorbOeffnen: () => void;
  /** Öffnet "Einstellungen", unten in der Leiste wie im Mockup (Tickets 38 und 40). */
  einstellungenOeffnen: () => void;
  melden: (text: string, stoerung?: boolean, zurueck?: () => void) => void;
  schliessen: () => void;
}) {
  const t = useT();
  const hinweisId = useId();
  // Ticket 350: Der zuletzt gewählte Reiter gilt beim nächsten Öffnen wieder.
  const [reiter, setReiter] = useLeistenzustand<Reiter>("reiter", "ordner");
  const [notizen, setNotizen] = useState<NotizKurz[]>([]);
  const [anfrage, setAnfrage] = useState(props.anfrage);
  const [vollbild, setVollbild] = useState(props.vollbild ?? false);
  /**
   * Ticket 320: die Kategorie der Suche, nur im Vollbild zur Wahl. "nicht_zugeordnet" zeigt nur, was unter "Nicht
   * zugeordnet" liegt (Tickets 207 und 247).
   */
  const [kategorie, setKategorie] = useState<Kategorie>("alle");
  /** Ticket 320: Die Chips der Kategorien stehen erst nach einem Klick auf das Filter-Symbol da. */
  const [filterOffen, setFilterOffen] = useState(false);
  /** Ticket 320: die Anzahl pro Kategorie, wie die Trefferliste sie zu dieser Anfrage meldet. */
  const [zahlen, setZahlen] = useState<{ anfrage: string; werte: Zahlen } | null>(null);
  /** Ticket 320: die genaue Zahl unter "Nicht zugeordnet", gemeldet von der Liste, solange der Filter an ist. */
  const [ortlosZahl, setOrtlosZahl] = useState<{ anfrage: string; zahl: number } | null>(null);
  const nurNichtZugeordnet = kategorie === "nicht_zugeordnet";
  /** Ticket 200: Treffer lassen sich nur im Vollbild zur Session hinzufügen. */
  const zurSession = vollbild ? props.zurSession : null;
  /** Ticket 483: die Auswahl für das E-Learning, gemeldet nach jedem Klick. */
  const [elGewaehlt, setElGewaehlt] = useState<ELearningMaterial[]>(props.zumELearning?.gewaehlt ?? []);
  const zumELearning = vollbild && props.zumELearning ? props.zumELearning : null;
  const elWahl: ElWahl | undefined = zumELearning
    ? {
        gewaehlt: elGewaehlt,
        umschalten: (m) => {
          const drin = elGewaehlt.some((x) => x.art === m.art && x.id === m.id);
          const neu = drin ? elGewaehlt.filter((x) => !(x.art === m.art && x.id === m.id)) : [...elGewaehlt, m];
          setElGewaehlt(neu);
          zumELearning.geaendert(neu);
        },
      }
    : undefined;

  const [skizzen, setSkizzen] = useState<SkizzeKurz[]>([]);
  const meldenOeffnen = useMelden();

  // Ticket 397: die Zahl der Einträge jeder übrigen Art im Reiter "Inhalte" (Karten, Quellen, Todos und so weiter).
  const [artZahlen, setArtZahlen] = useState<Partial<Record<string, number>>>({});

  // Die Seitenleiste entsteht bei jedem Öffnen neu und liest Notizen und Skizzen dann frisch, mit geänderten Titeln.
  // Ticket 397: Beim Wechsel auf "Inhalte" liest sie auch die Zahlen neu, so stimmen sie nach Anlegen und Löschen im Reiter "Ordner".
  useEffect(() => {
    void notizenLaden().then((ergebnis) => {
      if (ergebnis.ok) setNotizen(ergebnis.wert);
    });
    void skizzenLaden().then((ergebnis) => {
      if (ergebnis.ok) setSkizzen(ergebnis.wert);
    });
  }, [reiter]);
  useEffect(() => {
    if (reiter !== "inhalte") return;
    for (const art of ZAEHL_ARTEN) {
      void inhalteLaden(art).then((ergebnis) => {
        if (ergebnis.ok) setArtZahlen((alt) => ({ ...alt, [art]: ergebnis.wert.length }));
      });
    }
    void fehlerLaden().then((ergebnis) => {
      if (ergebnis.ok) setArtZahlen((alt) => ({ ...alt, fehler: ergebnis.wert.length }));
    });
  }, [reiter]);


  return (
    <>
      <div className="leiste-hintergrund" onClick={props.schliessen} />
      <nav className={vollbild ? "leiste vollbild" : "leiste"} aria-label={t("kopf.menue")}>
        <div className="leiste-kopf">
          <img className="logo" src="/logo.png" alt="" />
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
        {elWahl && (
          <div className="leiste-zur-session">
            <span className="wachsen">{t("leiste.suche.e_learning_hilfe")}</span>
            <span>{t("leiste.suche.ausgewaehlt", { n: String(elWahl.gewaehlt.length) })}</span>
            <button type="button" className="haupt" onClick={props.schliessen}>
              {t("kontext.auswahl.fertig")}
            </button>
          </div>
        )}
        {zurSession && (
          <ExterneEvidenz
            key={JSON.stringify(zurSession.evidenz ?? null)}
            sessionId={zurSession.sessionId}
            vorgabe={zurSession.evidenz}
            geaendert={zurSession.geaendert}
            melden={props.melden}
          />
        )}
        <div className="leiste-suche">
          <label>
            <Icon name="search" groesse={18} className="leiste-suche-lupe" />
            <input
              type="search"
              autoFocus={props.vollbild ?? false}
              value={anfrage}
              placeholder={t("leiste.suche")}
              aria-label={t("leiste.suche")}
              {...(vollbild ? { "aria-describedby": hinweisId } : {})}
              title={t("suche.hinweis")}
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
            {vollbild && (
              <button
                type="button"
                className={["leiste-suche-filter", filterOffen ? "an" : "", kategorie !== "alle" ? "punkt" : ""].filter((k) => k !== "").join(" ")}
                title={t("leiste.suche.filter")}
                aria-label={t("leiste.suche.filter")}
                aria-expanded={filterOffen}
                onClick={() => {
                  setFilterOffen(!filterOffen);
                }}
              >
                <Icon name="tune" groesse={20} />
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
              setKategorie("alle");
              setFilterOffen(false);
            }}
          >
            <Icon name={vollbild ? "close_fullscreen" : "open_in_full"} groesse={18} />
          </button>
          {/* Ticket 425: Im Vollbild ein "i" am Feld, in der schmalen Leiste nur als `title` des Felds. */}
          {vollbild && <Info id={hinweisId} text={t("suche.hinweis")} />}
        </div>
        {vollbild && filterOffen && (
          <Kategoriechips
            kategorie={kategorie}
            zahlen={zahlen?.anfrage === anfrage.trim() ? zahlen.werte : {}}
            ortlosZahl={ortlosZahl?.anfrage === anfrage.trim() ? ortlosZahl.zahl : undefined}
            waehlen={setKategorie}
          />
        )}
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
            zahlMelden={(a, zahl) => {
              setOrtlosZahl({ anfrage: a, zahl });
            }}
          />
        ) : null}
        {anfrage.trim() !== "" && (
          <Trefferliste
            anfrage={anfrage.trim()}
            kategorie={kategorie}
            mitOrtlosen={vollbild}
            notizenOhneOrt={notizen.filter((n) => n.themaId === null && n.ordnerId === null).map((n) => n.id)}
            {...(zurSession ? { zurSession } : {})}
            {...(elWahl ? { elWahl } : {})}
            zahlenMelden={(a, werte) => {
              setZahlen({ anfrage: a, werte });
            }}
            melden={props.melden}
            oeffnen={props.trefferOeffnen}
            eintragOeffnen={(art, eintrag) => {
              // Karten und Skizzen öffnen sich nur auf ihrer Seite. Dort steht die Anfrage dann im Suchfeld.
              if (art === "karten" || art === "skizzen") props.inhalteOeffnen(art, anfrage.trim());
              else props.eintragOeffnen(art, eintrag);
            }}
          />
        )}
        {nurNichtZugeordnet || anfrage.trim() !== "" ? null : vollbild ? (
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
                    }}
                  >
                    {t(`leiste.reiter.${r}`)}
                  </button>
                ))}
              </div>
              {/* Ticket 309, entschieden am 21.12.2026 vom Gründer: Das Plus oben entfällt, jede Zeile hat ihr eigenes. */}
            </div>
            {reiter === "inhalte" && (
              <>
                <InhalteGruppen
                  notizen={notizen}
                  skizzen={skizzen}
                  artZahlen={artZahlen}
                  inhalteOeffnen={(art) => {
                    props.inhalteOeffnen(art);
                  }}
                  fehlerOeffnen={() => {
                    props.fehlerOeffnen();
                  }}
                  neuAnlegen={props.neuAnlegen}
                />
              </>
            )}
            {reiter === "ordner" && (
              <>
                <Ordnerreiter
                  uebersicht={props.uebersicht}
                  sessionUmgezogen={props.sessionUmgezogen}
                  sessionGeloescht={props.sessionGeloescht}
                  themaGeloescht={props.themaGeloescht}
                  geaendert={props.geaendert}
                  oeffnen={props.oeffnen}
                  sessionOeffnen={props.sessionOeffnen}
                  dokumentOeffnen={props.dokumentOeffnen}
                  notizOeffnen={props.notizOeffnen}
                  neuesThema={props.neuesThema}
                  neueSession={props.neueSession}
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
          {/* Ticket 495: über "Einstellungen", wie viele Hinweise noch kommen. */}
          <HinweisZaehler vorher={props.schliessen} />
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
          fertig={(ergebnisse) => {
            const meldung = hochladenMeldungen(ergebnisse, t);
            melden(meldung.text, meldung.stoerung);
            const liste = hochgeladen(ergebnisse);
            if (liste.length === 0) return;
            setHochladen(false);
            // Ticket 395: Ein Ordner kommt flach in die Session. Die Grenze von 200 Seiten prüft der Server je Dokument.
            for (const neu of liste) {
              nachEinlesenHinzufuegen(zurSession, neu.id, () => {
                melden(t("kontext.auswahl.fehler", { name: neu.dateiname }));
              });
            }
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
  const [zu, setZu] = useLeistenzustand("fehler.zu", false);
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
        <Icon name={INHALT_SYMBOL.fehler} groesse={16} className="leise-symbol" />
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
const SUCH_ARTEN = ["notizen", "mitschriften", "sessions", "karten", "lernziele", "diagramme", "skizzen", "tagebuch"] as const satisfies readonly InhaltArt[];

/** Höchstens so viele Treffer pro Art, damit die Dokumente darunter sichtbar bleiben. Startwert ohne Evidenz. */
const TREFFER_PRO_ART = 5;

/** Zeichen Text um das erste gefundene Wort in der Zeile unter dem Titel. */
const UMFELD = 60;

/** Ticket 323: der Text um die Stelle, an der die Anfrage zuerst passt (`ersteStelle`). Passt sie nicht, sein Anfang. */
function umfeld(text: string, anfrage: string): string {
  const flach = text.replace(/\s+/g, " ").trim();
  const stelle = ersteStelle(flach, anfrageZerlegen(anfrage));
  const von = Math.max(0, (stelle?.von ?? 0) - VOR_HOECHSTENS);
  return `${von > 0 ? "… " : ""}${flach.slice(von, von + VOR_HOECHSTENS + UMFELD)}`;
}

type SuchArt = (typeof SUCH_ARTEN)[number];

/** Ticket 320: die Kategorien der Suche in der Reihenfolge der Vorlage. */
const KATEGORIEN = ["alle", "dokumente", "notizen", "mitschriften", "sessions", "karten", "lernziele", "diagramme", "skizzen", "tagebuch", "nicht_zugeordnet"] as const;
type Kategorie = (typeof KATEGORIEN)[number];
/** Ticket 483: die Auswahl für ein E-Learning in der Trefferliste. */
interface ElWahl {
  gewaehlt: ELearningMaterial[];
  umschalten: (m: ELearningMaterial) => void;
}

/** Ticket 483: der Knopf an einem Treffer, der ihn zum E-Learning hinzufügt oder wieder entfernt. Ohne Material keiner. */
function ZumELearningKnopf(props: { wahl: ElWahl; material: ELearningMaterial | null }) {
  const t = useT();
  const { wahl, material } = props;
  if (!material) return null;
  const drin = wahl.gewaehlt.some((x) => x.art === material.art && x.id === material.id);
  return (
    <button
      type="button"
      className={drin ? "treffer-wahl an" : "treffer-wahl"}
      aria-pressed={drin}
      aria-label={`${t("leiste.suche.zum_e_learning")}: ${material.titel}`}
      title={t("leiste.suche.zum_e_learning")}
      onClick={() => {
        wahl.umschalten(material);
      }}
    >
      <Icon name={drin ? "check_circle" : "add_circle"} groesse={17} />
    </button>
  );
}

/** Die Anzahl pro Kategorie. Fehlt eine, ist sie zu dieser Anfrage noch nicht bekannt. */
type Zahlen = Partial<Record<Kategorie, number>>;

/**
 * Ticket 320: die Chips unter dem Suchfeld im Vollbild, nach der Vorlage `work/prototyp-verbrauch-suche-nebenfenster.html`,
 * Reiter "Suche": Symbol, Name und Anzahl. Ein Chip mit 0 lässt sich nicht wählen, ausser "Alle" und "Nicht zugeordnet":
 * Dessen Zahl ist ohne eingeschalteten Filter nur eine Untergrenze, siehe `Trefferliste`.
 */
function Kategoriechips(props: { kategorie: Kategorie; zahlen: Zahlen; ortlosZahl: number | undefined; waehlen: (k: Kategorie) => void }) {
  const t = useT();
  return (
    <div className="leiste-filter">
      {KATEGORIEN.map((k) => {
        const zahl = k === "nicht_zugeordnet" ? (props.ortlosZahl ?? props.zahlen[k]) : props.zahlen[k];
        const name =
          k === "alle" ? t("leiste.suche.filter.alle") : k === "dokumente" ? t("leiste.suche.filter.dokumente") : k === "nicht_zugeordnet" ? t("leiste.nicht_zugeordnet") : t(`leiste.inhalte.${k}`);
        return (
          <button
            key={k}
            type="button"
            className={props.kategorie === k ? "chip an" : "chip"}
            aria-pressed={props.kategorie === k}
            disabled={zahl === 0 && k !== "alle" && k !== "nicht_zugeordnet" && props.kategorie !== k}
            {...(k === "nicht_zugeordnet" ? { title: t("leiste.suche.filter_nicht_zugeordnet") } : {})}
            onClick={() => {
              props.waehlen(k);
            }}
          >
            {k !== "alle" && <Icon name={INHALT_SYMBOL[k]} groesse={15} className="chip-symbol" />}
            {name}
            {zahl !== undefined && <span className="chip-zahl">{String(zahl)}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Ticket 320: Rechts am Treffer steht nur das Symbol seiner Art. Das Wort tragen `title` und `aria-label`. */
function TrefferSymbol(props: { art: SuchArt | "dokumente" }) {
  const t = useT();
  const wort = t(`leiste.suche.art.${props.art}`);
  return (
    <span className="treffer-symbol" role="img" title={wort} aria-label={wort}>
      <Icon name={INHALT_SYMBOL[props.art]} groesse={18} />
    </span>
  );
}

/**
 * Die Treffer der Suche. Ticket 187: zuerst die eigenen Inhalte, also Notizen, Mitschriften, Sessions, Karten, Lernziele,
 * Diagramme, Skizzen und das Tagebuch (Ticket 587), gesucht im Browser über Titel und Text. Ticket 323: als Freitext mit Wortfolgen in
 * Anführungszeichen (`freitextFiltern`), nicht wie auf den Seiten unter Inhalte, wo jedes Wort vorkommen muss.
 * Darunter die Treffer der Suche auf dem Server in allen Dokumenten der Person (Ticket 14), wie die Ergebnisliste im Mockup:
 * Name, darunter Seite und Ausschnitt als schlichter Text wie die Zeile im Mockup, ohne Gelb (Ticket 124).
 * Ein Klick öffnet das Dokument an der Stelle. Ticket 82: Ein Treffer im Dateinamen zeigt darunter Art und Seitenzahl wie
 * die Quelle im Mockup und öffnet Seite 1. Liegt das Dokument unter "Nicht zugeordnet", steht das vorn in der Zeile, wo
 * das Mockup bei anderen Treffern das Thema nennt. Die Treffer aus dem Reiter "Alle Dokumente" im Viewer stehen seit Ticket 396 im Viewer selbst.
 *
 * Ticket 320: Rechts an jedem Treffer steht das Symbol seiner Art statt des Worts. Die Liste zeigt nur die gewählte
 * Kategorie. Höchstens fünf pro Art gilt nur unter "Alle", wo die Dokumente darunter sichtbar bleiben sollen; eine
 * gewählte Art zeigt alle ihre Treffer. Die Liste meldet die Anzahl pro Kategorie, "Alle" als Summe der Arten und
 * Dokumente wie in der Vorlage. Für "Nicht zugeordnet" schätzt sie ohne eigene Anfrage an den Server, die Embedding und
 * Reranker kosten würde: Dokumente ohne Ort, in deren Namen jedes Wort steht oder die die Suche hier im Text findet, und
 * passende Notizen ohne Ort. Die gefilterte Suche kann mehr finden. Ist "Nicht zugeordnet" an, sucht die Liste nicht auf
 * dem Server und zeigt nichts.
 */
function Trefferliste(props: {
  anfrage: string;
  kategorie: Kategorie;
  /** Im Vollbild schätzt die Liste auch die Zahl unter "Nicht zugeordnet". */
  mitOrtlosen: boolean;
  /** Die Notizen ohne Thema und Ordner. */
  notizenOhneOrt: string[];
  zahlenMelden: (anfrage: string, zahlen: Zahlen) => void;
  oeffnen: (treffer: Suchtreffer) => void;
  eintragOeffnen: (art: InhaltArt, eintrag: InhaltEintrag) => void;
  /** Ticket 200: Treffer lassen sich zu dieser Session hinzufügen. */
  zurSession?: ZurSession;
  /** Ticket 483: Treffer lassen sich zum E-Learning hinzufügen. */
  elWahl?: ElWahl;
  melden: (text: string, stoerung?: boolean) => void;
}) {
  const t = useT();
  const { sprache } = useSprache();
  const { anfrage, kategorie, mitOrtlosen, zahlenMelden } = props;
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
  /** Ticket 483: Material für ein E-Learning sind eigene Notizen und Mitschriften, dazu die Dokumente weiter unten. */
  const materialFuer = (art: InhaltArt, eintrag: InhaltEintrag): ELearningMaterial | null => {
    const titel = eintrag.titel.trim() === "" ? t("notiz.unbenannt") : eintrag.titel;
    if (art === "notizen") return { art: "notiz", id: eintrag.id, titel };
    if (art === "mitschriften" && eintrag.sessionId) return { art: "mitschrift", id: eintrag.sessionId, titel };
    return null;
  };
  const [ergebnis, setErgebnis] = useState<{ anfrage: string; treffer: Suchtreffer[] | null; vorbereitet: boolean } | null>(null);
  /** Die eigenen Inhalte pro Art, einmal gelesen, sobald die Person sucht. */
  const [inhalte, setInhalte] = useState<{ art: SuchArt; eintraege: InhaltEintrag[] }[]>([]);
  /** Ticket 320: die Dokumente ohne Ort, für die Zahl unter "Nicht zugeordnet". */
  const [ortlose, setOrtlose] = useState<Dokument[] | null>(null);
  const aufDemServer = kategorie !== "nicht_zugeordnet";

  useEffect(() => {
    void Promise.all(SUCH_ARTEN.map(async (art) => ({ art, ergebnis: await inhalteLaden(art) }))).then((alle) => {
      setInhalte(alle.flatMap((a) => (a.ergebnis.ok ? [{ art: a.art, eintraege: a.ergebnis.wert }] : [])));
    });
  }, []);
  useEffect(() => {
    if (!mitOrtlosen) return;
    void dokumenteLaden(null).then((d) => {
      if (d.ok) setOrtlose(d.wert);
    });
  }, [mitOrtlosen]);
  const gefunden = inhalte.map(({ art, eintraege }) => ({ art, eintraege: freitextFiltern(eintraege.map((e) => mitTagebuchTitel(t, sprache, e)), anfrage) }));

  /** Die letzte Anfrage, die der Server beantwortet hat. Nach "Nicht zugeordnet" zurück fragt die Liste nicht neu. */
  const beantwortet = useRef<string | null>(null);
  useEffect(() => {
    if (!aufDemServer || beantwortet.current === anfrage) return;
    let gueltig = true;
    const uhr = window.setTimeout(() => {
      void suchen(anfrage).then((antwort) => {
        if (gueltig) {
          if (antwort.ok) beantwortet.current = anfrage;
          setErgebnis({
            anfrage,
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
  }, [anfrage, aufDemServer]);

  const dokumente = ergebnis?.anfrage === anfrage ? ergebnis.treffer : undefined;
  const zahlen: Zahlen = Object.fromEntries(gefunden.map(({ art, eintraege }) => [art, eintraege.length]));
  if (dokumente) {
    zahlen.dokumente = dokumente.length;
    zahlen.alle = dokumente.length + gefunden.reduce((summe, g) => summe + g.eintraege.length, 0);
  }
  if (mitOrtlosen && ortlose !== null && dokumente) {
    const ids = new Set(ortlose.filter((d) => imNamen(d.dateiname, anfrage)).map((d) => d.id));
    for (const tr of dokumente) if (tr.nichtZugeordnet) ids.add(tr.dokumentId);
    const ohneOrt = new Set(props.notizenOhneOrt);
    const notizen = gefunden.find((g) => g.art === "notizen")?.eintraege.filter((e) => ohneOrt.has(e.id)).length ?? 0;
    zahlen.nicht_zugeordnet = ids.size + notizen;
  }
  const zahlenText = JSON.stringify(zahlen);
  useEffect(() => {
    zahlenMelden(anfrage, JSON.parse(zahlenText) as Zahlen);
    // zahlenMelden ist bei jedem Zeichnen neu; massgeblich sind die Zahlen.
  }, [anfrage, zahlenText]);

  if (kategorie === "nicht_zugeordnet") return null;
  if (ergebnis?.anfrage !== anfrage) return <div className="leiste-inhalt" />;
  const eigene = gefunden.flatMap(({ art, eintraege }) =>
    kategorie === "alle" ? eintraege.slice(0, TREFFER_PRO_ART).map((eintrag) => ({ art, eintrag })) : kategorie === art ? eintraege.map((eintrag) => ({ art, eintrag })) : [],
  );
  const mitDokumenten = kategorie === "alle" || kategorie === "dokumente";
  const ausDokumenten = mitDokumenten ? (ergebnis.treffer ?? []) : [];
  return (
    <div className="leiste-inhalt">
      {/* Ticket 30: Solange ein Dokument noch keine Embeddings hat, findet die Suche dort nur gleiche Wörter. */}
      {ergebnis.vorbereitet && <p className="leiste-nichts">{t("leiste.suche.vorbereitet")}</p>}
      {ergebnis.treffer === null && mitDokumenten ? (
        <p className="leiste-nichts">{t("leiste.suche.fehler")}</p>
      ) : ausDokumenten.length === 0 && eigene.length === 0 ? (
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
                <span className="treffer-text">
                  <span className="treffer-titel">{eintrag.titel.trim() === "" ? t("notiz.unbenannt") : eintrag.titel}</span>
                  <span className="treffer-unter">
                    {eintrag.ort !== "" && `${eintrag.ort} · `}
                    {/* Der Mermaid-Code eines Diagramms und die Szene einer Skizze sind kein Lesetext. */}
                    {art !== "diagramme" && umfeld(eintrag.text, anfrage)}
                  </span>
                </span>
                <TrefferSymbol art={art} />
              </button>
              {props.elWahl
                ? <ZumELearningKnopf wahl={props.elWahl} material={materialFuer(art, eintrag)} />
                : hinzufuegen(aenderungFuer(art, eintrag), eintrag.titel.trim() === "" ? t("notiz.unbenannt") : eintrag.titel)}
            </li>
          ))}
          {ausDokumenten.map((tr) => {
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
                  <span className="treffer-text">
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
                  </span>
                  <TrefferSymbol art="dokumente" />
                </button>
                {props.elWahl ? (
                  <ZumELearningKnopf wahl={props.elWahl} material={{ art: "dokument", id: tr.dokumentId, titel: tr.dateiname }} />
                ) : (
                  hinzufuegen({ art: "dokument", id: tr.dokumentId, zustand: "an" }, tr.dateiname)
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

const REITER = ["ordner", "inhalte"] as const;
/** Ticket 397: die Arten, deren Zahl die Seitenleiste von der Liste der Art holt; Notizen und Skizzen hat sie schon. */
const ZAEHL_ARTEN = ["karten", "lernziele", "mitschriften", "diagramme", "quellen", "sessions", "todos", "tagebuch"] as const satisfies readonly InhaltArt[];
type Reiter = (typeof REITER)[number];

/** Die Gruppen des Reiters "Inhalte" in der Reihenfolge des Mockups. */
const INHALTE_GRUPPEN = [
  { titel: "artefakte", eintraege: ["karten", "mitschriften", "diagramme", "quellen"] },
  { titel: "prozess", eintraege: ["lernziele", "fehler", "sessions"] },
  { titel: "selbst_erstellt", eintraege: ["notizen", "skizzen", "todos", "tagebuch"] },
] as const;

/**
 * Ticket 350: die Arten, an denen beim Darüberfahren ein Plus erscheint, mit seinem Tooltip. Es fehlt bei "Fehler", wie
 * vom Gründer gewünscht, und bei Mitschriften und Lernzielen: Beide entstehen nur in einem Thema oder einer Session, so
 * wie der Reiter "Ordner" an der Mitschrift kein Plus hat. Ticket 582: Ins Tagebuch schreibt die Person im Kalender.
 */
export const PLUS_ARTEN = {
  karten: "wiederholen.neue_karte",
  diagramme: "inhalte.diagramme.eigenes",
  quellen: "start.erstellen.dokument",
  sessions: "leiste.plus_session",
  notizen: "leiste.inhalte.neue_notiz",
  skizzen: "inhalte.neue_skizze",
  todos: "todo.neu",
} as const satisfies Partial<Record<InhaltArt, Schluessel>>;
export type PlusArt = keyof typeof PLUS_ARTEN;
const istPlusArt = (art: string): art is PlusArt => art in PLUS_ARTEN;

/**
 * Reiter "Inhalte": Gruppen und Einträge wie im Mockup. Ein Eintrag mit Seite öffnet sie wie im Mockup (Ticket 36):
 * jede Art in `inhaltArtSchema`, dazu Diagramme (Ticket 152), Quellen und Sessions (Ticket 157). Jede Art
 * zeigt ihre Zahl (Ticket 397). "Fehler" öffnet "Meine Fehler" (Ticket 33). Vor jedem Eintrag steht sein Symbol wie im Mockup (Ticket 320).
 * Ticket 350: Rechts erscheint beim Darüberfahren das Plus wie im Reiter "Ordner", siehe `PLUS_ARTEN`.
 */
function InhalteGruppen(props: {
  artZahlen: Partial<Record<string, number>>;
  notizen: NotizKurz[];
  skizzen: SkizzeKurz[];
  inhalteOeffnen: (art: InhaltArt) => void;
  fehlerOeffnen: () => void;
  neuAnlegen: (art: PlusArt) => void;
}) {
  const t = useT();
  const anzahl: Partial<Record<string, number>> = { ...props.artZahlen, notizen: props.notizen.length, skizzen: props.skizzen.length };
  return (
    <>
      {INHALTE_GRUPPEN.map((g) => (
        <div key={g.titel} className="inhalte-gruppe">
          <div className="leiste-titel">
            <span>{t(`leiste.inhalte.${g.titel}`)}</span>
          </div>
          {g.eintraege.map((e) => {
            const art = inhaltArtSchema.safeParse(e);
            if (e === "fehler") {
              return (
                <div key={e} className="zeile">
                  <button type="button" className="inhalte-eintrag" onClick={props.fehlerOeffnen}>
                    <Icon name={INHALT_SYMBOL[e]} groesse={18} className="inhalte-symbol" />
                    <span className="text">{t(`leiste.inhalte.${e}`)}</span>
                    {anzahl.fehler !== undefined && <span className="anzahl">{String(anzahl.fehler)}</span>}
                  </button>
                </div>
              );
            }
            if (!art.success) {
              return (
                <span key={e} className="inhalte-eintrag">
                  <Icon name={INHALT_SYMBOL[e]} groesse={18} className="inhalte-symbol" />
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
                    <Icon name={INHALT_SYMBOL[e]} groesse={18} className="inhalte-symbol" />
                    <span className="text">{t(`leiste.inhalte.${e}`)}</span>
                    {zahl !== undefined && <span className="anzahl">{String(zahl)}</span>}
                  </button>
                  {istPlusArt(e) && (
                    <ZeilenAktionen
                      name={t(`leiste.inhalte.${e}`)}
                      punkte={[]}
                      plus={{
                        name: t(PLUS_ARTEN[e]),
                        tun: () => {
                          props.neuAnlegen(e);
                        },
                      }}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </>
  );
}
