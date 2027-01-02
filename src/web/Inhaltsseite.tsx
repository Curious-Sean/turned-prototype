import { useCallback, useEffect, useState } from "react";
import { abhaengigkeiten, aenderungMelden, useStand } from "./aenderungen";
import { inhalteFiltern } from "../shared/inhalte-suche";
import type { InhaltArt, InhaltEintrag, ThemenUebersicht, WiederholKarte } from "../shared/schemas";
import { todosOrdnen } from "../shared/todos";
import { antwortDiagrammeSpeichern, diagrammAnlegen, inhalteLaden, inPapierkorbLegen, karteLoeschen, lernzielLoeschen, mitschriftEintragen, skizzeBildAdresse, skizzeLaden, themenLaden } from "./api";
import { TodoFormular, Todoliste } from "./Todos";
import { TagesTodosAbschnitt } from "./TagesTodos";
import { Tagebuchliste } from "./Tagebuchliste";
import { Info } from "./Rahmenfelder";
import { Skizzeneditor, type Vorlage } from "./Skizzeneditor";
import { Diagramm } from "./TurnyFragen";
import type { Schluessel } from "../shared/woerterbuch/de";
import { PLUS_ARTEN } from "./Seitenleiste";
import { useSprache, useT } from "./sprache";
import { DokumentLoeschen } from "./DokumentLoeschen";
import { Loeschen } from "./Loeschen";
import { AuswahlBereich, Auswahlleiste, Kaestchen } from "./Mehrfachauswahl";
import { SessionLoeschen } from "./SessionLoeschen";
import { Fehlermeldung } from "./Meldefenster";
import { Icon } from "./Icon";

/** Was diese Seite über das Plus der Seitenleiste anlegt. Diagramme, Skizzen und Todos haben hier einen eigenen Knopf. */
const ANLEGEN = ["karten", "sessions", "quellen", "notizen"] as const;
type Anlegen = (typeof ANLEGEN)[number];
const hatAnlegen = (art: InhaltArt): art is Anlegen => ANLEGEN.some((a) => a === art);

/** Länge des Textauszugs unter dem Titel eines Eintrags. */
const AUSZUG_ZEICHEN = 160;

/**
 * Kopf jeder Seite (Ticket 281, entschieden am 20.12.2026 vom Gründer): Überschrift, rechts daneben der Knopf zum
 * Hinzufügen mit Plus und Beschriftung im dunkelgrünen Kasten, darunter das Suchfeld.
 * Eine Seite unter Inhalte (Ticket 36): Überschrift, Zahl und Suchfeld wie die Seiten "Karten", "Lernziele",
 * "Mitschriften" und "Skizzen" im Mockup. Die Suche läuft im Browser über Titel und Text (01-architektur.md, "Drei Arten
 * von Suche"). Skizzen stehen als Raster mit Bild und "Bearbeiten" wie im Mockup; Bearbeiten überschreibt die Skizze
 * (Ticket 131). Die übrigen Arten stehen als Liste mit Titel, Thema und Textauszug; Stand, Fälligkeit und Reiter der
 * Mockup-Seiten bringt Ticket 152. Quellen und Sessions (Ticket 157) haben im Mockup keine Seite: Quellen stehen als Tabelle
 * wie die Karten, Sessions als Karten wie die Mitschriften. Todos (Ticket 108) fehlen im Mockup: Sie stehen als Liste wie
 * die Notizen, mit Ring und Punkt nach TaskNotes, offene und wichtige zuerst (`todosOrdnen`).
 */
export function Inhaltsseite(props: {
  art: InhaltArt;
  oeffnen: (eintrag: InhaltEintrag) => void;
  /** Ticket 152: fragt eine Karte allein ab, wie TL.startItem im Mockup. */
  abfragen: (karte: WiederholKarte) => void;
  zurAuswahl: () => void;
  /** Ticket 152: öffnet ein Diagramm im Editor, etwa nach "Eigenes Diagramm". */
  diagrammOeffnen: (id: string) => void;
  /** Ticket 187: die Anfrage, mit der die Seite aufgeht, etwa aus der Suche der Seitenleiste. */
  anfrage: string;
  /** Tickets 188 und 628: legt dasselbe an wie das Plus dieser Art in der Seitenleiste. */
  anlegen: (art: Anlegen) => void;
  /** Ticket 350: Die Seite öffnet mit offenem "+ Neue Skizze" oder "+ Neues Todo", aus dem Plus der Seitenleiste. */
  neu: boolean;
  /** Ticket 654: Ein Eintrag kam aus der Übersicht in den Papierkorb. */
  geloescht: () => void;
}) {
  const t = useT();
  const [eintraege, setEintraege] = useState<InhaltEintrag[] | null>(null);
  const [anfrage, setAnfrage] = useState(props.anfrage);
  const [fehler, setFehler] = useState(false);
  const { art } = props;

  /** Ticket 359: zählt das Laden. Der Abschnitt "Heute" lädt dann mit, etwa nach einem neuen Todo. */
  const [geladen, setGeladen] = useState(0);
  const laden = useCallback(async () => {
    setGeladen((n) => n + 1);
    const ergebnis = await inhalteLaden(art);
    setFehler(!ergebnis.ok);
    if (ergebnis.ok) setEintraege(ergebnis.wert);
  }, [art]);

  // Auch nach Änderungen von ausserhalb dieser Seite, etwa in der Seitenleiste oder über das Plus.
  const stand = useStand(...abhaengigkeiten(art));
  useEffect(() => {
    void laden();
  }, [laden, stand]);

  // Ticket 108: Themen und Ordner für den Ort eines Todos.
  const [orte, setOrte] = useState<ThemenUebersicht>({ themen: [], ordner: [] });
  const [neuesTodo, setNeuesTodo] = useState(props.neu && props.art === "todos");
  const orteStand = useStand("themen", "ordner");
  useEffect(() => {
    if (art !== "todos") return;
    void themenLaden().then((e) => {
      if (e.ok) setOrte(e.wert);
    });
  }, [art, orteStand]);

  const geloescht = () => {
    props.geloescht();
    // Damit liest auch diese Seite neu.
    aenderungMelden(art);
  };

  // Ticket 793: die angekreuzten Einträge, null ausserhalb von "Auswählen". Was inzwischen fehlt, zählt nicht mehr. Ein
  // Diagramm, das nur im Chat oder in einer Mitschrift steht, hat keinen eigenen Eintrag zum Löschen.
  const [angekreuzt, setAngekreuzt] = useState<string[] | null>(null);
  const loeschbar = new Set(eintraege?.filter((e) => e.diagramm?.gespeichert !== false).map((e) => e.id));
  const gewaehlt = angekreuzt?.filter((id) => loeschbar.has(id)) ?? null;

  const [filter, setFilter] = useState<Filter>("alle");
  const name = t(`leiste.inhalte.${art}`);
  const gefunden = eintraege ? inhalteFiltern(eintraege, anfrage) : [];
  return (
    <main className="start inhalte-seite">
      <div className="inhalte-kopf">
        <div className="inhalte-kopfzeile">
          <div className="inhalte-titel">
            <h1>{name}</h1>
            {art === "mitschriften" && <span className="leise">{t("inhalte.mitschriften.unterzeile")}</span>}
            {eintraege && art !== "lernziele" && art !== "mitschriften" && art !== "diagramme" && (
              <span className="leise">
                {art === "karten"
                  ? t("inhalte.karten.anzahl", { gefunden: String(gefunden.length), gesamt: String(eintraege.length) })
                  : t("inhalte.anzahl", { anzahl: String(eintraege.length) })}
              </span>
            )}
          </div>
          {(loeschbar.size > 0 || angekreuzt) && (
            <button
              type="button"
              className="inhalte-knopf"
              aria-pressed={angekreuzt !== null}
              onClick={() => {
                setAngekreuzt(angekreuzt ? null : []);
              }}
            >
              <Icon name={angekreuzt ? "check" : "checklist"} groesse={17} />
              {t(angekreuzt ? "start.liste.fertig" : "inhalte.auswahl.auswaehlen")}
            </button>
          )}
          {art === "diagramme" && <EigenesDiagramm oeffnen={props.diagrammOeffnen} />}
          {art === "skizzen" && <NeueSkizze offen={props.neu} gespeichert={() => void laden()} />}
          {art === "todos" && (
            <button
              type="button"
              className="inhalte-knopf dunkel"
              aria-expanded={neuesTodo}
              onClick={() => {
                setNeuesTodo(!neuesTodo);
              }}
            >
              <Icon name="add" groesse={17} />
              {t("todo.neu")}
            </button>
          )}
          {art === "karten" && (
            <button type="button" className="inhalte-knopf" onClick={props.zurAuswahl}>
              <Icon name="check_box" groesse={17} />
              {t("inhalte.karten.zur_auswahl")}
            </button>
          )}
          {hatAnlegen(art) && (
            <button type="button" className="inhalte-knopf dunkel" onClick={() => { props.anlegen(art); }}>
              <Icon name="add" groesse={17} />
              {t(PLUS_ARTEN[art])}
            </button>
          )}
        </div>
        <div className="inhalte-suchzeile">
          <label className="inhalte-suche">
            <Icon name="search" groesse={18} className="leise-symbol" />
            <input
              type="search"
              value={anfrage}
              placeholder={t(`inhalte.suche.${art}`)}
              aria-label={t(`inhalte.suche.${art}`)}
              onChange={(e) => {
                setAnfrage(e.target.value);
              }}
            />
          </label>
          {art === "lernziele" && eintraege && (
            <Reiter
              namen={LERNZIEL_REITER}
              filter={filter}
              setFilter={setFilter}
              anzahlen={anzahlen(eintraege, (e) => (e.lernziel?.mitschriften.length ?? 0) > 0)}
              hilfe={t("inhalte.lernziele.reiter_hilfe")}
              standHilfe
            />
          )}
          {art === "diagramme" && eintraege && (
            <Reiter
              namen={DIAGRAMM_REITER}
              filter={filter}
              setFilter={setFilter}
              anzahlen={anzahlen(eintraege, (e) => e.diagramm?.inMitschrift ?? false)}
              hilfe={t("inhalte.diagramme.reiter_hilfe")}
            />
          )}
        </div>
      </div>
      {gewaehlt && (
        <Auswahlleiste
          art={art}
          gewaehlt={gewaehlt}
          setGewaehlt={setAngekreuzt}
          teilweise={() => {
            aenderungMelden(art);
          }}
          geloescht={() => {
            setAngekreuzt(null);
            geloescht();
          }}
        />
      )}
      {fehler && <Fehlermeldung text={t("fehler.allgemein")} />}
      {art === "todos" && neuesTodo && (
        <TodoFormular
          themen={orte.themen}
          ordner={orte.ordner}
          fertig={() => {
            setNeuesTodo(false);
            void laden();
          }}
          abbrechen={() => {
            setNeuesTodo(false);
          }}
        />
      )}
      {art === "todos" && <TagesTodosAbschnitt neu={geladen} themen={orte.themen} ordner={orte.ordner} />}
      <AuswahlBereich gewaehlt={gewaehlt} setGewaehlt={setAngekreuzt}>
      {art === "karten" ? (
        eintraege && <Kartentabelle name={name} eintraege={gefunden} abfragen={props.abfragen} geloescht={geloescht} />
      ) : art === "lernziele" ? (
        eintraege && (
          <Lernzielgruppen
            eintraege={gefunden.filter((e) => passt(filter, (e.lernziel?.mitschriften.length ?? 0) > 0))}
            oeffnen={props.oeffnen}
            geloescht={geloescht}
          />
        )
      ) : eintraege && eintraege.length === 0 && art === "skizzen" ? (
        <p className="leise">{t("skizze.keine")}</p>
      ) : eintraege && eintraege.length === 0 && art === "todos" ? (
        <p className="leise">{t("todo.keine")}</p>
      ) : art === "tagebuch" ? (
        eintraege && <Tagebuchliste name={name} eintraege={eintraege} anfrage={anfrage} oeffnen={props.oeffnen} geloescht={geloescht} />
      ) : eintraege && gefunden.length === 0 ? (
        <p className="leise">{t("inhalte.nichts")}</p>
      ) : art === "diagramme" ? (
        eintraege && (
          <Diagrammraster
            name={name}
            eintraege={gefunden.filter((e) => passt(filter, e.diagramm?.inMitschrift ?? false))}
            oeffnen={props.oeffnen}
            gespeichert={() => void laden()}
            geloescht={geloescht}
          />
        )
      ) : art === "todos" ? (
        <Todoliste name={name} todos={todosOrdnen(gefunden)} themen={orte.themen} ordner={orte.ordner} geaendert={() => void laden()} />
      ) : art === "quellen" ? (
        <Quellentabelle name={name} eintraege={gefunden} oeffnen={props.oeffnen} geloescht={() => void laden()} />
      ) : art === "sessions" ? (
        <ul className="skizzen-raster mitschriften-raster" aria-label={name}>
          {gefunden.map((e) => (
            <Sessionkarte key={e.id} eintrag={e} oeffnen={props.oeffnen} geloescht={geloescht} />
          ))}
        </ul>
      ) : art === "mitschriften" ? (
        <ul className="skizzen-raster mitschriften-raster" aria-label={name}>
          {gefunden.map((e) => (
            <Mitschriftkarte key={e.id} eintrag={e} oeffnen={props.oeffnen} geloescht={geloescht} />
          ))}
        </ul>
      ) : art === "skizzen" ? (
        <ul className="skizzen-raster" aria-label={name}>
          {gefunden.map((e) => (
            <Skizzenkarte key={e.id} eintrag={e} gespeichert={() => void laden()} />
          ))}
        </ul>
      ) : (
        <ul className="inhalte-liste" aria-label={name}>
          {gefunden.map((e) => (
            <li key={e.id}>
              <Kaestchen id={e.id} name={e.titel || t("notiz.unbenannt")} />
              <button
                type="button"
                onClick={() => {
                  props.oeffnen(e);
                }}
              >
                <span className="inhalte-liste-titel">{e.titel || t("notiz.unbenannt")}</span>
                {e.ort !== "" && <span className="inhalte-liste-ort">{e.ort}</span>}
                {e.text !== "" && <span className="inhalte-liste-text">{auszug(e.text)}</span>}
              </button>
              <Loeschen nurIcon frage="notiz.loeschen_frage" loeschen={() => inPapierkorbLegen("notiz", e.id)} geloescht={geloescht} />
            </li>
          ))}
        </ul>
      )}
      </AuswahlBereich>
    </main>
  );
}

/**
 * Die Karten als Tabelle wie die Mockup-Seite "Karten": Karte mit Thema und Kurznummer, Stand des Lernziels, Fälligkeit
 * und "Abfragen". Ein Klick auf die Karte öffnet sie selbst wie "Abfragen" (Nutzer, 14.12.2026, Ticket 152).
 */
function Kartentabelle(props: { name: string; eintraege: InhaltEintrag[]; abfragen: (karte: WiederholKarte) => void; geloescht: () => void }) {
  const t = useT();
  const karten = props.eintraege.flatMap((e) => (e.karte ? [e.karte] : []));
  return (
    <section className="karten-seite">
      <table className="karten-tabelle" aria-label={props.name}>
        <thead>
          <tr>
            <th>{t("inhalte.karten.karte")}</th>
            <th>{t("inhalte.karten.stand")}</th>
            <th>{t("inhalte.karten.faellig")}</th>
            <th aria-label={t("loeschen")} />
          </tr>
        </thead>
        <tbody>
          {karten.map((k) => {
            const tage = tageBisFaellig(k.faellig);
            return (
              <tr key={k.id}>
                <td>
                  <div className="auswahl-zeile">
                  <Kaestchen id={k.id} name={k.frage} />
                  <button
                    type="button"
                    className="karten-frage"
                    onClick={() => {
                      props.abfragen(k);
                    }}
                  >
                    <span className="karten-frage-text">{k.frage}</span>
                    <span className="karten-frage-ort">
                      {`${k.thema ?? t("lernziel.ohne_thema")} · ${k.kurznummer}`}
                      {k.unklar && (
                        <>
                          {" · "}
                          <strong>?</strong>
                        </>
                      )}
                    </span>
                  </button>
                  </div>
                </td>
                <td>
                  <span className={`stand stand-${k.stand}`}>{t(`stand.${k.stand}`)}</span>
                </td>
                <td className={tage <= 0 ? "karten-faellig jetzt" : "karten-faellig"}>
                  {tage < 0
                    ? t("inhalte.karten.ueberfaellig", { tage: String(-tage) })
                    : tage === 0
                      ? t("inhalte.karten.heute_faellig")
                      : t("inhalte.karten.in_tagen", { tage: String(tage) })}
                </td>
                <td>
                  <div className="karten-knoepfe">
                  <button
                    type="button"
                    className="karten-abfragen"
                    title={t("inhalte.karten.abfragen")}
                    aria-label={t("inhalte.karten.abfragen")}
                    onClick={() => {
                      props.abfragen(k);
                    }}
                  >
                    <Icon name="play_arrow" groesse={18} />
                  </button>
                  <Loeschen nurIcon frage="karten.loeschen_frage" loeschen={() => karteLoeschen(k.id)} geloescht={props.geloescht} />
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {karten.length === 0 && <p className="leise">{t("inhalte.karten.keine")}</p>}
    </section>
  );
}

/** Die Reiter der Lernziel- und Diagrammseite wie im Mockup: alle, in einer Mitschrift, in keiner. */
type Filter = "alle" | "drin" | "nicht";
const FILTER: Filter[] = ["alle", "drin", "nicht"];
const LERNZIEL_REITER: Record<Filter, Schluessel> = {
  alle: "inhalte.lernziele.alle",
  drin: "inhalte.lernziele.in_mitschrift",
  nicht: "inhalte.lernziele.in_keiner",
};

const DIAGRAMM_REITER: Record<Filter, Schluessel> = {
  alle: "inhalte.diagramme.alle",
  drin: "inhalte.diagramme.in_mitschrift",
  nicht: "inhalte.diagramme.nicht_in_mitschrift",
};

function passt(filter: Filter, drin: boolean): boolean {
  return filter === "alle" || (filter === "drin") === drin;
}

function anzahlen(eintraege: InhaltEintrag[], drin: (e: InhaltEintrag) => boolean): Record<Filter, number> {
  const n = eintraege.filter(drin).length;
  return { alle: eintraege.length, drin: n, nicht: eintraege.length - n };
}

/** Reiter mit Zahl, dahinter die Hilfe als "i" und auf Wunsch die Hilfe zum Stand, wie im Mockup. */
function Reiter(props: {
  namen: Record<Filter, Schluessel>;
  filter: Filter;
  setFilter: (f: Filter) => void;
  anzahlen: Record<Filter, number>;
  hilfe: string;
  standHilfe?: boolean;
}) {
  const t = useT();
  return (
    <div className="inhalte-reiter-zeile">
      <div className="inhalte-reiter" role="group" aria-label={t("inhalte.filter")}>
        {FILTER.map((f) => (
          <button
            key={f}
            type="button"
            className={f === props.filter ? "an" : ""}
            aria-pressed={f === props.filter}
            onClick={() => {
              props.setFilter(f);
            }}
          >
            {t("inhalte.reiter", { name: t(props.namen[f]), anzahl: String(props.anzahlen[f]) })}
          </button>
        ))}
      </div>
      <Info text={props.hilfe} />
      {props.standHilfe && <Info text={t("inhalte.stand_hilfe")} />}
    </div>
  );
}

/**
 * Die Lernziele nach Thema wie die Mockup-Seite "Lernziele": Kurznummer, Wortlaut mit Denkstufe, Stand und die
 * Mitschriften, in denen das Lernziel steht. Ein Klick öffnet die erste davon, sonst das Thema.
 */
function Lernzielgruppen(props: { eintraege: InhaltEintrag[]; oeffnen: (eintrag: InhaltEintrag) => void; geloescht: () => void }) {
  const t = useT();
  const gruppen: { themaId: string; name: string; eintraege: InhaltEintrag[] }[] = [];
  for (const e of props.eintraege) {
    const gruppe = gruppen.find((g) => g.themaId === (e.themaId ?? ""));
    if (gruppe) gruppe.eintraege.push(e);
    // Ticket 292: Lernziele einer Session ohne Thema stehen gemeinsam unter "Ohne Thema".
    else gruppen.push({ themaId: e.themaId ?? "", name: e.themaId === null ? t("lernziel.ohne_thema") : e.ort, eintraege: [e] });
  }
  if (gruppen.length === 0) return <p className="leise">{t("inhalte.nichts")}</p>;
  return (
    <>
      {gruppen.map((g) => (
        <section key={g.themaId} className="lernziel-gruppe" aria-labelledby={`lernziele-${g.themaId}`}>
          <h2 id={`lernziele-${g.themaId}`}>{g.name}</h2>
          {g.eintraege.map((e) => {
            const l = e.lernziel;
            if (!l) return null;
            const drin = l.mitschriften.length > 0;
            return (
              <div key={e.id} className="lernziel-zeile-mit">
                <Kaestchen id={e.id} name={e.titel} />
                <button
                  type="button"
                  className="lernziel-zeile"
                  onClick={() => {
                    props.oeffnen(e);
                  }}
                >
                  <span className="lernziel-nr">{l.kurznummer}</span>
                  <span className="lernziel-text">
                    <span>{e.titel}</span>
                    <span className="lernziel-stufe">{t(`lernziele.denkstufe.${l.denkstufe}`)}</span>
                  </span>
                  <span className={`stand stand-${l.stand}`}>{t(`stand.${l.stand}`)}</span>
                  <span className={drin ? "lernziel-mitschrift drin" : "lernziel-mitschrift"}>
                    {drin ? <Icon name="description" groesse={16} /> : <span aria-hidden="true">–</span>}
                    <span className="lernziel-mitschrift-namen">
                      {drin ? l.mitschriften.map((m) => m.name).join(", ") : t("inhalte.lernziele.keine_mitschrift")}
                    </span>
                  </span>
                </button>
                <Loeschen
                  nurIcon
                  frage="lernziel.loeschen_frage"
                  werte={{ kurz: l.kurznummer }}
                  loeschen={() => lernzielLoeschen(e.id)}
                  geloescht={props.geloescht}
                />
              </div>
            );
          })}
        </section>
      ))}
    </>
  );
}

/**
 * Eine Mitschrift als Karte wie auf der Mockup-Seite "Mitschriften": Name der Session, Status, Thema, Datum, Zahl der
 * Lernziele und Konzepte, bis zu vier Konzepte und "Öffnen". "Öffnen" zeigt die Session im Reiter "Mitschrift".
 */
function Mitschriftkarte(props: { eintrag: InhaltEintrag; oeffnen: (eintrag: InhaltEintrag) => void; geloescht: () => void }) {
  const t = useT();
  const { sprache } = useSprache();
  const m = props.eintrag.mitschrift;
  if (!m) return null;
  const datum = new Intl.DateTimeFormat(sprache, { weekday: "short", day: "2-digit", month: "2-digit" }).format(new Date(m.datum));
  const meta = [
    props.eintrag.ort,
    datum,
    `${String(m.lernziele)} ${t("inhalte.mitschriften.lernziele")}`,
    `${String(m.konzepte.length)} ${t("inhalte.mitschriften.konzepte")}`,
  ].filter((teil) => teil !== "");
  const konzepte = m.konzepte.length > 0 ? m.konzepte.slice(0, 4) : [t("inhalte.mitschriften.keine_konzepte")];
  return (
    <li className="skizzen-karte mitschrift-karte">
      <div className="mitschrift-karte-kopf">
        <Kaestchen id={props.eintrag.id} name={props.eintrag.titel} />
        <span className="skizzen-karte-titel">{props.eintrag.titel}</span>
        <span className={`mitschrift-status ${m.status}`}>{t(`inhalte.mitschriften.status.${m.status}`)}</span>
      </div>
      <span className="mitschrift-karte-meta">{meta.join(" · ")}</span>
      <ul className="mitschrift-karte-konzepte">
        {konzepte.map((k, i) => (
          <li key={i}>{k}</li>
        ))}
      </ul>
      <div className="skizzen-karte-knoepfe">
        <button
          type="button"
          onClick={() => {
            props.oeffnen(props.eintrag);
          }}
        >
          {t("inhalte.oeffnen")}
        </button>
        <Loeschen nurIcon frage="mitschrift.loeschen_frage" loeschen={() => inPapierkorbLegen("mitschrift", props.eintrag.id)} geloescht={props.geloescht} />
      </div>
    </li>
  );
}

/**
 * Die Dokumente als Tabelle wie die Karten (Ticket 157): Dateiname mit Ort darunter, Art und Tag des Hochladens. Ohne
 * Thema und Session steht "Nicht zugeordnet" als Ort. Ein Klick auf den Namen öffnet das Dokument.
 */
function Quellentabelle(props: {
  name: string;
  eintraege: InhaltEintrag[];
  oeffnen: (eintrag: InhaltEintrag) => void;
  /** Ticket 198: Ein Dokument kam über sein × in den Papierkorb. */
  geloescht: () => void;
}) {
  const t = useT();
  const { sprache } = useSprache();
  const tag = new Intl.DateTimeFormat(sprache, { day: "2-digit", month: "2-digit", year: "numeric" });
  return (
    <section className="karten-seite">
      <table className="karten-tabelle quellen-tabelle" aria-label={props.name}>
        <thead>
          <tr>
            <th>{t("inhalte.quellen.quelle")}</th>
            <th>{t("inhalte.quellen.art")}</th>
            <th>{t("inhalte.quellen.hochgeladen")}</th>
            <th aria-label={t("loeschen")} />
          </tr>
        </thead>
        <tbody>
          {props.eintraege.map((e) =>
            e.quelle ? (
              <tr key={e.id}>
                <td>
                  <div className="auswahl-zeile">
                  <Kaestchen id={e.id} name={e.titel} />
                  <button
                    type="button"
                    className="karten-frage"
                    onClick={() => {
                      props.oeffnen(e);
                    }}
                  >
                    <span className="karten-frage-text">{e.titel}</span>
                    <span className="karten-frage-ort">{e.ort || t("leiste.nicht_zugeordnet")}</span>
                  </button>
                  </div>
                </td>
                <td>{t(`upload.art.${e.quelle.art}`)}</td>
                <td className="karten-faellig">{tag.format(new Date(e.quelle.hochgeladen))}</td>
                <td>
                  <DokumentLoeschen id={e.id} dateiname={e.titel} geloescht={props.geloescht} />
                </td>
              </tr>
            ) : null,
          )}
        </tbody>
      </table>
    </section>
  );
}

/**
 * Eine Session als Karte wie die Mitschriften (Ticket 157): Name, Status wie dort, Thema und Datum, "Öffnen". "Öffnen"
 * zeigt die Session.
 */
function Sessionkarte(props: { eintrag: InhaltEintrag; oeffnen: (eintrag: InhaltEintrag) => void; geloescht: () => void }) {
  const t = useT();
  const { sprache } = useSprache();
  const s = props.eintrag.session;
  if (!s) return null;
  const datum = new Intl.DateTimeFormat(sprache, { weekday: "short", day: "2-digit", month: "2-digit" }).format(new Date(s.datum));
  const meta = [props.eintrag.ort, datum].filter((teil) => teil !== "");
  return (
    <li className="skizzen-karte mitschrift-karte">
      <div className="mitschrift-karte-kopf">
        <Kaestchen id={props.eintrag.id} name={props.eintrag.titel} />
        <span className="skizzen-karte-titel">{props.eintrag.titel}</span>
        <span className={`mitschrift-status ${s.status}`}>{t(`inhalte.mitschriften.status.${s.status}`)}</span>
      </div>
      <span className="mitschrift-karte-meta">{meta.join(" · ")}</span>
      <div className="skizzen-karte-knoepfe">
        <button
          type="button"
          onClick={() => {
            props.oeffnen(props.eintrag);
          }}
        >
          {t("inhalte.oeffnen")}
        </button>
        <SessionLoeschen id={props.eintrag.id} geloescht={props.geloescht} />
      </div>
    </li>
  );
}

/** "Eigenes Diagramm" wie im Mockup: legt eines mit Vorlage an und öffnet den Editor. */
function EigenesDiagramm(props: { oeffnen: (id: string) => void }) {
  const t = useT();
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(false);
  return (
    <>
      <button
        type="button"
        className="inhalte-knopf dunkel"
        disabled={laeuft}
        onClick={() => {
          setLaeuft(true);
          void diagrammAnlegen().then((e) => {
            setLaeuft(false);
            if (e.ok) props.oeffnen(e.wert.id);
            else setFehler(true);
          });
        }}
      >
        <Icon name="add" groesse={17} />
        {t("inhalte.diagramme.eigenes")}
      </button>
      {fehler && <Fehlermeldung als="span" text={t("fehler.allgemein")} />}
    </>
  );
}

/**
 * Die Diagramme als Raster wie die Mockup-Seite "Visualisierungen": Titel, Marke, Herkunft, das Bild und "Öffnen". Ein
 * ungespeichertes aus dem Chat hat dazu "Speichern" (Ticket 104) und, solange es nicht drin ist, "In die Mitschrift".
 */
function Diagrammraster(props: {
  name: string;
  eintraege: InhaltEintrag[];
  oeffnen: (eintrag: InhaltEintrag) => void;
  gespeichert: () => void;
  geloescht: () => void;
}) {
  const t = useT();
  if (props.eintraege.length === 0) return <p className="leise">{t("inhalte.nichts")}</p>;
  return (
    <ul className="skizzen-raster diagramme-raster" aria-label={props.name}>
      {props.eintraege.map((e, i) => {
        const d = e.diagramm;
        if (!d) return null;
        const marke = d.inMitschrift ? "in_mitschrift" : d.gespeichert ? "gespeichert" : "nicht_gespeichert";
        const quelle =
          d.herkunft === "eigen" ? t("inhalte.diagramme.quelle.eigen") : `${t(`inhalte.diagramme.quelle.${d.herkunft}`)} · ${e.ort}`;
        return (
          <li key={`${e.id}-${String(i)}`} className="skizzen-karte diagramm-karte">
            <div className="mitschrift-karte-kopf">
              {d.gespeichert && <Kaestchen id={e.id} name={e.titel || t("inhalte.diagramme.ohne_titel")} />}
              <span className="skizzen-karte-titel">{e.titel || t("inhalte.diagramme.ohne_titel")}</span>
              <span className={`diagramm-marke ${marke}`}>{t(`inhalte.diagramme.badge.${marke}`)}</span>
            </div>
            <span className="mitschrift-karte-meta">{quelle}</span>
            <div className="diagramm-karte-bild">
              <Diagramm quelltext={d.quelltext} />
            </div>
            <div className="skizzen-karte-knoepfe">
              {!d.gespeichert && d.nachrichtId && <DiagrammAusChatSpeichern nachrichtId={d.nachrichtId} gespeichert={props.gespeichert} />}
              {!d.gespeichert && !d.inMitschrift && d.nachrichtId && e.sessionId && (
                <InDieMitschrift sessionId={e.sessionId} nachrichtId={d.nachrichtId} fertig={props.gespeichert} />
              )}
              <button
                type="button"
                onClick={() => {
                  props.oeffnen(e);
                }}
              >
                {t("inhalte.oeffnen")}
              </button>
              {/* Ticket 654: Was nur im Chat oder in einer Mitschrift steht, hat keinen eigenen Eintrag zum Löschen. */}
              {d.gespeichert && (
                <Loeschen nurIcon frage="diagramm.loeschen_frage" loeschen={() => inPapierkorbLegen("diagramm", e.id)} geloescht={props.geloescht} />
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** "In die Mitschrift" wie unter der Antwort im Chat (Ticket 28): Das günstige Modell schreibt die Antwort hinein. */
function InDieMitschrift(props: { sessionId: string; nachrichtId: string; fertig: () => void }) {
  const t = useT();
  const [zustand, setZustand] = useState<"bereit" | "laeuft" | "fehler">("bereit");
  return (
    <>
      {zustand === "fehler" && <Fehlermeldung als="span" text={t("fehler.allgemein")} />}
      <button
        type="button"
        disabled={zustand === "laeuft"}
        onClick={() => {
          setZustand("laeuft");
          void mitschriftEintragen(props.sessionId, { nachrichtId: props.nachrichtId }).then((e) => {
            setZustand(e.ok ? "bereit" : "fehler");
            if (e.ok) props.fertig();
          });
        }}
      >
        <Icon name="edit_note" groesse={15} />
        {t(zustand === "laeuft" ? "mitschrift.schreibt" : "mitschrift.hinein")}
      </button>
    </>
  );
}

function DiagrammAusChatSpeichern(props: { nachrichtId: string; gespeichert: () => void }) {
  const t = useT();
  const [laeuft, setLaeuft] = useState(false);
  return (
    <button
      type="button"
      title={t("diagramm.speichern_titel")}
      disabled={laeuft}
      onClick={() => {
        setLaeuft(true);
        void antwortDiagrammeSpeichern(props.nachrichtId).then(() => {
          setLaeuft(false);
          props.gespeichert();
        });
      }}
    >
      {t("notiz.speichern")}
    </button>
  );
}

/** Kalendertage von heute bis zur Fälligkeit, wie im Mockup: negativ ist überfällig, 0 heute. */
function tageBisFaellig(iso: string): number {
  const tag = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((tag(new Date(iso)) - tag(new Date())) / 86_400_000);
}

/** Der Anfang des Texts in einer Zeile, für die Liste. */
function auszug(text: string): string {
  const zeile = text.replace(/\s+/g, " ").trim();
  return zeile.length > AUSZUG_ZEICHEN ? `${zeile.slice(0, AUSZUG_ZEICHEN)} …` : zeile;
}

/**
 * Eine Skizze im Raster: Titel, Bild und "Bearbeiten". Ein Klick aufs Bild öffnet sie ebenso. Ticket 99: "Löschen" wie
 * an Notizen legt sie nach einer Rückfrage in den Papierkorb.
 */
function Skizzenkarte(props: { eintrag: InhaltEintrag; gespeichert: () => void }) {
  const t = useT();
  const [vorlage, setVorlage] = useState<Vorlage | null>(null);
  const { id } = props.eintrag;

  async function oeffnen() {
    const ergebnis = await skizzeLaden(id);
    if (ergebnis.ok) setVorlage(ergebnis.wert);
  }

  return (
    <li className="skizzen-karte">
      <div className="auswahl-zeile">
        <Kaestchen id={id} name={props.eintrag.titel || t("skizze.unbenannt")} />
        <span className="skizzen-karte-titel">{props.eintrag.titel || t("skizze.unbenannt")}</span>
      </div>
      <button type="button" className="skizze-bild" title={t("skizze.klicken")} onClick={() => void oeffnen()}>
        <img src={skizzeBildAdresse(id)} alt={t("skizze.bild")} />
      </button>
      <div className="skizzen-karte-knoepfe">
        <button type="button" onClick={() => void oeffnen()}>
          {t("skizze.bearbeiten")}
        </button>
        <Loeschen frage="skizze.loeschen_frage" loeschen={() => inPapierkorbLegen("skizze", id)} geloescht={props.gespeichert} />
      </div>
      {vorlage && (
        <Skizzeneditor
          vorlage={vorlage}
          ablage={{ unterSkizzen: true, ueberschreibt: id }}
          knopf="skizze.speichern"
          gesendet={() => {
            setVorlage(null);
            props.gespeichert();
          }}
          abbrechen={() => {
            setVorlage(null);
          }}
        />
      )}
    </li>
  );
}

/** "Neue Skizze" wie im Mockup: zeichnet eine Skizze, die unter Skizzen liegt. */
function NeueSkizze(props: { offen: boolean; gespeichert: () => void }) {
  const t = useT();
  const [offen, setOffen] = useState(props.offen);
  return (
    <>
      <button
        type="button"
        className="inhalte-knopf dunkel"
        onClick={() => {
          setOffen(true);
        }}
      >
        <Icon name="add" groesse={17} />
        {t("inhalte.neue_skizze")}
      </button>
      {offen && (
        <Skizzeneditor
          vorlage={null}
          ablage={{ unterSkizzen: true }}
          knopf="skizze.speichern"
          gesendet={() => {
            setOffen(false);
            props.gespeichert();
          }}
          abbrechen={() => {
            setOffen(false);
          }}
        />
      )}
    </>
  );
}
