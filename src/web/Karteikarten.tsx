import { useEffect, useState, type ReactNode } from "react";
import { Fehlermeldung, fehlercodeAus } from "./Meldefenster";
import type { KarteAendern, Karteikarte, Lernziel } from "../shared/schemas";
import { ankiExportPfad, karteAendern, karteLoeschen, kartenErstellen, kartenLaden, lernzieleLaden } from "./api";
import { useT } from "./sprache";
import { Icon } from "./Icon";

/**
 * Abschnitt "Karten" der Themenseite (Ticket 25), wie der Reiter "Karten" im Mockup: Frage, Lernziel und Fälligkeit
 * je Karte, dazu "?", Booster, Bearbeiten, Sperren und Löschen. Neue Karten sind gesperrt (Ticket 127). Löschen fragt
 * wie "Konto löschen" im Mockup in einer Zeile nach. "Karten erstellen" öffnet den Dialog, in dem Turny zu jedem
 * gewählten Lernziel eine Karte schreibt. "Export nach Anki" lädt alle Karten des Themas als Textdatei.
 */
export function Karteikarten(props: {
  themaId: string;
  melden: (text: string, stoerung?: boolean) => void;
  /** Ticket 167: der Umschalter "Karten | Sessions" der Themenseite, rechts im Titel. */
  umschalter?: ReactNode;
}) {
  const t = useT();
  const [karten, setKarten] = useState<Karteikarte[] | null>(null);
  // Ticket 72: der Fehlercode des gescheiterten Ladens, für den Knopf "Melden". null: kein Fehler.
  const [fehler, setFehler] = useState<string | null>(null);
  const [dialogOffen, setDialogOffen] = useState(false);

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
  }, [props.themaId]);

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
          <>
            <a className="link" href={ankiExportPfad(props.themaId)} download>
              {t("karten.anki")}
            </a>
            <button
              type="button"
              className="neben klein-knopf"
              onClick={() => {
                setDialogOffen(true);
              }}
            >
              <Icon name="style" groesse={17} />
              {t("karten.erstellen")}
            </button>
          </>
        )}
        {props.umschalter}
      </div>
      {fehler !== null && <Fehlermeldung text={t("fehler.allgemein")} code={fehler} />}
      {karten?.length === 0 && (
        <div className="karten-leer">
          <span>{t("karten.keine")}</span>
          <button
            type="button"
            className="haupt dunkel-haupt"
            onClick={() => {
              setDialogOffen(true);
            }}
          >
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
      {dialogOffen && (
        <KartenErstellen
          themaId={props.themaId}
          schliessen={() => {
            setDialogOffen(false);
          }}
          erstellt={(neu) => {
            setKarten((liste) => [...(liste ?? []), ...neu]);
            setDialogOffen(false);
            props.melden(t("karten.erstellt", { anzahl: String(neu.length) }));
          }}
        />
      )}
    </section>
  );
}

/** Die Fälligkeit als Datum, oder "jetzt fällig". */
export function faelligText(iso: string, t: ReturnType<typeof useT>): string {
  const datum = new Date(iso);
  if (datum.getTime() <= Date.now()) return t("karten.faellig_jetzt");
  return t("karten.faellig_am", { datum: datum.toLocaleDateString("de-CH") });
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
          {k.kurznummer} · {faelligText(k.faellig, t)}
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

/** Dialog "Karten erstellen" wie im Mockup. Alle Lernziele sind zu Beginn gewählt. */
function KartenErstellen(props: { themaId: string; schliessen: () => void; erstellt: (neu: Karteikarte[]) => void }) {
  const t = useT();
  const [ziele, setZiele] = useState<Lernziel[] | null>(null);
  const [gewaehlt, setGewaehlt] = useState<ReadonlySet<string>>(new Set());
  const [wunsch, setWunsch] = useState("");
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
        setGewaehlt(new Set(ergebnis.wert.map((l) => l.id)));
      } else setLadefehler(true);
    });
    return () => {
      aktuell = false;
    };
  }, [props.themaId]);

  async function erstellen() {
    setLaeuft(true);
    setFehler(null);
    const ergebnis = await kartenErstellen(props.themaId, { lernzielIds: [...gewaehlt], wunsch });
    setLaeuft(false);
    if (ergebnis.ok) {
      props.erstellt(ergebnis.wert);
      return;
    }
    if (ergebnis.code === "kostenlimit_erreicht") setFehler(t("karten.kostenlimit"));
    else if (ergebnis.code === "kein_schluessel") setFehler(t("karten.kein_schluessel"));
    else if (ergebnis.code === "material_wird_eingelesen") setFehler(t("karten.wird_eingelesen"));
    else setFehler(t("karten.turny_fehler"));
  }

  return (
    <div className="dialog-hintergrund">
      <div className="dialog schmal" role="dialog" aria-modal="true" aria-labelledby="karten-erstellen-titel">
        <div className="dialog-kopf">
          <h3 id="karten-erstellen-titel">{t("karten.erstellen")}</h3>
          <button type="button" className="symbol" onClick={props.schliessen} aria-label={t("karten.schliessen")}>
            <Icon name="close" groesse={18} />
          </button>
        </div>
        <span className="klein">{t("karten.erklaerung")}</span>
        {ladefehler && <Fehlermeldung text={t("fehler.allgemein")} />}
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
          {t("karten.wunsch")}
          <input
            value={wunsch}
            placeholder={t("karten.wunsch_platzhalter")}
            onChange={(e) => {
              setWunsch(e.target.value);
            }}
          />
        </label>
        {fehler && <Fehlermeldung text={fehler} meldbar={fehler === t("karten.turny_fehler")} />}
        <div className="dialog-fuss rechts">
          <button type="button" className="neben" onClick={props.schliessen}>
            {t("karten.abbrechen")}
          </button>
          <button type="button" className="haupt" disabled={gewaehlt.size === 0 || laeuft} onClick={() => void erstellen()}>
            {laeuft ? t("karten.schreibt") : t("karten.erstellen_anzahl", { anzahl: String(gewaehlt.size) })}
          </button>
        </div>
      </div>
    </div>
  );
}
