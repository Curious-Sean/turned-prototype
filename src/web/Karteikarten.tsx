import { useEffect, useState, type ReactNode } from "react";
import { Fehlermeldung, fehlercodeAus } from "./Meldefenster";
import { MEISTE_ANKI_KARTEN } from "../shared/anki";
import { karteikarteListeSchema, startregler, tiefeSchema, type AnkiImportAntwort, type Fokus, type KarteAendern, type Karteikarte, type Lernziel, type Regler, type Tiefe } from "../shared/schemas";
import { useImHintergrund } from "./hintergrund";
import { Fragearten } from "./Fragearten";
import { Wahl } from "./Steuerfelder";
import { useStand } from "./aenderungen";
import { type Ergebnis, ankiExportPfad, ankiImportieren, karteAendern, karteLoeschen, eigeneKarteAnlegen, kartenErstellen, kartenLaden, lernzieleLaden, themenLaden } from "./api";
import { useSprache, useT } from "./sprache";
import { Icon } from "./Icon";
import { DialogHintergrund } from "./DialogHintergrund";

/**
 * Abschnitt "Karten" der Themenseite (Ticket 25), wie der Reiter "Karten" im Mockup: Frage, Lernziel und Fälligkeit
 * je Karte, dazu "?", Booster, Bearbeiten, Sperren und Löschen. Neue Karten sind gesperrt (Ticket 127). Löschen fragt
 * wie "Konto löschen" im Mockup in einer Zeile nach. "Karten erstellen" steht als Plus neben dem Umschalter (Ticket 570)
 * und hier nur, solange das Thema keine Karte hat. "Export nach Anki" lädt alle Karten des Themas als Textdatei.
 */
export function Karteikarten(props: {
  themaId: string;
  melden: (text: string, stoerung?: boolean) => void;
  /** Ticket 167: der Umschalter "Karten | Sessions" der Themenseite, rechts im Titel. */
  umschalter?: ReactNode;
  /** Ticket 249: öffnet den Dialog "Karten erstellen" der Themenseite. */
  erstellen: () => void;
}) {
  const t = useT();
  const [karten, setKarten] = useState<Karteikarte[] | null>(null);
  // Ticket 72: der Fehlercode des gescheiterten Ladens, für den Knopf "Melden". null: kein Fehler.
  const [fehler, setFehler] = useState<string | null>(null);
  const kartenstand = useStand("karten");

  useEffect(() => {
    let aktuell = true;
    void kartenLaden(props.themaId).then((ergebnis) => {
      if (!aktuell) return;
      if (ergebnis.ok) setKarten(ergebnis.wert);
      else setFehler(fehlercodeAus(ergebnis));
    });
    return () => {
      aktuell = false;
    };
  }, [props.themaId, kartenstand]);

  async function aendern(karte: Karteikarte, aenderung: KarteAendern): Promise<boolean> {
    const ergebnis = await karteAendern(karte.id, aenderung);
    if (!ergebnis.ok) {
      props.melden(t("fehler.allgemein"), true);
      return false;
    }
    setKarten((liste) => liste?.map((k) => (k.id === karte.id ? ergebnis.wert : k)) ?? null);
    return true;
  }

  async function loeschen(karte: Karteikarte) {
    const ergebnis = await karteLoeschen(karte.id);
    if (!ergebnis.ok) {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    setKarten((liste) => liste?.filter((k) => k.id !== karte.id) ?? null);
    props.melden(t("karten.geloescht"));
  }

  return (
    <section className="flaeche" aria-labelledby="karten-titel">
      <div className="flaeche-titel">
        <h2 id="karten-titel" className="wachsen">
          {t("karten.titel")}
        </h2>
        {karten && karten.length > 0 && (
          <a className="link" href={ankiExportPfad(props.themaId)} download>
            {t("karten.anki")}
          </a>
        )}
        {props.umschalter}
      </div>
      {fehler !== null && <Fehlermeldung text={t("fehler.allgemein")} code={fehler} />}
      {karten?.length === 0 && (
        <div className="karten-leer">
          <span>{t("karten.keine")}</span>
          <button type="button" className="haupt" onClick={props.erstellen}>
            {t("karten.erstellen")}
          </button>
        </div>
      )}
      {karten && karten.length > 0 && (
        <ul className="karten-liste">
          {karten.map((k) => (
            <KarteZeile key={k.id} karte={k} aendern={(a) => aendern(k, a)} loeschen={() => void loeschen(k)} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** Die Fälligkeit als Datum in der Sprache der Oberfläche, oder "jetzt fällig". */
export function faelligText(iso: string, t: ReturnType<typeof useT>, sprache: string): string {
  const datum = new Date(iso);
  if (datum.getTime() <= Date.now()) return t("karten.faellig_jetzt");
  return t("karten.faellig_am", { datum: new Intl.DateTimeFormat(sprache, { dateStyle: "medium" }).format(datum) });
}

/**
 * Frage und Antwort einer Karte bearbeiten, mit "Abbrechen" und "Speichern". Auf der Themenseite und, Ticket 142, im
 * Durchgang beim Wiederholen. `fertig` kommt nach "Abbrechen" und nach erfolgreichem Speichern. `nurFrage`: ohne Feld für
 * die Antwort, wie im Durchgang des Mockups (Entscheid des Gründers vom 16.12.2026).
 */
export function KarteBearbeiten(props: {
  karte: { frage: string; antwort: string };
  speichern: (a: KarteAendern) => Promise<boolean>;
  fertig: () => void;
  nurFrage?: boolean;
}) {
  const t = useT();
  const [frage, setFrage] = useState(props.karte.frage);
  const [antwort, setAntwort] = useState(props.karte.antwort);
  return (
    <>
      <label className="feld">
        {t("karten.frage")}
        <textarea
          value={frage}
          rows={2}
          onChange={(e) => {
            setFrage(e.target.value);
          }}
        />
      </label>
      {!props.nurFrage && (
        <label className="feld">
          {t("karten.antwort")}
          <textarea
            value={antwort}
            rows={3}
            onChange={(e) => {
              setAntwort(e.target.value);
            }}
          />
        </label>
      )}
      <div className="dialog-fuss rechts">
        <button type="button" className="neben klein-knopf" onClick={props.fertig}>
          {t("karten.abbrechen")}
        </button>
        <button
          type="button"
          className="haupt klein-knopf"
          disabled={frage.trim() === "" || (!props.nurFrage && antwort.trim() === "")}
          onClick={() => {
            void props.speichern(props.nurFrage ? { frage } : { frage, antwort }).then((ok) => {
              if (ok) props.fertig();
            });
          }}
        >
          {t("karten.speichern")}
        </button>
      </div>
    </>
  );
}

function KarteZeile(props: { karte: Karteikarte; aendern: (a: KarteAendern) => Promise<boolean>; loeschen: () => void }) {
  const t = useT();
  const { sprache } = useSprache();
  const k = props.karte;
  const [bearbeiten, setBearbeiten] = useState(false);
  const [rueckfrage, setRueckfrage] = useState(false);

  if (bearbeiten) {
    return (
      <li className="karte bearbeiten">
        <KarteBearbeiten
          karte={k}
          speichern={props.aendern}
          fertig={() => {
            setBearbeiten(false);
          }}
        />
      </li>
    );
  }

  return (
    <li className="karte">
      <div className="karte-text">
        <span>{k.frage}</span>
        <span className="klein leise">
          {k.kurznummer} · {faelligText(k.faellig, t, sprache)}
          {k.gesperrt && ` · ${t("karten.gesperrt")}`}
        </span>
      </div>
      <button
        type="button"
        className={`karte-knopf fragezeichen${k.unklar ? " an" : ""}`}
        aria-pressed={k.unklar}
        title={t("karten.unklar")}
        aria-label={t("karten.unklar")}
        onClick={() => void props.aendern({ unklar: !k.unklar })}
      >
        ?
      </button>
      <button
        type="button"
        className={`karte-knopf booster${k.booster ? " an" : ""}`}
        aria-pressed={k.booster}
        title={t("karten.booster")}
        aria-label={t("karten.booster")}
        onClick={() => void props.aendern({ booster: !k.booster })}
      >
        <Icon name="rocket_launch" groesse={15} />
      </button>
      <button
        type="button"
        className="karte-knopf"
        title={t("karten.bearbeiten")}
        aria-label={t("karten.bearbeiten")}
        onClick={() => {
          setBearbeiten(true);
        }}
      >
        <Icon name="edit" groesse={16} />
      </button>
      <button
        type="button"
        className={`karte-knopf${k.gesperrt ? " an" : ""}`}
        aria-pressed={k.gesperrt}
        title={t("karten.sperren")}
        aria-label={t("karten.sperren")}
        onClick={() => void props.aendern({ gesperrt: !k.gesperrt })}
      >
        <Icon name={k.gesperrt ? "lock" : "lock_open"} groesse={16} />
      </button>
      <button
        type="button"
        className="karte-knopf"
        aria-expanded={rueckfrage}
        title={t("karten.loeschen")}
        aria-label={t("karten.loeschen")}
        onClick={() => {
          setRueckfrage(!rueckfrage);
        }}
      >
        <Icon name="delete" groesse={16} />
      </button>
      {rueckfrage && (
        <div className="rueckfrage karte-rueckfrage">
          <span className="klein">{t("karten.loeschen_frage")}</span>
          <div className="rueckfrage-knoepfe">
            <button
              type="button"
              className="neben klein-knopf"
              onClick={() => {
                setRueckfrage(false);
              }}
            >
              {t("karten.abbrechen")}
            </button>
            <button type="button" className="loeschen" onClick={props.loeschen}>
              {t("karten.loeschen_ja")}
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

/**
 * Dialog "Karten erstellen" wie im Mockup: Turny schreibt zu jedem gewählten Lernziel eine Karte. Alle sind zu Beginn
 * gewählt. Ticket 490: Mit "Selbst schreiben" schreibt die Person eine Karte zu einem Lernziel, das auch neu sein kann.
 */
export function KartenErstellen(props: {
  themaId: string;
  schliessen: () => void;
  erstellt: (neu: Karteikarte[]) => void;
  /** Ticket 314: Vom Plus bei "Wiederholen" aus wählt die Person das Thema im Dialog. */
  themaWahl?: { themen: { id: string; name: string }[]; setzen: (id: string) => void };
}) {
  const t = useT();
  const [ziele, setZiele] = useState<Lernziel[] | null>(null);
  const [gewaehlt, setGewaehlt] = useState<ReadonlySet<string>>(new Set());
  const [wunsch, setWunsch] = useState("");
  const [schwerpunkt, setSchwerpunkt] = useState("");
  const [tiefe, setTiefe] = useState<Tiefe>("standard");
  /** Ticket 657: null heisst, jede Karte prüft ihr Lernziel auf dessen Denkstufe. */
  const [fragearten, setFragearten] = useState<{ fokus: Fokus; regler: Regler } | null>(null);
  const [weg, setWeg] = useState<"turny" | "selbst" | "anki">("turny");
  const selbst = weg === "selbst";
  const [frage, setFrage] = useState("");
  const [antwort, setAntwort] = useState("");
  /** Das Lernziel der eigenen Karte: seine Id, "neu" oder null vor der Wahl. */
  const [ziel, setZiel] = useState<string | null>(null);
  const [neuesZiel, setNeuesZiel] = useState("");
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [ladefehler, setLadefehler] = useState(false);

  // Nur beim Öffnen: Ein späterer Lauf setzte die Auswahl der Person zurück.
  useEffect(() => {
    let aktuell = true;
    void lernzieleLaden(props.themaId).then((ergebnis) => {
      if (!aktuell) return;
      if (ergebnis.ok) {
        setZiele(ergebnis.wert);
        setZiel(ergebnis.wert.length === 0 ? "neu" : null);
        setGewaehlt(new Set(ergebnis.wert.map((l) => l.id)));
      } else setLadefehler(true);
    });
    return () => {
      aktuell = false;
    };
  }, [props.themaId]);

  // Ticket 650: Turny schreibt weiter, wenn das Fenster zugeht. Ein späteres Öffnen sieht den laufenden Vorgang.
  const hintergrund = useImHintergrund(`/themen/${props.themaId}/karten`, karteikarteListeSchema, (e) => {
    kartenAngekommen(e);
  });
  async function erstellen() {
    setFehler(null);
    const eingabe = { lernzielIds: [...gewaehlt], wunsch, schwerpunkt: schwerpunkt.trim(), tiefe, ...(fragearten ? { regler: fragearten.regler } : {}) };
    const ergebnis = await hintergrund.starten(() => kartenErstellen(props.themaId, eingabe), {
      zuEnde: props.erstellt,
      fertig: "hintergrund.karten_da",
      fehler: "karten.turny_fehler",
      aufheben: false,
    });
    if (ergebnis) kartenAngekommen(ergebnis);
  }
  function kartenAngekommen(ergebnis: Ergebnis<Karteikarte[]>) {
    if (ergebnis.ok) {
      props.erstellt(ergebnis.wert);
      return;
    }
    if (ergebnis.code === "kostenlimit_erreicht") setFehler(t("karten.kostenlimit"));
    else if (ergebnis.code === "kein_schluessel") setFehler(t("karten.kein_schluessel"));
    else if (ergebnis.code === "material_wird_eingelesen") setFehler(t("karten.wird_eingelesen"));
    else setFehler(t("karten.turny_fehler"));
  }

  const selbstFertig = frage.trim() !== "" && antwort.trim() !== "" && ziel !== null && (ziel !== "neu" || neuesZiel.trim() !== "");
  async function selbstSpeichern() {
    if (ziel === null) return;
    setLaeuft(true);
    setFehler(null);
    const ergebnis = await eigeneKarteAnlegen(props.themaId, { frage, antwort, lernziel: ziel === "neu" ? { neu: neuesZiel } : { id: ziel } });
    setLaeuft(false);
    if (ergebnis.ok) props.erstellt([ergebnis.wert]);
    else setFehler(t("fehler.allgemein"));
  }

  return (
    <DialogHintergrund>
      <div className="dialog schmal" role="dialog" aria-modal="true" aria-labelledby="karten-erstellen-titel">
        <div className="dialog-kopf">
          <h3 id="karten-erstellen-titel">{t("karten.erstellen")}</h3>
          <button type="button" className="symbol" onClick={props.schliessen} aria-label={t("karten.schliessen")}>
            <Icon name="close" groesse={18} />
          </button>
        </div>
        <div className="wieder-art karten-wer" role="group" aria-label={t("karten.wer")}>
          {(["turny", "selbst", "anki"] as const).map((w) => (
            <button
              key={w}
              type="button"
              className={w === weg ? "an" : undefined}
              aria-pressed={w === weg}
              onClick={() => {
                setWeg(w);
                setFehler(null);
              }}
            >
              {t(`karten.wer.${w}`)}
            </button>
          ))}
        </div>
        {props.themaWahl && (
          <label className="feld">
            {t("karten.thema")}
            <select
              value={props.themaId}
              onChange={(e) => {
                props.themaWahl?.setzen(e.target.value);
              }}
            >
              {props.themaWahl.themen.map((th) => (
                <option key={th.id} value={th.id}>
                  {th.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {ladefehler && <Fehlermeldung text={t("fehler.allgemein")} />}
        {weg === "anki" ? (
          <AnkiImport key={props.themaId} themaId={props.themaId} schliessen={props.schliessen} erstellt={props.erstellt} />
        ) : selbst ? (
          <>
            <label className="feld">
              {t("karten.frage")}
              <textarea
                rows={2}
                maxLength={1000}
                value={frage}
                onChange={(e) => {
                  setFrage(e.target.value);
                }}
              />
            </label>
            <label className="feld">
              {t("karten.antwort")}
              <textarea
                rows={3}
                maxLength={2000}
                value={antwort}
                onChange={(e) => {
                  setAntwort(e.target.value);
                }}
              />
            </label>
            {ziele && ziele.length > 0 && (
              <div className="feld">
                <span id="karten-zum-lernziel">{t("karten.zum_lernziel")}</span>
                <div className="karten-ziele" role="radiogroup" aria-labelledby="karten-zum-lernziel">
                  <label className="karten-ziel">
                    <input
                      type="radio"
                      name="karten-ziel"
                      checked={ziel === "neu"}
                      onChange={() => {
                        setZiel("neu");
                      }}
                    />
                    <span className="wachsen">{t("karten.neues_lernziel")}</span>
                  </label>
                  {ziele.map((l) => (
                    <label key={l.id} className="karten-ziel">
                      <input
                        type="radio"
                        name="karten-ziel"
                        checked={ziel === l.id}
                        onChange={() => {
                          setZiel(l.id);
                        }}
                      />
                      <span className="lernziel-nr">{l.kurznummer}</span>
                      <span className="wachsen">{l.wortlaut}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
            {ziel === "neu" && (
              <label className="feld">
                {`${t("karten.neues_lernziel")}: ${t("karten.neues_lernziel_feld")}`}
                <input
                  value={neuesZiel}
                  maxLength={300}
                  placeholder={t("karten.neues_lernziel_platzhalter")}
                  onChange={(e) => {
                    setNeuesZiel(e.target.value);
                  }}
                />
              </label>
            )}
          </>
        ) : (
          <>
            <span className="klein">{t("karten.erklaerung")}</span>
            {ziele?.length === 0 && <p className="hinweis">{t("karten.ohne_lernziele")}</p>}
            {ziele && ziele.length > 0 && (
              <div className="karten-ziele">
                {ziele.map((l) => (
                  <label key={l.id} className="karten-ziel">
                    <input
                      type="checkbox"
                      checked={gewaehlt.has(l.id)}
                      onChange={(e) => {
                        const neu = new Set(gewaehlt);
                        if (e.target.checked) neu.add(l.id);
                        else neu.delete(l.id);
                        setGewaehlt(neu);
                      }}
                    />
                    <span className="lernziel-nr">{l.kurznummer}</span>
                    <span className="wachsen">{l.wortlaut}</span>
                  </label>
                ))}
              </div>
            )}
            <div className="karten-grundlage">
              <span className="feldname">{t("karten.grundlage")}</span>
              <span className="klein leise">{t("karten.grundlage_themen")}</span>
            </div>
            <label className="feld">
              {t("neue_session.schwerpunkt")}
              <input
                value={schwerpunkt}
                placeholder={t("neue_session.schwerpunkt_beispiel")}
                maxLength={300}
                onChange={(e) => {
                  setSchwerpunkt(e.target.value);
                }}
              />
            </label>
            <div className="feld">
              {t("neue_session.tiefe")}
              <Wahl
                name={t("neue_session.tiefe")}
                werte={tiefeSchema.options}
                wert={tiefe}
                text={(w) => t(`neue_session.tiefe.${w}`)}
                hilfe={(w) => t(`neue_session.tiefe.${w}_hilfe`)}
                waehlen={setTiefe}
              />
            </div>
            <div className="feld">
              {t("anpassen.fragearten")}
              <Wahl
                name={t("anpassen.fragearten")}
                werte={["lernziel", "selbst"] as const}
                wert={fragearten ? "selbst" : "lernziel"}
                text={(w) => t(`karten.fragearten.${w}`)}
                waehlen={(w) => {
                  setFragearten(w === "lernziel" ? null : (fragearten ?? { fokus: "verstehen", regler: startregler("verstehen") }));
                }}
              />
            </div>
            {fragearten && <Fragearten fuerKarten fokus={fragearten.fokus} regler={fragearten.regler} aendern={setFragearten} />}
            <label className="feld">
              {t("karten.wunsch")}
              <input
                value={wunsch}
                placeholder={t("karten.wunsch_platzhalter")}
                onChange={(e) => {
                  setWunsch(e.target.value);
                }}
              />
            </label>
          </>
        )}
        {fehler && <Fehlermeldung text={fehler} meldbar={fehler === t("karten.turny_fehler")} />}
        {hintergrund.laeuft && <p className="leise klein">{t("hintergrund.fenster_schliessen")}</p>}
        <div className="dialog-fuss rechts" hidden={weg === "anki"}>
          <button type="button" className="neben" onClick={props.schliessen}>
            {t(hintergrund.laeuft ? "karten.schliessen" : "karten.abbrechen")}
          </button>
          {selbst ? (
            <button type="button" className="haupt" disabled={!selbstFertig || laeuft || hintergrund.laeuft} onClick={() => void selbstSpeichern()}>
              {t("karten.selbst_speichern")}
            </button>
          ) : (
            <button type="button" className="haupt" disabled={gewaehlt.size === 0 || laeuft || hintergrund.laeuft} onClick={() => void erstellen()}>
              {hintergrund.laeuft ? t("karten.schreibt") : t("karten.erstellen_anzahl", { anzahl: String(gewaehlt.size) })}
            </button>
          )}
        </div>
      </div>
    </DialogHintergrund>
  );
}

/** Ticket 673: grösser ist keine Datei mit höchstens `MEISTE_ANKI_KARTEN` Karten. Der Server nimmt 16 MB je Anfrage. */
const GROESSTE_ANKI_DATEI = 8 * 1024 * 1024;
const ANKI_ZAHLEN = ["doppelt", "ohneText", "zuLang", "mitMedien", "weitereFelder"] as const;

/** Ticket 673: Karten aus einer Textdatei von Anki. Nach der Wahl der Datei steht da, was kommt und was wegfällt. */
function AnkiImport(props: { themaId: string; schliessen: () => void; erstellt: (neu: Karteikarte[]) => void }) {
  const t = useT();
  const [datei, setDatei] = useState<{ text: string; dateiname: string } | null>(null);
  const [vorschau, setVorschau] = useState<AnkiImportAntwort | null>(null);
  const [name, setName] = useState("");
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);

  const fehlertext = (code: string | null) =>
    code === "format_unbekannt"
      ? t("karten.anki.fehler.format")
      : code === "datei_zu_gross"
        ? t("karten.anki.fehler.gross", { anzahl: String(MEISTE_ANKI_KARTEN) })
        : t("fehler.allgemein");

  async function waehlen(gewaehlt: File) {
    setVorschau(null);
    setFehler(null);
    if (gewaehlt.size > GROESSTE_ANKI_DATEI) {
      setFehler(fehlertext(/\.(apkg|colpkg)$/i.test(gewaehlt.name) ? "format_unbekannt" : "datei_zu_gross"));
      return;
    }
    setLaeuft(true);
    const neu = { text: await gewaehlt.text(), dateiname: gewaehlt.name.replace(/\.[^.]+$/, "").trim().slice(0, 300) || "Anki" };
    const ergebnis = await ankiImportieren(props.themaId, neu);
    setLaeuft(false);
    if (!ergebnis.ok) {
      setFehler(fehlertext(ergebnis.code));
      return;
    }
    setDatei(neu);
    setVorschau(ergebnis.wert);
    setName(ergebnis.wert.name);
  }

  async function uebernehmen() {
    if (!datei) return;
    setLaeuft(true);
    setFehler(null);
    const ergebnis = await ankiImportieren(props.themaId, { ...datei, name, uebernehmen: true });
    setLaeuft(false);
    if (ergebnis.ok) props.erstellt(ergebnis.wert.karten);
    else setFehler(fehlertext(ergebnis.code));
  }

  return (
    <>
      <span className="klein">{t("karten.anki.weg")}</span>
      <label className="dateiwahl">
        {datei && vorschau ? datei.dateiname : t("karten.anki.datei")}
        <input
          type="file"
          accept=".txt,.csv,.tsv"
          disabled={laeuft}
          onChange={(e) => {
            const gewaehlt = e.target.files?.[0];
            // Dieselbe Datei lässt sich nach einer Änderung noch einmal wählen.
            e.target.value = "";
            if (gewaehlt) void waehlen(gewaehlt);
          }}
        />
      </label>
      <span className="klein leise">{t("karten.anki.ohne")}</span>
      {vorschau && (
        <>
          <div role="status">
            <strong>{t("karten.anki.anzahl", { anzahl: String(vorschau.anzahl) })}</strong>
            {ANKI_ZAHLEN.filter((z) => vorschau[z] > 0).map((z) => (
              <div key={z} className="klein">
                {t(`karten.anki.${z}`, { anzahl: String(vorschau[z]) })}
              </div>
            ))}
          </div>
          {vorschau.beispiele.length > 0 && (
            <div className="feld">
              <span id="anki-beispiele">{t("karten.anki.beispiele")}</span>
              <ul className="karten-ziele anki-beispiele" aria-labelledby="anki-beispiele">
                {vorschau.beispiele.map((k) => (
                  <li key={k.frage}>
                    <span>{k.frage}</span>
                    <span className="klein leise">{k.antwort}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <label className="feld">
            {t("karten.anki.name")}
            <input
              value={name}
              maxLength={300}
              onChange={(e) => {
                setName(e.target.value);
              }}
            />
          </label>
        </>
      )}
      {fehler && <Fehlermeldung text={fehler} meldbar={fehler === t("fehler.allgemein")} />}
      <div className="dialog-fuss rechts">
        <button type="button" className="neben" onClick={props.schliessen}>
          {t("karten.abbrechen")}
        </button>
        <button type="button" className="haupt" disabled={!vorschau || vorschau.anzahl === 0 || name.trim() === "" || laeuft} onClick={() => void uebernehmen()}>
          {t("karten.anki.uebernehmen", { anzahl: String(vorschau?.anzahl ?? 0) })}
        </button>
      </div>
    </>
  );
}

/**
 * Ticket 314: "Neue Karteikarte" aus dem Plus bei "Wiederholen". Karten gehören zu einem Thema, darum wählt die Person es
 * oben im Dialog, vorgewählt ist das erste. Ohne Thema sagt der Dialog, dass zuerst ein Thema nötig ist.
 */
export function KartenErstellenOhneThema(props: { schliessen: () => void; erstellt: (neu: Karteikarte[]) => void }) {
  const t = useT();
  const [themen, setThemen] = useState<{ id: string; name: string }[] | null>(null);
  const [themaId, setThemaId] = useState<string | null>(null);
  const [fehler, setFehler] = useState(false);
  useEffect(() => {
    let aktuell = true;
    void themenLaden().then((ergebnis) => {
      if (!aktuell) return;
      if (!ergebnis.ok) {
        setFehler(true);
        return;
      }
      const liste = ergebnis.wert.themen.map((th) => ({ id: th.id, name: th.name }));
      setThemen(liste);
      setThemaId(liste[0]?.id ?? null);
    });
    return () => {
      aktuell = false;
    };
  }, []);
  if (themen && themaId) {
    return <KartenErstellen key={themaId} themaId={themaId} schliessen={props.schliessen} erstellt={props.erstellt} themaWahl={{ themen, setzen: setThemaId }} />;
  }
  if (!themen && !fehler) return null;
  return (
    <DialogHintergrund>
      <div className="dialog schmal" role="dialog" aria-modal="true" aria-labelledby="karten-erstellen-titel">
        <div className="dialog-kopf">
          <h3 id="karten-erstellen-titel">{t("karten.erstellen")}</h3>
          <button type="button" className="symbol" onClick={props.schliessen} aria-label={t("karten.schliessen")}>
            <Icon name="close" groesse={18} />
          </button>
        </div>
        {fehler ? <Fehlermeldung text={t("fehler.allgemein")} /> : <p className="hinweis">{t("karten.ohne_thema")}</p>}
      </div>
    </DialogHintergrund>
  );
}
